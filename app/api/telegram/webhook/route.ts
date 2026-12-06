import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { isMongoBackend } from "@/lib/env";
import { clearTelegramScanCache } from "@/lib/telegram-scan";
import { upsertFile } from "@/lib/mongo-files";
import { extractTelegramFile, isExpectedChannel, type TelegramUpdate } from "@/lib/telegram-webhook-payload";
import { expectedChannelLinkId, isAdmin, parsePrivateChannelLink, sendTelegramMessage } from "@/lib/telegram-admin";
import { bulkIndexStatus, startBulkIndex } from "@/lib/telegram-bulk-index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validSecret(received: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Admin-only chat commands, sent as a direct message to the bot:
//   /index https://t.me/c/<channel>/<last-message-id>  — backfill history
//   /status                                            — check job progress
// These only make sense with DATA_BACKEND=mongodb, since they populate the
// MongoDB index; the no-database Telegram-only mode always scans live.
async function handlePrivateMessage(message: NonNullable<TelegramUpdate["message"]>) {
  const chatId = Number(message.chat?.id);
  const userId = message.from?.id;
  const text = (message.text || "").trim();
  if (!Number.isFinite(chatId) || !text.startsWith("/")) return;

  if (!isAdmin(userId)) {
    await sendTelegramMessage(chatId, "This bot only accepts commands from its configured admin.");
    return;
  }

  if (text === "/status") {
    const status = bulkIndexStatus();
    if (!status.running && !status.lastMessageId) {
      await sendTelegramMessage(chatId, "No index job has run yet. Send /index <private channel link> to start one.");
      return;
    }
    await sendTelegramMessage(
      chatId,
      status.running
        ? `Indexing in progress: ${status.scannedBatches}/${status.totalBatches} batches, ${status.indexedFiles} files indexed so far.`
        : `Last job finished: ${status.indexedFiles} files indexed up to message ${status.lastMessageId}.` +
            (status.error ? ` It stopped early: ${status.error}` : "")
    );
    return;
  }

  if (text.startsWith("/index")) {
    if (!isMongoBackend()) {
      await sendTelegramMessage(chatId, "/index needs DATA_BACKEND=mongodb (and MONGODB_URI) configured first.");
      return;
    }

    const link = parsePrivateChannelLink(text);
    if (!link) {
      await sendTelegramMessage(
        chatId,
        "Send the command with your channel's last post link, e.g.:\n/index https://t.me/c/1234567890/4521"
      );
      return;
    }

    if (link.channelLinkId !== expectedChannelLinkId()) {
      await sendTelegramMessage(chatId, "That link isn't from the channel configured in TELEGRAM_CHANNEL_ID.");
      return;
    }

    const result = startBulkIndex(link.messageId, chatId);
    await sendTelegramMessage(
      chatId,
      result.started
        ? `Indexing started: scanning messages 1 to ${link.messageId}. I'll post progress here and let you know when it's done.`
        : result.reason || "Could not start indexing."
    );
    return;
  }

  await sendTelegramMessage(chatId, "Commands: /index <private channel link>, /status");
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

    if (update.message) {
      // Fire and forget: reply happens via sendMessage, not the webhook
      // response, so a long-running bulk index never blocks this request.
      void handlePrivateMessage(update.message);
      return NextResponse.json({ ok: true });
    }

    const message = update.channel_post || update.edited_channel_post;
    if (!message) return NextResponse.json({ ok: true, ignored: "No channel post" });
    if (!isExpectedChannel(message)) return NextResponse.json({ ok: true, ignored: "Other channel" });

    const file = extractTelegramFile(message);
    if (!file) return NextResponse.json({ ok: true, ignored: "No supported file" });

    if (isMongoBackend()) {
      await upsertFile(file);
      return NextResponse.json({ ok: true, indexed: file.messageId, backend: "mongodb" });
    }

    // Telegram-only mode has no persistent index to update — just invalidate
    // the in-memory scan cache so the next request picks up the new post.
    clearTelegramScanCache();
    return NextResponse.json({ ok: true, indexed: "telegram-scan-cache-cleared" });
  } catch (error) {
    console.error("Telegram webhook failed:", error);
    return NextResponse.json({ error: "Indexing failed" }, { status: 500 });
  }
}
