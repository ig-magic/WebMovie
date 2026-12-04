import "server-only";
import { isDemoMode } from "./db";
import { getFileById } from "./files";
import { fetchTelegramFile } from "./telegram";
import { contentDisposition } from "./format";
import { safeInline } from "./mime";
import { useMtprotoBackend } from "./mtproto";
import { serveMtprotoFile } from "./mtproto-stream";

export async function serveLibraryFile(
  id: number,
  request: Request,
  requestedInline: boolean,
  headOnly = false
): Promise<Response> {
  const file = await getFileById(id);
  if (!file) return new Response("File not found", { status: 404 });

  if (isDemoMode()) {
    return new Response(
      "This is a demo item. Configure DATABASE_URL and the Telegram backend to serve real files.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  if (useMtprotoBackend()) {
    try {
      return await serveMtprotoFile(file, request, requestedInline, headOnly);
    } catch (error) {
      console.error("MTProto file delivery failed:", error);
      return new Response(
        "MTProto delivery failed. Check the user session, channel access, and Telegram file limits.",
        { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }
  }

  if (file.groupKey) {
    return new Response(
      "This is a multi-part file and requires MEDIA_BACKEND=mtproto.",
      { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  try {
    const telegramResponse = await fetchTelegramFile(file.fileId, request.headers.get("range"));
    if (!telegramResponse.ok && telegramResponse.status !== 206) {
      return new Response("Telegram could not provide this file. It may exceed the Bot API download limit.", {
        status: 502,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }

    const headers = new Headers();
    for (const name of [
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified"
    ]) {
      const value = telegramResponse.headers.get(name);
      if (value) headers.set(name, value);
    }

    headers.set(
      "Content-Type",
      file.mimeType || telegramResponse.headers.get("content-type") || "application/octet-stream"
    );
    headers.set(
      "Content-Disposition",
      contentDisposition(file.fileName, requestedInline && safeInline(file.mimeType))
    );
    headers.set("Accept-Ranges", headers.get("accept-ranges") || "bytes");
    headers.set("Cache-Control", "private, max-age=3600");
    headers.set("X-Content-Type-Options", "nosniff");

    if (headOnly) {
      await telegramResponse.body?.cancel();
      return new Response(null, { status: telegramResponse.status, headers });
    }

    return new Response(telegramResponse.body, {
      status: telegramResponse.status,
      headers
    });
  } catch (error) {
    console.error("Telegram file delivery failed:", error);
    return new Response("File delivery failed. Check the bot token, channel access, and file-size limit.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}
