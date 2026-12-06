import "server-only";
import bigInt from "big-integer";
import type { LibraryFile, LibraryPart } from "./types";
import { contentDisposition } from "./format";
import { resolveByteRange } from "./http-range";
import { safeInline } from "./mime";
import { getTelegramClient, getTelegramMessage } from "./telegram-client";

const CHUNK_SIZE = 512 * 1024; // 512 KiB, as required.
const OFFSET_ALIGNMENT = 4096;

function partsFor(file: LibraryFile): LibraryPart[] {
  if (file.parts?.length) return [...file.parts].sort((a, b) => a.partIndex - b.partIndex);
  return [
    {
      id: file.id,
      messageId: file.messageId,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileSize: Number(file.fileSize || 0),
      partIndex: 0
    }
  ];
}

async function* messageRange(messageId: number, start: number, length: number): AsyncGenerator<Buffer> {
  if (length <= 0) return;
  const telegramClient = await getTelegramClient();
  const message = await getTelegramMessage(messageId);
  if (!message.media) throw new Error(`Telegram message ${messageId} has no downloadable media`);

  const alignedOffset = Math.floor(start / OFFSET_ALIGNMENT) * OFFSET_ALIGNMENT;
  let skip = start - alignedOffset;
  let remaining = length;
  const requestCount = Math.ceil((skip + length) / CHUNK_SIZE) + 1;
  const fileSize = Number(message.file?.size || 0);

  const iterator = telegramClient.iterDownload({
    file: message.media,
    offset: bigInt(alignedOffset),
    requestSize: CHUNK_SIZE,
    chunkSize: CHUNK_SIZE,
    limit: requestCount,
    fileSize: fileSize > 0 ? bigInt(fileSize) : undefined
  });

  for await (const value of iterator) {
    let chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    if (skip >= chunk.length) {
      skip -= chunk.length;
      continue;
    }
    if (skip > 0) {
      chunk = chunk.subarray(skip);
      skip = 0;
    }
    if (chunk.length > remaining) chunk = chunk.subarray(0, remaining);
    if (chunk.length > 0) {
      yield chunk;
      remaining -= chunk.length;
    }
    if (remaining <= 0) break;
  }

  if (remaining > 0) {
    throw new Error(`Telegram returned an incomplete chunk for message ${messageId}`);
  }
}

// Logical files larger than Telegram's per-message limit are split across
// several messages (see group-caption.ts). This walks the requested byte
// range across however many parts it spans, so streaming/downloading a
// split file is seamless to the client.
async function* fileRange(file: LibraryFile, start: number, end: number): AsyncGenerator<Buffer> {
  const parts = partsFor(file);
  let partStart = 0;
  let remaining = end - start + 1;

  for (const part of parts) {
    if (!Number.isSafeInteger(part.fileSize) || part.fileSize < 1) {
      throw new Error(`Part ${part.partIndex + 1} has an unknown size`);
    }
    const partEnd = partStart + part.fileSize - 1;

    if (start <= partEnd && end >= partStart) {
      const from = Math.max(start, partStart) - partStart;
      const to = Math.min(end, partEnd) - partStart;
      const length = to - from + 1;
      yield* messageRange(part.messageId, from, length);
      remaining -= length;
    }

    if (partEnd >= end) break;
    partStart = partEnd + 1;
  }

  if (remaining > 0) {
    throw new Error("One or more file parts are missing from the index");
  }
}

function webStream(generator: AsyncGenerator<Buffer>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await generator.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await generator.return(undefined);
    }
  });
}

export async function serveTelegramFile(
  file: LibraryFile,
  request: Request,
  requestedInline: boolean,
  headOnly = false
): Promise<Response> {
  if (file.groupKey && (file.parts?.length || 0) < (file.partCount || 1)) {
    return new Response(
      `Only ${file.parts?.length || 0} of ${file.partCount} Telegram parts were found. Re-run the channel index/sync.`,
      { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  let totalSize = Number(file.fileSize || 0);
  if (!totalSize && !file.groupKey) {
    const message = await getTelegramMessage(file.messageId);
    totalSize = Number(message.file?.size || 0);
  }
  if (!Number.isSafeInteger(totalSize) || totalSize < 1) {
    return new Response("The file size is unknown. Re-sync this channel item.", {
      status: 422,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }

  const range = resolveByteRange(request.headers.get("range"), totalSize);
  if (range.type === "invalid") {
    return new Response("Requested range not satisfiable", {
      status: 416,
      headers: { "Content-Range": `bytes */${totalSize}`, "Accept-Ranges": "bytes" }
    });
  }

  const inline = requestedInline && safeInline(file.mimeType);
  const headers = new Headers();
  headers.set("Content-Type", file.mimeType || "application/octet-stream");
  headers.set("Content-Disposition", contentDisposition(file.fileName, inline));
  headers.set("Content-Length", String(range.end - range.start + 1));
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "private, max-age=3600");
  headers.set("X-Content-Type-Options", "nosniff");
  if (file.groupKey) headers.set("X-File-Parts", String(file.partCount || file.parts?.length || 1));
  if (range.type === "partial") {
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${totalSize}`);
  }

  const status = range.type === "partial" ? 206 : 200;
  if (headOnly) return new Response(null, { status, headers });

  return new Response(webStream(fileRange(file, range.start, range.end)), { status, headers });
}
