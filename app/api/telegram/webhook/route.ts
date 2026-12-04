import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { useMongoIndex, useTelegramIndex } from "@/lib/data-mode";
import { clearTelegramIndexCache } from "@/lib/telegram-index";
import { upsertMongoFile } from "@/lib/mongo-index";
import { extractTelegramFile, isExpectedChannel, type TelegramUpdate } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validSecret(received: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!process.env.TELEGRAM_WEBHOOK_SECRET || !process.env.TELEGRAM_CHANNEL_ID) {
    return NextResponse.json({ error: "Webhook is not configured" }, { status: 503 });
  }
  if (!validSecret(request.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = (await request.json()) as TelegramUpdate;
    const message = update.channel_post || update.edited_channel_post;
    if (!message) return NextResponse.json({ ok: true, ignored: "No channel post" });
    if (!isExpectedChannel(message)) return NextResponse.json({ ok: true, ignored: "Other channel" });

    const file = extractTelegramFile(message);
    if (!file) return NextResponse.json({ ok: true, ignored: "No supported file" });

    if (useTelegramIndex()) {
      clearTelegramIndexCache();
      return NextResponse.json({ ok: true, indexed: "telegram-cache-cleared" });
    }

    if (useMongoIndex()) {
      await upsertMongoFile(file);
      return NextResponse.json({ ok: true, indexed: file.messageId, backend: "mongodb" });
    }

    const db = getDb();
    if (!db) return NextResponse.json({ error: "Database is not configured" }, { status: 503 });

    await db`
      INSERT INTO telegram_files (
        channel_id, message_id, file_id, file_unique_id, file_name, title,
        caption, mime_type, file_size, duration, width, height,
        thumb_file_id, kind, group_key, part_index, part_count,
        original_file_name, original_mime_type, original_file_size,
        created_at, indexed_at
      ) VALUES (
        ${file.channelId}, ${file.messageId}, ${file.fileId}, ${file.fileUniqueId},
        ${file.fileName}, ${file.title}, ${file.caption}, ${file.mimeType},
        ${file.fileSize}, ${file.duration}, ${file.width}, ${file.height},
        ${file.thumbFileId}, ${file.kind}, ${file.groupKey || null},
        ${file.partIndex ?? null}, ${file.partCount ?? null},
        ${file.originalFileName || null}, ${file.originalMimeType || null},
        ${file.originalFileSize ?? null}, ${file.createdAt}, NOW()
      )
      ON CONFLICT (channel_id, message_id) DO UPDATE SET
        file_id = EXCLUDED.file_id,
        file_unique_id = EXCLUDED.file_unique_id,
        file_name = EXCLUDED.file_name,
        title = EXCLUDED.title,
        caption = EXCLUDED.caption,
        mime_type = EXCLUDED.mime_type,
        file_size = EXCLUDED.file_size,
        duration = EXCLUDED.duration,
        width = EXCLUDED.width,
        height = EXCLUDED.height,
        thumb_file_id = EXCLUDED.thumb_file_id,
        kind = EXCLUDED.kind,
        group_key = EXCLUDED.group_key,
        part_index = EXCLUDED.part_index,
        part_count = EXCLUDED.part_count,
        original_file_name = EXCLUDED.original_file_name,
        original_mime_type = EXCLUDED.original_mime_type,
        original_file_size = EXCLUDED.original_file_size,
        indexed_at = NOW()
    `;

    return NextResponse.json({ ok: true, indexed: file.messageId });
  } catch (error) {
    console.error("Telegram webhook failed:", error);
    return NextResponse.json({ error: "Indexing failed" }, { status: 500 });
  }
}
