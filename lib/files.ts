import "server-only";
import { getDb, isDemoMode, type FileRow } from "./db";
import { useMongoIndex, useTelegramIndex } from "./data-mode";
import { demoFiles, demoStats } from "./demo";
import {
  getMongoFileById,
  getMongoStats,
  listMongoFiles,
  searchMongoFiles
} from "./mongo-index";
import type { FileKind, LibraryFile, LibraryPart, LibraryStats } from "./types";
import {
  getTelegramFileById,
  getTelegramStats,
  listTelegramFiles,
  searchTelegramFiles
} from "./telegram-index";

const PAGE_SIZE = 24;

function toLibraryFile(row: FileRow): LibraryFile {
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

function toLibraryPart(row: FileRow): LibraryPart {
  return {
    id: Number(row.id),
    messageId: Number(row.message_id),
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size || 0),
    partIndex: row.part_index ?? 0
  };
}

function matches(file: LibraryFile, query: string): boolean {
  const needle = query.toLocaleLowerCase();
  return [file.title, file.fileName, file.caption || ""].some((value) =>
    value.toLocaleLowerCase().includes(needle)
  );
}

function paginate(files: LibraryFile[], page: number, pageSize: number) {
  return {
    files: files.slice((page - 1) * pageSize, page * pageSize),
    total: files.length,
    totalPages: Math.max(1, Math.ceil(files.length / pageSize))
  };
}

export async function listFiles(options: {
  page?: number;
  pageSize?: number;
  kind?: string;
} = {}): Promise<{ files: LibraryFile[]; total: number; totalPages: number }> {
  const page = Math.max(1, options.page || 1);
  const pageSize = Math.min(60, Math.max(1, options.pageSize || PAGE_SIZE));
  const kind = options.kind && options.kind !== "all" ? options.kind : null;

  if (isDemoMode()) {
    const filtered = kind ? demoFiles.filter((file) => file.kind === kind) : demoFiles;
    return paginate(filtered, page, pageSize);
  }

  if (useTelegramIndex()) {
    return paginate(await listTelegramFiles(kind || undefined), page, pageSize);
  }

  if (useMongoIndex()) {
    return paginate(await listMongoFiles(kind || undefined), page, pageSize);
  }

  const db = getDb();
  if (!db) return { files: [], total: 0, totalPages: 1 };
  const offset = (page - 1) * pageSize;
  const rows = kind
    ? await db<FileRow[]>`
        SELECT * FROM telegram_files
        WHERE (group_key IS NULL OR part_index = 0) AND kind = ${kind}
        ORDER BY created_at DESC LIMIT ${pageSize} OFFSET ${offset}
      `
    : await db<FileRow[]>`
        SELECT * FROM telegram_files
        WHERE (group_key IS NULL OR part_index = 0)
        ORDER BY created_at DESC LIMIT ${pageSize} OFFSET ${offset}
      `;
  const countRows = kind
    ? await db<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM telegram_files
        WHERE (group_key IS NULL OR part_index = 0) AND kind = ${kind}
      `
    : await db<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM telegram_files
        WHERE (group_key IS NULL OR part_index = 0)
      `;
  const total = countRows[0]?.count || 0;

  return {
    files: rows.map(toLibraryFile),
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize))
  };
}

export async function searchFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];

  if (isDemoMode()) {
    return demoFiles.filter((file) => matches(file, clean)).slice(0, limit);
  }

  if (useTelegramIndex()) {
    return searchTelegramFiles(clean, limit);
  }

  if (useMongoIndex()) {
    return searchMongoFiles(clean, limit);
  }

  const db = getDb();
  if (!db) return [];
  const contains = `%${clean}%`;
  const startsWith = `${clean}%`;
  const rows = await db<FileRow[]>`
    SELECT * FROM telegram_files
    WHERE (group_key IS NULL OR part_index = 0)
      AND (
        title ILIKE ${contains}
        OR file_name ILIKE ${contains}
        OR original_file_name ILIKE ${contains}
        OR COALESCE(caption, '') ILIKE ${contains}
      )
    ORDER BY
      CASE
        WHEN LOWER(title) = LOWER(${clean}) THEN 0
        WHEN title ILIKE ${startsWith} THEN 1
        ELSE 2
      END,
      created_at DESC
    LIMIT ${Math.min(100, Math.max(1, limit))}
  `;
  return rows.map(toLibraryFile);
}

export async function getFileById(id: number): Promise<LibraryFile | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;

  if (isDemoMode()) {
    return demoFiles.find((file) => file.id === id) || null;
  }

  if (useTelegramIndex()) {
    return getTelegramFileById(id);
  }

  if (useMongoIndex()) {
    return getMongoFileById(id);
  }

  const db = getDb();
  if (!db) return null;
  const rows = await db<FileRow[]>`SELECT * FROM telegram_files WHERE id = ${id} LIMIT 1`;
  if (!rows[0]) return null;
  const file = toLibraryFile(rows[0]);

  if (file.groupKey) {
    const partRows = await db<FileRow[]>`
      SELECT * FROM telegram_files
      WHERE channel_id = ${file.channelId} AND group_key = ${file.groupKey}
      ORDER BY part_index ASC
    `;
    file.parts = partRows.map(toLibraryPart);
  }

  return file;
}

export async function getStats(): Promise<LibraryStats> {
  if (isDemoMode()) return demoStats;
  if (useTelegramIndex()) return getTelegramStats();
  if (useMongoIndex()) return getMongoStats();

  const db = getDb();
  if (!db) return { total: 0, videos: 0, documents: 0, audio: 0, totalSize: 0 };
  const rows = await db<
    {
      total: number;
      videos: number;
      documents: number;
      audio: number;
      total_size: string | number | null;
    }[]
  >`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE kind = 'video')::int AS videos,
      COUNT(*) FILTER (WHERE kind = 'document')::int AS documents,
      COUNT(*) FILTER (WHERE kind = 'audio')::int AS audio,
      COALESCE(SUM(COALESCE(original_file_size, file_size)), 0) AS total_size
    FROM telegram_files
    WHERE (group_key IS NULL OR part_index = 0)
  `;
  const row = rows[0];
  return {
    total: row?.total || 0,
    videos: row?.videos || 0,
    documents: row?.documents || 0,
    audio: row?.audio || 0,
    totalSize: Number(row?.total_size || 0)
  };
}

export async function findBestFile(query: string): Promise<LibraryFile | null> {
  return (await searchFiles(query, 1))[0] || null;
}