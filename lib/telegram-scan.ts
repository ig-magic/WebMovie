import "server-only";
import { Api } from "telegram";
import type { CustomMessage } from "telegram/tl/custom/message";
import type { LibraryFile, LibraryPart, LibraryStats } from "./types";
import { getChannelEntity, getTelegramClient, getTelegramMessage } from "./telegram-client";
import { telegramAuthMode } from "./env";
import { withTimeout } from "./async";
import { messageToIndexedFile } from "./telegram-message-map";

// Used only for DATA_BACKEND=telegram (no database): lists/searches the
// channel by scanning it live through the bot, with bounded concurrency and
// wall-clock budgets so a slow/large channel can never hang the site.

type IndexCache = {
  files: LibraryFile[];
  createdAt: number;
  promise?: Promise<LibraryFile[]>;
  searches: Map<string, { createdAt: number; files: LibraryFile[] }>;
};

const cache: IndexCache = ((globalThis as typeof globalThis & { __filesathiScan?: IndexCache })
  .__filesathiScan ||= { files: [], createdAt: 0, searches: new Map() });

function cacheTtlMs(): number {
  const seconds = Number.parseInt(process.env.TELEGRAM_INDEX_CACHE_SECONDS || "60", 10);
  return Math.max(5, Number.isFinite(seconds) ? seconds : 60) * 1000;
}

function scanLimit(): number {
  const limit = Number.parseInt(process.env.TELEGRAM_INDEX_LIMIT || "2000", 10);
  return Math.min(10000, Math.max(50, Number.isFinite(limit) ? limit : 2000));
}

function scanBudgetMs(): number {
  const seconds = Number.parseInt(process.env.TELEGRAM_SCAN_BUDGET_SECONDS || "15", 10);
  return Math.max(3, Number.isFinite(seconds) ? seconds : 15) * 1000;
}

function homepageWaitBudgetMs(): number {
  const seconds = Number.parseInt(process.env.TELEGRAM_HOMEPAGE_WAIT_SECONDS || "6", 10);
  return Math.max(1, Number.isFinite(seconds) ? seconds : 6) * 1000;
}

function channelId(): string {
  return String(process.env.TELEGRAM_CHANNEL_ID || "");
}

function mapMessage(message: CustomMessage): LibraryFile | null {
  const file = messageToIndexedFile(message, channelId());
  if (!file) return null;
  return { id: file.messageId, ...file };
}

function safeMapMessage(message: CustomMessage): LibraryFile | null {
  try {
    return mapMessage(message);
  } catch {
    return null;
  }
}

function dedupe(files: LibraryFile[]): LibraryFile[] {
  const map = new Map<string, LibraryFile>();
  for (const file of files) {
    const key = file.groupKey ? `group:${file.groupKey}` : `message:${file.messageId}`;
    const existing = map.get(key);
    if (!existing || (file.partIndex === 0 && existing.partIndex !== 0)) {
      map.set(key, file);
    }
  }
  return [...map.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// Bots cannot call messages.GetHistory (Telegram returns BOT_METHOD_INVALID).
// Instead, find the current top message ID through channels.GetFullChannel,
// then fetch recent IDs in bounded, timed batches of channels.GetMessages.
async function botTopMessageId(): Promise<number> {
  const client = await getTelegramClient();
  const entity = await getChannelEntity();
  let topId = 0;

  try {
    const full = await withTimeout(
      client.invoke(new Api.channels.GetFullChannel({ channel: entity })),
      8000,
      "channels.GetFullChannel"
    );
    if (full.fullChat instanceof Api.ChannelFull) {
      topId = Math.max(
        Number(full.fullChat.readInboxMaxId || 0),
        Number(full.fullChat.readOutboxMaxId || 0),
        Number(full.fullChat.pinnedMsgId || 0)
      );
    }
  } catch (error) {
    console.warn("Could not read full Telegram channel info:", error);
  }

  // The read position can lag behind the real channel top. A low-pts
  // difference call surfaces the current dialog top as a fallback/refinement.
  try {
    const difference = await withTimeout(
      client.invoke(
        new Api.updates.GetChannelDifference({
          force: true,
          channel: entity,
          filter: new Api.ChannelMessagesFilterEmpty(),
          pts: 1,
          limit: 1
        })
      ),
      5000,
      "updates.GetChannelDifference"
    );
    if (difference instanceof Api.updates.ChannelDifferenceTooLong) {
      if (difference.dialog instanceof Api.Dialog) {
        topId = Math.max(topId, Number(difference.dialog.topMessage || 0));
      }
      for (const message of difference.messages) {
        if (message instanceof Api.Message) topId = Math.max(topId, message.id);
      }
    } else if (difference instanceof Api.updates.ChannelDifference) {
      for (const message of difference.newMessages) {
        if (message instanceof Api.Message) topId = Math.max(topId, message.id);
      }
    }
  } catch (error) {
    console.warn("Could not determine the Telegram channel top message:", error);
  }

  return topId;
}

async function scanBotMessages(limit: number): Promise<CustomMessage[]> {
  const client = await getTelegramClient();
  const entity = await getChannelEntity();
  const topId = await botTopMessageId();
  if (topId < 1) {
    console.warn(
      "Telegram scan could not determine the channel top message. " +
        "Check that the bot is an admin of the channel, or switch to DATA_BACKEND=mongodb."
    );
    return [];
  }

  const firstId = Math.max(1, topId - limit + 1);
  const ranges: { start: number; end: number }[] = [];
  for (let batchEnd = topId; batchEnd >= firstId; batchEnd -= 200) {
    ranges.push({ start: Math.max(firstId, batchEnd - 199), end: batchEnd });
  }

  const messages: CustomMessage[] = [];
  const deadline = Date.now() + scanBudgetMs();
  // A handful of requests in flight at once keeps the single MTProto
  // connection responsive. Firing everything at once makes requests queue
  // behind each other until they all time out together.
  const CONCURRENCY = 3;
  const BATCH_TIMEOUT_MS = 6000;
  let truncated = false;

  for (let index = 0; index < ranges.length; index += CONCURRENCY) {
    if (Date.now() >= deadline) {
      truncated = true;
      break;
    }
    const wave = ranges.slice(index, index + CONCURRENCY);
    const results = await Promise.allSettled(
      wave.map(async ({ start, end }) => {
        const ids = Array.from({ length: end - start + 1 }, (_, offset) => end - offset);
        return withTimeout(client.getMessages(entity, { ids }), BATCH_TIMEOUT_MS, `channels.GetMessages (${start}-${end})`);
      })
    );

    for (const result of results) {
      if (result.status === "fulfilled") {
        for (const raw of result.value) {
          if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
        }
      } else {
        console.warn("A Telegram history batch failed:", result.reason);
      }
    }
  }

  console.info(
    `Telegram scan: top=${topId}, window=${firstId}-${topId}, files/messages=${messages.length}` +
      (truncated ? " (stopped early, time budget reached)" : "")
  );
  return messages.sort((a, b) => b.id - a.id);
}

async function scanMessages(limit: number): Promise<CustomMessage[]> {
  if (telegramAuthMode() === "bot") return scanBotMessages(limit);

  const client = await getTelegramClient();
  const entity = await getChannelEntity();
  const messages: CustomMessage[] = [];
  for await (const raw of client.iterMessages(entity, { limit, waitTime: 0.2 })) {
    if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
  }
  return messages;
}

async function scanAllFiles(): Promise<LibraryFile[]> {
  const messages = await scanMessages(scanLimit());
  return dedupe(messages.map(safeMapMessage).filter((file): file is LibraryFile => Boolean(file)));
}

function ensureScanInFlight(): Promise<LibraryFile[]> {
  if (!cache.promise) {
    cache.promise = scanAllFiles()
      .then((files) => {
        cache.files = files;
        cache.createdAt = Date.now();
        cache.searches.clear();
        return files;
      })
      .catch((error) => {
        console.error("Telegram library scan failed:", error);
        cache.createdAt = Date.now();
        cache.searches.clear();
        return cache.files;
      })
      .finally(() => {
        cache.promise = undefined;
      });
  }
  return cache.promise;
}

async function allFiles(): Promise<LibraryFile[]> {
  if (cache.createdAt && Date.now() - cache.createdAt < cacheTtlMs()) return cache.files;

  const scan = ensureScanInFlight();

  // A cold cache (e.g. right after a deploy) would otherwise force the very
  // first request to wait for the entire scan. Cap how long a request will
  // wait and let the scan keep running in the background for next time.
  if (cache.files.length > 0) return cache.files;

  const timeout = new Promise<LibraryFile[]>((resolve) => {
    setTimeout(() => resolve(cache.files), homepageWaitBudgetMs());
  });
  return Promise.race([scan, timeout]);
}

function matches(file: LibraryFile, query: string): boolean {
  const needle = query.toLocaleLowerCase();
  return [file.title, file.fileName, file.caption || ""].some((value) => value.toLocaleLowerCase().includes(needle));
}

function rank(file: LibraryFile, query: string): number {
  const title = file.title.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  return 2;
}

export function clearTelegramScanCache(): void {
  cache.files = [];
  cache.createdAt = 0;
  cache.searches.clear();
}

export async function listScannedFiles(kind?: string): Promise<LibraryFile[]> {
  const files = await allFiles();
  return kind && kind !== "all" ? files.filter((file) => file.kind === kind) : files;
}

export async function searchScannedFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `${clean.toLocaleLowerCase()}:${limit}`;
  const cached = cache.searches.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < cacheTtlMs()) return cached.files;

  let found: LibraryFile[] = [];
  if (telegramAuthMode() === "user") {
    try {
      const client = await getTelegramClient();
      const entity = await getChannelEntity();
      const messages: CustomMessage[] = [];
      for await (const raw of client.iterMessages(entity, { search: clean, limit: Math.max(limit * 3, 40), waitTime: 0.1 })) {
        if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
      }
      found = messages.map(safeMapMessage).filter((file): file is LibraryFile => Boolean(file));
    } catch {
      // Fall back to the bounded scan below.
    }
  }

  if (found.length < limit) {
    const local = (await allFiles()).filter((file) => matches(file, clean));
    found = [...found, ...local];
  }

  const files = dedupe(found)
    .filter((file) => matches(file, clean))
    .sort((a, b) => rank(a, clean) - rank(b, clean) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);

  cache.searches.set(cacheKey, { createdAt: Date.now(), files });
  return files;
}

async function groupParts(groupKey: string, expected: number): Promise<LibraryPart[]> {
  const messages: CustomMessage[] = [];
  if (telegramAuthMode() === "user") {
    try {
      const client = await getTelegramClient();
      const entity = await getChannelEntity();
      for await (const raw of client.iterMessages(entity, { search: groupKey, limit: Math.max(expected + 5, 20), waitTime: 0.1 })) {
        if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
      }
    } catch {
      // Fall back to the bounded scan below.
    }
  }

  let pairs = messages
    .map((message) => ({ message, file: safeMapMessage(message) }))
    .filter((item): item is { message: CustomMessage; file: LibraryFile } => Boolean(item.file));

  if (pairs.filter((item) => item.file.groupKey === groupKey).length < expected) {
    const all = await scanMessages(scanLimit());
    pairs = all
      .map((message) => ({ message, file: safeMapMessage(message) }))
      .filter((item): item is { message: CustomMessage; file: LibraryFile } => Boolean(item.file));
  }

  return pairs
    .filter((item) => item.file.groupKey === groupKey)
    .map(({ message, file }) => ({
      id: message.id,
      messageId: message.id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileSize: Number(message.file?.size || 0),
      partIndex: file.partIndex ?? 0
    }))
    .sort((a, b) => a.partIndex - b.partIndex);
}

export async function getScannedFileById(messageId: number): Promise<LibraryFile | null> {
  if (!Number.isSafeInteger(messageId) || messageId < 1) return null;
  try {
    const message = await getTelegramMessage(messageId);
    const file = mapMessage(message);
    if (!file) return null;
    if (file.groupKey) {
      file.parts = await groupParts(file.groupKey, file.partCount || 1);
    }
    return file;
  } catch {
    return null;
  }
}

export async function getScannedStats(): Promise<LibraryStats> {
  const files = await allFiles();
  return {
    total: files.length,
    videos: files.filter((file) => file.kind === "video").length,
    documents: files.filter((file) => file.kind === "document").length,
    audio: files.filter((file) => file.kind === "audio").length,
    totalSize: files.reduce((total, file) => total + (file.fileSize || 0), 0)
  };
}
