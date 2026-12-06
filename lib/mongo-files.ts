import "server-only";
import { getMongoDb } from "./mongo-client";
import type { IndexedTelegramFile } from "./telegram-webhook-payload";
import type { FileKind, LibraryFile, LibraryPart, LibraryStats } from "./types";

const COLLECTION = "files";

// The Telegram message ID *is* the file's id — there is no separate
// database-generated id to keep in sync, which was a source of confusion in
// the previous version. One document per Telegram message/part.
type FileDocument = {
  messageId: number;
  channelId: string;
  fileName: string;
  title: string;
  caption: string | null;
  mimeType: string | null;
  fileSize: number | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  kind: FileKind;
  groupKey: string | null;
  partIndex: number | null;
  partCount: number | null;
  originalFileName: string | null;
  originalMimeType: string | null;
  originalFileSize: number | null;
  createdAt: string;
  indexedAt: string;
};

let indexesReady: Promise<void> | null = null;

async function collection() {
  const db = await getMongoDb();
  const col = db.collection<FileDocument>(COLLECTION);
  if (!indexesReady) {
    indexesReady = Promise.all([
      col.createIndex({ channelId: 1, messageId: 1 }, { unique: true }),
      col.createIndex({ createdAt: -1 }),
      col.createIndex({ groupKey: 1, partIndex: 1 }),
      col.createIndex({ kind: 1 }),
      col.createIndex({ title: "text", fileName: "text", originalFileName: "text", caption: "text" })
    ]).then(() => undefined);
  }
  await indexesReady;
  return col;
}

function visibleFilter() {
  // A split file has one document per part; only the first part (index 0)
  // represents the logical file in listings.
  return { $or: [{ groupKey: null }, { partIndex: 0 }] };
}

function toLibraryFile(doc: FileDocument): LibraryFile {
  return {
    id: doc.messageId,
    channelId: doc.channelId,
    messageId: doc.messageId,
    fileName: doc.originalFileName || doc.fileName,
    title: doc.title,
    caption: doc.caption,
    mimeType: doc.originalMimeType || doc.mimeType,
    fileSize: doc.originalFileSize ?? doc.fileSize,
    duration: doc.duration,
    width: doc.width,
    height: doc.height,
    kind: doc.kind,
    groupKey: doc.groupKey,
    partIndex: doc.partIndex,
    partCount: doc.partCount,
    originalFileName: doc.originalFileName,
    originalMimeType: doc.originalMimeType,
    originalFileSize: doc.originalFileSize,
    createdAt: doc.createdAt
  };
}

function toLibraryPart(doc: FileDocument): LibraryPart {
  return {
    id: doc.messageId,
    messageId: doc.messageId,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    fileSize: doc.fileSize || 0,
    partIndex: doc.partIndex ?? 0
  };
}

function rank(file: LibraryFile, query: string): number {
  const title = file.title.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  return 2;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function upsertFile(file: IndexedTelegramFile): Promise<void> {
  const col = await collection();
  const now = new Date().toISOString();
  await col.updateOne(
    { channelId: file.channelId, messageId: file.messageId },
    {
      $set: {
        channelId: file.channelId,
        messageId: file.messageId,
        fileName: file.fileName,
        title: file.title,
        caption: file.caption,
        mimeType: file.mimeType,
        fileSize: file.fileSize,
        duration: file.duration,
        width: file.width,
        height: file.height,
        kind: file.kind,
        groupKey: file.groupKey ?? null,
        partIndex: file.partIndex ?? null,
        partCount: file.partCount ?? null,
        originalFileName: file.originalFileName ?? null,
        originalMimeType: file.originalMimeType ?? null,
        originalFileSize: file.originalFileSize ?? null,
        createdAt: file.createdAt,
        indexedAt: now
      }
    },
    { upsert: true }
  );
}

export async function listIndexedFiles(kind?: string): Promise<LibraryFile[]> {
  const col = await collection();
  const query =
    kind && kind !== "all" ? { $and: [visibleFilter(), { kind: kind as FileKind }] } : visibleFilter();
  const docs = await col.find(query).sort({ createdAt: -1 }).toArray();
  return docs.map(toLibraryFile);
}

export async function searchIndexedFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];
  const col = await collection();
  const regex = new RegExp(escapeRegex(clean), "i");
  const docs = await col
    .find({
      $and: [
        visibleFilter(),
        { $or: [{ title: regex }, { fileName: regex }, { originalFileName: regex }, { caption: regex }] }
      ]
    })
    .sort({ createdAt: -1 })
    .limit(Math.max(limit * 5, 100))
    .toArray();

  return docs
    .map(toLibraryFile)
    .sort((a, b) => rank(a, clean) - rank(b, clean) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}

export async function getIndexedFileById(messageId: number): Promise<LibraryFile | null> {
  const col = await collection();
  const doc = await col.findOne({ messageId });
  if (!doc) return null;
  const file = toLibraryFile(doc);
  if (file.groupKey) {
    const parts = await col.find({ channelId: file.channelId, groupKey: file.groupKey }).sort({ partIndex: 1 }).toArray();
    file.parts = parts.map(toLibraryPart);
  }
  return file;
}

export async function getIndexedStats(): Promise<LibraryStats> {
  const col = await collection();
  const [row] = await col
    .aggregate<{ total: number; videos: number; documents: number; audio: number; totalSize: number }>([
      { $match: visibleFilter() },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          videos: { $sum: { $cond: [{ $eq: ["$kind", "video"] }, 1, 0] } },
          documents: { $sum: { $cond: [{ $eq: ["$kind", "document"] }, 1, 0] } },
          audio: { $sum: { $cond: [{ $eq: ["$kind", "audio"] }, 1, 0] } },
          totalSize: { $sum: { $ifNull: ["$originalFileSize", "$fileSize"] } }
        }
      }
    ])
    .toArray();

  return {
    total: row?.total || 0,
    videos: row?.videos || 0,
    documents: row?.documents || 0,
    audio: row?.audio || 0,
    totalSize: row?.totalSize || 0
  };
}
