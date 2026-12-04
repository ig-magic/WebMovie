export type DataBackend = "telegram" | "postgres" | "mongodb";

export function dataBackend(): DataBackend {
  const configured = process.env.DATA_BACKEND?.toLowerCase();
  if (configured === "telegram") return "telegram";
  if (configured === "postgres") return "postgres";
  if (configured === "mongodb") return "mongodb";
  if (process.env.MONGODB_URI) return "mongodb";
  return process.env.DATABASE_URL ? "postgres" : "telegram";
}

export function useTelegramIndex(): boolean {
  return dataBackend() === "telegram";
}

export function useMongoIndex(): boolean {
  return dataBackend() === "mongodb";
}

export function hasMongoConfig(): boolean {
  return Boolean(process.env.MONGODB_URI);
}

export function hasTelegramBackendConfig(): boolean {
  const hasApi = Boolean(process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH);
  if (!hasApi) return false;
  const authMode = process.env.TELEGRAM_AUTH_MODE?.toLowerCase();
  if (authMode === "user") return Boolean(process.env.TELEGRAM_SESSION);
  if (authMode === "bot") return Boolean(process.env.TELEGRAM_BOT_TOKEN);
  return Boolean(process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_SESSION);
}
