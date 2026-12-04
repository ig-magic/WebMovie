import "server-only";
import type { FileRow } from "./db";
import { getMongoDb } from "./mongo";
import type { IndexedTelegramFile } from "./telegram";
import type { FileKind, LibraryFile, LibraryPart, LibraryStats } from "./types";

const COLLECTION = "telegram_files";
let indexesPromise: Promise<void> | null = null;

type MongoFileRow = FileRow & { _id?: unknown };

function visibleFilter() {
  return { $or: [{ group_key: null }, { part_index: 0 }] };
}

function toLibraryFile(row: MongoFileRow): LibraryFile {
  const grouped = Boolean(row.group_key);
  return {
    id: Number(row.id),
    channelId: row.channel_id,
    messageId: Number(row.message_id),
    fileId: row.file_id,
    fileUniqueId: row.file_unique_id,
    fileName: grouped ? row.original_file_name || row.file_name : row.file_name,
    title: row.title,
    caption: row.caption,
    mimeType: grouped ? row.original_mime_type || row.mime_type : row.mime_type,
    fileSize: grouped
      ? row.original_file_size === null
        ? null
        : Number(row.original_file_size)
      : row.file_size === null
        ? null
        : Number(row.file_size),
    duration: row.duration,
    width: row.width,
    height: row.height,
    thumbFileId: row.thumb_file_id,
    kind: (["video", "document", "audio"].includes(row.kind) ? row.kind : "other") as FileKind,
    groupKey: row.group_key,
    partIndex: row.part_index,
    partCount: row.part_count,
    originalFileName: row.original_file_name,
    originalMimeType: row.original_mime_type,
    originalFileSize: row.original_file_size === null ? null : Number(row.original_file_size),
    createdAt: new Date(row.created_at).toISOString()
  };
}

function toLibraryPart(row: MongoFileRow): LibraryPart {
  return {
    id: Number(row.id),
    messageId: Number(row.message_id),
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size || 0),
    partIndex: row.part_index ?? 0
  };
}

async function collection() {
  const db = await getMongoDb();
  const col = db.collection<MongoFileRow>(COLLECTION);
  if (!indexesPromise) {
    indexesPromise = Promise.all([
      col.createIndex({ channel_id: 1, message_id: 1 }, { unique: true }),
      col.createIndex({ created_at: -1 }),
      col.createIndex({ group_key: 1, part_index: 1 }),
      col.createIndex({ kind: 1 })
    ]).then(() => undefined);
  }
  await indexesPromise;
  return col;
}

export async function listMongoFiles(kind?: string): Promise<LibraryFile[]> {
  const col = await collection();
  const query = kind && kind !== "all" ? { $and: [visibleFilter(), { kind }] } : visibleFilter();
  const rows = await col.find(query).sort({ created_at: -1 }).toArray();
  return rows.map(toLibraryFile);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rank(file: LibraryFile, query: string): number {
  const title = file.title.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  return 2;
}

export async function searchMongoFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];
  const col = await collection();
  const regex = new RegExp(escapeRegex(clean), "i");
  const rows = await col
    .find({
      $and: [
        visibleFilter(),
        {
          $or: [
            { title: regex },
            { file_name: regex },
            { original_file_name: regex },
            { caption: regex }
          ]
        }
      ]
    })
    .sort({ created_at: -1 })
    .limit(Math.max(limit * 5, 100))
    .toArray();

  return rows
    .map(toLibraryFile)
    .sort(
      (a, b) =>
        rank(a, clean) - rank(b, clean) ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    .slice(0, limit);
}

export async function getMongoFileById(id: number): Promise<LibraryFile | null> {
  const col = await collection();
  const row = await col.findOne({ id });
  if (!row) return null;
  const file = toLibraryFile(row);
  if (file.groupKey) {
    const parts = await col
      .find({ channel_id: file.channelId, group_key: file.groupKey })
      .sort({ part_index: 1 })
      .toArray();
    file.parts = parts.map(toLibraryPart);
  }
  return file;
}

export async function getMongoStats(): Promise<LibraryStats> {
  const col = await collection();
  const rows = await col
    .aggregate<{
      total: number;
      videos: number;
      documents: number;
      audio: number;
      total_size: number;
    }>([
      { $match: visibleFilter() },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          videos: { $sum: { $cond: [{ $eq: ["$kind", "video"] }, 1, 0] } },
          documents: { $sum: { $cond: [{ $eq: ["$kind", "document"] }, 1, 0] } },
          audio: { $sum: { $cond: [{ $eq: ["$kind", "audio"] }, 1, 0] } },
          total_size: {
            $sum: { $ifNull: ["$original_file_size", { $ifNull: ["$file_size", 0] }] }
          }
        }
      }
    ])
    .toArray();
  const row = rows[0];
  return {
    total: row?.total || 0,
    videos: row?.videos || 0,
    documents: row?.documents || 0,
    audio: row?.audio || 0,
    totalSize: Number(row?.total_size || 0)
  };
}

export async function upsertMongoFile(file: IndexedTelegramFile): Promise<void> {
  const col = await collection();
  const document: MongoFileRow = {
    id: file.messageId,
    channel_id: file.channelId,
    message_id: file.messageId,
    file_id: file.fileId,
    file_unique_id: file.fileUniqueId,
    file_name: file.fileName,
    title: file.title,
    caption: file.caption,
    mime_type: file.mimeType,
    file_size: file.fileSize,
    duration: file.duration,
    width: file.width,
    height: file.height,
    thumb_file_id: file.thumbFileId,
    kind: file.kind,
    group_key: file.groupKey || null,
    part_index: file.partIndex ?? null,
    part_count: file.partCount ?? null,
    original_file_name: file.originalFileName || null,
    original_mime_type: file.originalMimeType || null,
    original_file_size: file.originalFileSize ?? null,
    created_at: new Date(file.createdAt),
    indexed_at: new Date()
  };

  await col.updateOne(
    { channel_id: file.channelId, message_id: file.messageId },
    { $set: document },
    { upsert: true }
  );
}
