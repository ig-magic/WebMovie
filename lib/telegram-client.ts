import "server-only";
import { Api, TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions";
import { LogLevel } from "telegram/extensions/Logger";
import type { CustomMessage } from "telegram/tl/custom/message";
import { isTelegramConfigured, telegramAuthMode } from "./env";

// A single MTProto connection is reused for the lifetime of the server
// process (stored on globalThis so Next.js route module reloads in dev don't
// spawn duplicate connections).
type ChannelEntity = Api.TypeUser | Api.TypeChat;

type TelegramGlobal = {
  clientPromise?: Promise<TelegramClient>;
  entityPromise?: Promise<ChannelEntity>;
};

const store = (globalThis as typeof globalThis & { __filesathiTelegram?: TelegramGlobal }).__filesathiTelegram ||=
  {};

async function createClient(): Promise<TelegramClient> {
  const authMode = telegramAuthMode();
  if (!isTelegramConfigured()) {
    throw new Error(
      authMode === "bot"
        ? "Telegram is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_BOT_TOKEN, and TELEGRAM_CHANNEL_ID."
        : "Telegram is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_SESSION, and TELEGRAM_CHANNEL_ID."
    );
  }

  const apiId = Number.parseInt(process.env.TELEGRAM_API_ID!, 10);
  const apiHash = process.env.TELEGRAM_API_HASH!;
  // Bot mode starts with an empty in-memory session and authenticates with
  // the bot token — no persistent session file or OTP login is needed.
  const session = new StringSession(authMode === "user" ? process.env.TELEGRAM_SESSION! : "");
  const client = new TelegramClient(session, apiId, apiHash, {
    connectionRetries: 10,
    retryDelay: 2000,
    autoReconnect: true,
    useWSS: false
  });
  client.setLogLevel(LogLevel.ERROR);

  if (authMode === "bot") {
    await client.start({ botAuthToken: process.env.TELEGRAM_BOT_TOKEN! });
  } else {
    await client.connect();
    if (!(await client.isUserAuthorized())) {
      throw new Error("TELEGRAM_SESSION is not authorized. Run scripts/create-session.mjs again.");
    }
  }
  return client;
}

export async function getTelegramClient(): Promise<TelegramClient> {
  if (!store.clientPromise) {
    store.clientPromise = createClient().catch((error) => {
      store.clientPromise = undefined;
      store.entityPromise = undefined;
      throw error;
    });
  }
  return store.clientPromise;
}

function channelEntityLike(): string | number {
  const value = process.env.TELEGRAM_CHANNEL_ID || "";
  return /^-?\d+$/.test(value) ? Number(value) : value;
}

export async function getChannelEntity(): Promise<ChannelEntity> {
  if (!store.entityPromise) {
    store.entityPromise = (async () => {
      const client = await getTelegramClient();
      const channel = channelEntityLike();
      try {
        return await client.getEntity(channel);
      } catch {
        // A fresh session may not have the private channel's access hash yet.
        // Loading dialogs populates GramJS's entity cache.
        await client.getDialogs({});
        return client.getEntity(channel);
      }
    })().catch((error) => {
      store.entityPromise = undefined;
      throw error;
    });
  }
  return store.entityPromise;
}

export async function getTelegramMessage(messageId: number): Promise<CustomMessage> {
  const client = await getTelegramClient();
  const entity = await getChannelEntity();
  const messages = await client.getMessages(entity, { ids: [messageId] });
  const message = messages[0];
  if (!message || !(message instanceof Api.Message)) {
    throw new Error(`Telegram message ${messageId} was not found or is not accessible`);
  }
  return message as CustomMessage;
}

function hasThumbnail(media: unknown): boolean {
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    return Boolean(media.document.thumbs?.length);
  }
  if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) {
    return Boolean(media.photo.sizes?.length);
  }
  return false;
}

export async function downloadTelegramThumbnail(messageId: number): Promise<Buffer | null> {
  const client = await getTelegramClient();
  const message = await getTelegramMessage(messageId);
  if (!message.media) return null;
  // Without an existing thumbnail, GramJS falls back to downloading the full
  // media as a "thumbnail", which can be gigabytes for a video/document.
  if (!hasThumbnail(message.media)) return null;
  const result = await Promise.race([
    client.downloadMedia(message.media, { thumb: 0 }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000))
  ]);
  return Buffer.isBuffer(result) ? result : null;
}
