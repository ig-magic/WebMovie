import "server-only";
import { isMongoBackend } from "./env";
import {
  getIndexedFileById,
  getIndexedStats,
  listIndexedFiles,
  searchIndexedFiles
} from "./mongo-files";
import {
  getScannedFileById,
  getScannedStats,
  listScannedFiles,
  searchScannedFiles
} from "./telegram-scan";
import type { LibraryFile, LibraryStats } from "./types";

// The only place that chooses between the two backends. Every route/page
// calls these four functions and never touches MongoDB or the Telegram scan
// directly, so the branching lives in exactly one spot.
const PAGE_SIZE = 24;

function paginate(files: LibraryFile[], page: number, pageSize: number) {
  return {
    files: files.slice((page - 1) * pageSize, page * pageSize),
    total: files.length,
    totalPages: Math.max(1, Math.ceil(files.length / pageSize))
  };
}

export async function listFiles(
  options: { page?: number; pageSize?: number; kind?: string } = {}
): Promise<{ files: LibraryFile[]; total: number; totalPages: number }> {
  const page = Math.max(1, options.page || 1);
  const pageSize = Math.min(60, Math.max(1, options.pageSize || PAGE_SIZE));
  const kind = options.kind && options.kind !== "all" ? options.kind : undefined;

  const files = isMongoBackend() ? await listIndexedFiles(kind) : await listScannedFiles(kind);
  return paginate(files, page, pageSize);
}

export async function searchFiles(query: string, limit = 50): Promise<LibraryFile[]> {
  const clean = query.trim();
  if (!clean) return [];
  return isMongoBackend() ? searchIndexedFiles(clean, limit) : searchScannedFiles(clean, limit);
}

export async function findBestFile(query: string): Promise<LibraryFile | null> {
  return (await searchFiles(query, 1))[0] || null;
}

export async function getFileById(id: number): Promise<LibraryFile | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return isMongoBackend() ? getIndexedFileById(id) : getScannedFileById(id);
}

export async function getStats(): Promise<LibraryStats> {
  return isMongoBackend() ? getIndexedStats() : getScannedStats();
}
