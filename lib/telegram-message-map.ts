import type { CustomMessage } from "telegram/tl/custom/message";
import type { FileKind } from "./types";
import type { IndexedTelegramFile } from "./telegram-webhook-payload";
import { parseGroupCaption } from "./group-caption";

// Converts one MTProto message into the same shape the webhook produces
// (IndexedTelegramFile), so the live scanner, the bulk /index job, and
// MongoDB all agree on one file representation.
function kindFor(message: CustomMessage, mimeType?: string | null): FileKind {
  if (message.video || message.videoNote || mimeType?.startsWith("video/")) return "video";
  if (message.audio || mimeType?.startsWith("audio/")) return "audio";
  return "document";
}

export function messageToIndexedFile(message: CustomMessage, channelId: string): IndexedTelegramFile | null {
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
    channelId,
    messageId: message.id,
    fileName,
    title,
    caption,
    mimeType,
    fileSize: group?.originalFileSize || physicalSize || null,
    duration: Number(media.duration || 0) || null,
    width: Number(media.width || 0) || null,
    height: Number(media.height || 0) || null,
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
