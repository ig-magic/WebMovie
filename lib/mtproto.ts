import "server-only";
import { Api, TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions";
import { LogLevel } from "telegram/extensions/Logger";
import type { CustomMessage } from "telegram/tl/custom/message";

type ChannelEntity = Api.TypeUser | Api.TypeChat;
export type MtprotoAuthMode = "bot" | "user";

type MtprotoGlobal = {
  clientPromise?: Promise<TelegramClient>;
  entityPromise?: Promise<ChannelEntity>;
};

const globalStore = globalThis as typeof globalThis & { __filesathiMtproto?: MtprotoGlobal };
const store = (globalStore.__filesathiMtproto ||= {});

export function mtprotoAuthMode(): MtprotoAuthMode {
  const configured = process.env.TELEGRAM_AUTH_MODE?.toLowerCase();
  if (configured === "user") return "user";
  if (configured === "bot") return "bot";
  // Bot-token auth is the default. A user session is only needed when explicitly requested.
  return process.env.TELEGRAM_SESSION ? "user" : "bot";
}

export function isMtprotoConfigured(): boolean {
  if (!process.env.TELEGRAM_API_ID || !process.env.TELEGRAM_API_HASH) return false;
  return mtprotoAuthMode() === "bot"
    ? Boolean(process.env.TELEGRAM_BOT_TOKEN)
    : Boolean(process.env.TELEGRAM_SESSION);
}

export function useMtprotoBackend(): boolean {
  const mode = process.env.MEDIA_BACKEND?.toLowerCase();
  if (mode === "mtproto") return true;
  if (mode === "bot") return false;
  return isMtprotoConfigured();
}

async function createClient(): Promise<TelegramClient> {
  const authMode = mtprotoAuthMode();
  if (!isMtprotoConfigured()) {
    throw new Error(
      authMode === "bot"
        ? "MTProto bot auth is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH, and TELEGRAM_BOT_TOKEN."
        : "MTProto user auth is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH, and TELEGRAM_SESSION."
    );
  }

  const apiId = Number.parseInt(process.env.TELEGRAM_API_ID!, 10);
  const apiHash = process.env.TELEGRAM_API_HASH!;
  // Bot mode starts with an empty in-memory session and authenticates with the bot token.
  // No user session string or persistent session file is required.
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

export async function getMtprotoClient(): Promise<TelegramClient> {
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
      const client = await getMtprotoClient();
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

export async function getMtprotoMessage(messageId: number): Promise<CustomMessage> {
  const client = await getMtprotoClient();
  const entity = await getChannelEntity();
  const messages = await client.getMessages(entity, { ids: [messageId] });
  const message = messages[0];
  if (!message || !(message instanceof Api.Message)) {
    throw new Error(`Telegram message ${messageId} was not found or is not accessible`);
  }
  return message as CustomMessage;
}

export async function downloadMtprotoThumbnail(messageId: number): Promise<Buffer | null> {
  const client = await getMtprotoClient();
  const message = await getMtprotoMessage(messageId);
  if (!message.media) return null;
  const result = await client.downloadMedia(message.media, { thumb: 0 });
  return Buffer.isBuffer(result) ? result : null;
}
