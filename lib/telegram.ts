import "server-only";
import type { FileKind } from "./types";
import { parseGroupCaption } from "./group-caption";

export type IndexedTelegramFile = {
  channelId: string;
  messageId: number;
  fileId: string;
  fileUniqueId: string | null;
  fileName: string;
  title: string;
  caption: string | null;
  mimeType: string | null;
  fileSize: number | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  thumbFileId: string | null;
  kind: FileKind;
  groupKey?: string | null;
  partIndex?: number | null;
  partCount?: number | null;
  originalFileName?: string | null;
  originalMimeType?: string | null;
  originalFileSize?: number | null;
  createdAt: string;
};

type TelegramMedia = {
  file_id: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  duration?: number;
  width?: number;
  height?: number;
  thumbnail?: { file_id: string };
  thumb?: { file_id: string };
};

export type TelegramMessage = {
  message_id: number;
  date?: number;
  caption?: string;
  chat?: { id: number | string };
  video?: TelegramMedia;
  animation?: TelegramMedia;
  document?: TelegramMedia;
  audio?: TelegramMedia;
  voice?: TelegramMedia;
  video_note?: TelegramMedia;
};

export type TelegramUpdate = {
  channel_post?: TelegramMessage;
  edited_channel_post?: TelegramMessage;
};

function apiBase(): string {
  return (process.env.TELEGRAM_API_BASE_URL || "https://api.telegram.org").replace(/\/$/, "");
}

function fileBase(): string {
  return (
    process.env.TELEGRAM_FILE_BASE_URL ||
    `${apiBase()}/file`
  ).replace(/\/$/, "");
}

function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  return token;
}

function extensionFor(mime?: string): string {
  if (mime === "application/pdf") return "pdf";
  if (mime === "video/mp4") return "mp4";
  if (mime === "audio/mpeg") return "mp3";
  if (mime?.startsWith("video/")) return mime.split("/")[1] || "mp4";
  if (mime?.startsWith("audio/")) return mime.split("/")[1] || "audio";
  return "file";
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 180);
}

export function isExpectedChannel(message: TelegramMessage): boolean {
  const expected = process.env.TELEGRAM_CHANNEL_ID;
  if (!expected) return false;
  return String(message.chat?.id) === String(expected);
}

export function extractTelegramFile(message: TelegramMessage): IndexedTelegramFile | null {
  let media: TelegramMedia | undefined;
  let kind: FileKind = "other";

  if (message.video || message.animation || message.video_note) {
    media = message.video || message.animation || message.video_note;
    kind = "video";
  } else if (message.audio || message.voice) {
    media = message.audio || message.voice;
    kind = "audio";
  } else if (message.document) {
    media = message.document;
    kind = media.mime_type?.startsWith("video/")
      ? "video"
      : media.mime_type?.startsWith("audio/")
        ? "audio"
        : "document";
  }

  if (!media?.file_id || !message.chat?.id) return null;

  const fallbackName = `telegram-${kind}-${message.message_id}.${extensionFor(media.mime_type)}`;
  const physicalName = cleanTitle(media.file_name || fallbackName);
  const caption = message.caption?.trim() || null;
  const group = parseGroupCaption(caption);
  const groupKind: FileKind = group?.originalMimeType.startsWith("video/")
    ? "video"
    : group?.originalMimeType.startsWith("audio/")
      ? "audio"
      : group
        ? "document"
        : kind;
  const fileName = physicalName;
  const captionTitle = group?.title || caption?.split("\n")[0];
  const titleSource = group?.originalFileName || fileName;
  const title = cleanTitle(captionTitle || titleSource.replace(/\.[^.]+$/, "") || fallbackName);

  return {
    channelId: String(message.chat.id),
    messageId: message.message_id,
    fileId: media.file_id,
    fileUniqueId: media.file_unique_id || null,
    fileName,
    title,
    caption,
    mimeType: group?.originalMimeType || media.mime_type || null,
    fileSize: media.file_size || null,
    duration: media.duration || null,
    width: media.width || null,
    height: media.height || null,
    thumbFileId: media.thumbnail?.file_id || media.thumb?.file_id || null,
    kind: group ? groupKind : kind,
    groupKey: group?.groupKey || null,
    partIndex: group?.partIndex ?? null,
    partCount: group?.partCount ?? null,
    originalFileName: group?.originalFileName || null,
    originalMimeType: group?.originalMimeType || null,
    originalFileSize: group?.originalFileSize || null,
    createdAt: new Date((message.date || Math.floor(Date.now() / 1000)) * 1000).toISOString()
  };
}

export async function getTelegramFileUrl(fileId: string): Promise<string> {
  const token = botToken();
  const endpoint = `${apiBase()}/bot${token}/getFile`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId }),
    cache: "no-store"
  });

  const data = (await response.json()) as {
    ok?: boolean;
    result?: { file_path?: string };
    description?: string;
  };

  if (!response.ok || !data.ok || !data.result?.file_path) {
    throw new Error(data.description || "Telegram could not resolve this file");
  }

  return `${fileBase()}/bot${token}/${data.result.file_path}`;
}

export async function fetchTelegramFile(fileId: string, range?: string | null): Promise<Response> {
  const url = await getTelegramFileUrl(fileId);
  const headers = new Headers();
  if (range) headers.set("Range", range);
  return fetch(url, { headers, cache: "no-store" });
}