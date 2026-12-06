import "server-only";
import { Api } from "telegram";
import { getChannelEntity, getTelegramClient } from "./telegram-client";
import { messageToIndexedFile } from "./telegram-message-map";
import { upsertFile } from "./mongo-files";
import { withTimeout } from "./async";
import { sendTelegramMessage } from "./telegram-admin";

// Triggered by the admin-only "/index <private channel link>" chat command.
// Walks every message ID from 1 up to the given last message ID in bounded,
// timed batches (bots can't use the regular "get history" method — see
// telegram-scan.ts) and upserts every file found into MongoDB. Runs in the
// background: Render's web service is a long-lived Node process, so the job
// keeps going after the webhook request that started it has returned.

type BulkIndexState = {
  running: boolean;
  startedAt?: number;
  lastMessageId?: number;
  totalBatches?: number;
  scannedBatches?: number;
  indexedFiles?: number;
  chatId?: number;
  error?: string;
  finishedAt?: number;
};

const state: BulkIndexState = ((globalThis as typeof globalThis & { __filesathiBulkIndex?: BulkIndexState })
  .__filesathiBulkIndex ||= { running: false });

const BATCH_SIZE = 200;
const CONCURRENCY = 4;
const BATCH_TIMEOUT_MS = 10000;
const PROGRESS_EVERY_BATCHES = 20;

export function bulkIndexStatus(): BulkIndexState {
  return { ...state };
}

function channelId(): string {
  return String(process.env.TELEGRAM_CHANNEL_ID || "");
}

export function startBulkIndex(lastMessageId: number, chatId: number): { started: boolean; reason?: string } {
  if (state.running) return { started: false, reason: "An index job is already running. Send /status to check progress." };
  if (!Number.isSafeInteger(lastMessageId) || lastMessageId < 1) {
    return { started: false, reason: "That doesn't look like a valid message ID." };
  }

  state.running = true;
  state.startedAt = Date.now();
  state.lastMessageId = lastMessageId;
  state.scannedBatches = 0;
  state.indexedFiles = 0;
  state.chatId = chatId;
  state.error = undefined;
  state.finishedAt = undefined;

  runBulkIndexJob(lastMessageId, chatId)
    .catch((error) => {
      state.error = error instanceof Error ? error.message : String(error);
      console.error("Bulk index job failed:", error);
      void sendTelegramMessage(chatId, `Indexing stopped early due to an error: ${state.error}`);
    })
    .finally(() => {
      state.running = false;
      state.finishedAt = Date.now();
    });

  return { started: true };
}

async function runBulkIndexJob(lastMessageId: number, chatId: number): Promise<void> {
  const client = await getTelegramClient();
  const entity = await getChannelEntity();
  const channel = channelId();

  const ranges: { start: number; end: number }[] = [];
  for (let end = lastMessageId; end >= 1; end -= BATCH_SIZE) {
    ranges.push({ start: Math.max(1, end - BATCH_SIZE + 1), end });
  }
  state.totalBatches = ranges.length;

  let scanned = 0;
  let indexed = 0;

  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    const wave = ranges.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      wave.map(async ({ start, end }) => {
        const ids = Array.from({ length: end - start + 1 }, (_, offset) => end - offset);
        return withTimeout(client.getMessages(entity, { ids }), BATCH_TIMEOUT_MS, `batch ${start}-${end}`);
      })
    );

    for (const result of results) {
      scanned += 1;
      if (result.status === "fulfilled") {
        for (const raw of result.value) {
          if (!(raw instanceof Api.Message)) continue;
          const file = messageToIndexedFile(raw, channel);
          if (!file) continue;
          try {
            await upsertFile(file);
            indexed += 1;
          } catch (error) {
            console.error(`Could not index message ${raw.id}:`, error);
          }
        }
      } else {
        console.warn("A bulk index batch failed:", result.reason);
      }
    }

    state.scannedBatches = scanned;
    state.indexedFiles = indexed;

    if (scanned % PROGRESS_EVERY_BATCHES === 0 && scanned < ranges.length) {
      await sendTelegramMessage(
        chatId,
        `Indexing… ${scanned}/${ranges.length} batches scanned, ${indexed} files indexed so far.`
      );
    }
  }

  await sendTelegramMessage(
    chatId,
    `Done. Indexed ${indexed} files from message 1 to ${lastMessageId} (${ranges.length} batches scanned).`
  );
}
