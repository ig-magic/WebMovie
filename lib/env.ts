// Single source of truth for configuration decisions. Keeping every branch
// here — instead of scattered across files.ts / db.ts / data-mode.ts like the
// previous version — is what keeps the rest of the codebase simple.
import "server-only";

export type DataBackend = "mongodb" | "telegram";

/**
 * Exactly two indexing backends exist:
 *  - "mongodb": file metadata is indexed into MongoDB ahead of time (by the
 *    webhook for new posts, and scripts/import_to_mongo.py for history).
 *    Listing/search/getById are fast indexed queries.
 *  - "telegram": no database. Listing/search scan the channel live through
 *    the bot, bounded by a time budget. Simpler to set up, slower at scale.
 * There is no third "postgres" or "demo" mode — that branching was the
 * source of the previous mixed-up logic.
 */
export function dataBackend(): DataBackend {
  const configured = process.env.DATA_BACKEND?.toLowerCase();
  if (configured === "mongodb") return "mongodb";
  if (configured === "telegram") return "telegram";
  // Infer from what's configured: MongoDB wins if a URI is present.
  return process.env.MONGODB_URI ? "mongodb" : "telegram";
}

export function isMongoBackend(): boolean {
  return dataBackend() === "mongodb";
}

export function isTelegramBackend(): boolean {
  return dataBackend() === "telegram";
}

export type TelegramAuthMode = "bot" | "user";

export function telegramAuthMode(): TelegramAuthMode {
  const configured = process.env.TELEGRAM_AUTH_MODE?.toLowerCase();
  if (configured === "user") return "user";
  if (configured === "bot") return "bot";
  // Bot-token auth (like FileToLink) is the default; no user session needed.
  return process.env.TELEGRAM_SESSION ? "user" : "bot";
}

export function isTelegramConfigured(): boolean {
  if (!process.env.TELEGRAM_API_ID || !process.env.TELEGRAM_API_HASH) return false;
  if (!process.env.TELEGRAM_CHANNEL_ID) return false;
  return telegramAuthMode() === "bot"
    ? Boolean(process.env.TELEGRAM_BOT_TOKEN)
    : Boolean(process.env.TELEGRAM_SESSION);
}

export function isMongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI);
}

/** True only when nothing is configured at all — shows setup guidance instead of errors. */
export function isUnconfigured(): boolean {
  if (isMongoBackend()) return !isMongoConfigured() || !isTelegramConfigured();
  return !isTelegramConfigured();
}

// The homepage lists/queries the whole library when turned on. It defaults
// to off: a pure search landing page that always loads instantly, with no
// scan or database query on every visit.
export function showHomepageLibrary(): boolean {
  const configured = process.env.HOMEPAGE_SHOW_LIBRARY?.toLowerCase();
  return configured === "true" || configured === "1";
}

export function siteName(): string {
  return process.env.NEXT_PUBLIC_SITE_NAME || "FileSathi";
}
