import "server-only";
import { Api } from "telegram";
import type { CustomMessage } from "telegram/tl/custom/message";
import type { FileKind, LibraryFile, LibraryPart, LibraryStats } from "./types";
import { parseGroupCaption } from "./group-caption";
import { getChannelEntity, getMtprotoClient, getMtprotoMessage } from "./mtproto";

type IndexCache = {
  files: LibraryFile[];
  createdAt: number;
  promise?: Promise<LibraryFile[]>;
  searches: Map<string, { createdAt: number; files: LibraryFile[] }>;
};

const globalStore = globalThis as typeof globalThis & {
  __filesathiTelegramIndex?: IndexCache;
};

const cache: IndexCache = (globalStore.__filesathiTelegramIndex ||= {
  files: [],
  createdAt: 0,
  searches: new Map()
});

function cacheTtlMs(): number {
  const seconds = Number.parseInt(process.env.TELEGRAM_INDEX_CACHE_SECONDS || "60", 10);
  return Math.max(5, Number.isFinite(seconds) ? seconds : 60) * 1000;
}

function scanLimit(): number {
  const limit = Number.parseInt(process.env.TELEGRAM_INDEX_LIMIT || "2000", 10);
  return Math.min(10000, Math.max(50, Number.isFinite(limit) ? limit : 2000));
}

function channelId(): string {
  return String(process.env.TELEGRAM_CHANNEL_ID || "");
}

function kindFor(message: CustomMessage, mimeType?: string | null): FileKind {
  if (message.video || message.videoNote || mimeType?.startsWith("video/")) return "video";
  if (message.audio || mimeType?.startsWith("audio/")) return "audio";
  return "document";
}

function mapMessage(message: CustomMessage): LibraryFile | null {
  const media = message.file;
  if (!media) return null;

  const physicalName = String(media.name || `telegram-file-${message.id}`);
  const physicalMime = media.mimeType || "application/octet-stream";
  const physicalSize = Number(media.size || 0);
  const caption = message.message?.trim() || null;
  const group = parseGroupCaption(caption);
  const mimeType = group?.originalMimeType || physicalMime;
  const kind = kindFor(message, mimeType);
  const fileName = group?.originalFileName || physicalName;
  const title = (group?.title || caption?.split("\n")[0] || fileName.replace(/\.[^.]+$/, "")).slice(0, 180);

  return {
    id: message.id,
    channelId: channelId(),
    messageId: message.id,
    fileId: `mtproto:${channelId()}:${message.id}`,
    fileName,
    title,
    caption,
    mimeType,
    fileSize: group?.originalFileSize || physicalSize || null,
    duration: Number(media.duration || 0) || null,
    width: Number(media.width || 0) || null,
    height: Number(media.height || 0) || null,
    thumbFileId: null,
    kind,
    groupKey: group?.groupKey || null,
    partIndex: group?.partIndex ?? null,
    partCount: group?.partCount ?? null,
    originalFileName: group?.originalFileName || null,
    originalMimeType: group?.originalMimeType || null,
    originalFileSize: group?.originalFileSize || null,
    createdAt: new Date((message.date || Math.floor(Date.now() / 1000)) * 1000).toISOString()
  };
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
  return [...map.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

async function scanMessages(limit: number): Promise<CustomMessage[]> {
  const client = await getMtprotoClient();
  const entity = await getChannelEntity();
  const messages: CustomMessage[] = [];
  for await (const raw of client.iterMessages(entity, { limit, waitTime: 0.2 })) {
    if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
  }
  return messages;
}

async function scanAllFiles(): Promise<LibraryFile[]> {
  const messages = await scanMessages(scanLimit());
  return dedupe(messages.map(mapMessage).filter((file): file is LibraryFile => Boolean(file)));
}

async function allFiles(): Promise<LibraryFile[]> {
  if (cache.createdAt && Date.now() - cache.createdAt < cacheTtlMs()) return cache.files;
  if (!cache.promise) {
    cache.promise = scanAllFiles()
      .then((files) => {
        cache.files = files;
        cache.createdAt = Date.now();
        cache.searches.clear();
        return files;
      })
      .finally(() => {
        cache.promise = undefined;
      });
  }
  return cache.promise;
}

function matches(file: LibraryFile, query: string): boolean {
  const needle = query.toLocaleLowerCase();
  return [file.title, file.fileName, file.caption || ""].some((value) =>
    value.toLocaleLowerCase().includes(needle)
  );
}

function rank(file: LibraryFile, query: string): number {
  const title = file.title.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  return 2;
}

export function clearTelegramIndexCache(): void {
  cache.files = [];
  cache.createdAt = 0;
  cache.searches.clear();
}

export async function listTelegramFiles(kind?: string): Promise<LibraryFile[]> {
  const files = await allFiles();
  return kind && kind !== "all" ? files.filter((file) => file.kind === kind) : files;
}

export async function searchTelegramFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `${clean.toLocaleLowerCase()}:${limit}`;
  const cached = cache.searches.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < cacheTtlMs()) return cached.files;

  let found: LibraryFile[] = [];
  try {
    const client = await getMtprotoClient();
    const entity = await getChannelEntity();
    const messages: CustomMessage[] = [];
    for await (const raw of client.iterMessages(entity, {
      search: clean,
      limit: Math.max(limit * 3, 40),
      waitTime: 0.1
    })) {
      if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
    }
    found = messages.map(mapMessage).filter((file): file is LibraryFile => Boolean(file));
  } catch {
    // Some bot/API combinations do not expose messages.search; fall back to the cache.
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
  try {
    const client = await getMtprotoClient();
    const entity = await getChannelEntity();
    for await (const raw of client.iterMessages(entity, {
      search: groupKey,
      limit: Math.max(expected + 5, 20),
      waitTime: 0.1
    })) {
      if (raw instanceof Api.Message) messages.push(raw as CustomMessage);
    }
  } catch {
    // Fall back to the cached history scan below.
  }

  let pairs = messages
    .map((message) => ({ message, file: mapMessage(message) }))
    .filter((item): item is { message: CustomMessage; file: LibraryFile } => Boolean(item.file));

  if (pairs.filter((item) => item.file.groupKey === groupKey).length < expected) {
    const all = await scanMessages(scanLimit());
    pairs = all
      .map((message) => ({ message, file: mapMessage(message) }))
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

export async function getTelegramFileById(messageId: number): Promise<LibraryFile | null> {
  if (!Number.isSafeInteger(messageId) || messageId < 1) return null;
  try {
    const message = await getMtprotoMessage(messageId);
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

export async function getTelegramStats(): Promise<LibraryStats> {
  const files = await allFiles();
  return {
    total: files.length,
    videos: files.filter((file) => file.kind === "video").length,
    documents: files.filter((file) => file.kind === "document").length,
    audio: files.filter((file) => file.kind === "audio").length,
    totalSize: files.reduce((total, file) => total + (file.fileSize || 0), 0)
  };
}
