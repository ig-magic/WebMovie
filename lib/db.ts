import "server-only";
import postgres from "postgres";
import {
  hasMongoConfig,
  hasTelegramBackendConfig,
  useMongoIndex,
  useTelegramIndex
} from "./data-mode";

let client: ReturnType<typeof postgres> | null = null;

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function isDemoMode(): boolean {
  if (process.env.DEMO_MODE === "true") return true;
  if (useTelegramIndex()) return !hasTelegramBackendConfig();
  if (useMongoIndex()) return !hasMongoConfig();
  return !hasDatabase();
}

export function getDb() {
  if (!process.env.DATABASE_URL) return null;
  if (!client) {
    client = postgres(process.env.DATABASE_URL, {
      max: 1,
      idle_timeout: 20,
      connect_timeout: 15,
      prepare: false,
      ssl: process.env.DATABASE_URL.includes("localhost") ? false : "require"
    });
  }
  return client;
}

export type FileRow = {
  id: string | number;
  channel_id: string;
  message_id: string | number;
  file_id: string;
  file_unique_id: string | null;
  file_name: string;
  title: string;
  caption: string | null;
  mime_type: string | null;
  file_size: string | number | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  thumb_file_id: string | null;
  kind: string;
  group_key: string | null;
  part_index: number | null;
  part_count: number | null;
  original_file_name: string | null;
  original_mime_type: string | null;
  original_file_size: string | number | null;
  created_at: Date | string;
  indexed_at?: Date | string;
};