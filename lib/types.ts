export type FileKind = "video" | "document" | "audio" | "other";

export type LibraryFile = {
  id: number;
  channelId: string;
  messageId: number;
  fileId: string;
  fileUniqueId?: string | null;
  fileName: string;
  title: string;
  caption?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  thumbFileId?: string | null;
  kind: FileKind;
  groupKey?: string | null;
  partIndex?: number | null;
  partCount?: number | null;
  originalFileName?: string | null;
  originalMimeType?: string | null;
  originalFileSize?: number | null;
  parts?: LibraryPart[];
  createdAt: string;
};

export type LibraryPart = {
  id: number;
  messageId: number;
  fileName: string;
  mimeType?: string | null;
  fileSize: number;
  partIndex: number;
};

export type LibraryStats = {
  total: number;
  videos: number;
  documents: number;
  audio: number;
  totalSize: number;
};