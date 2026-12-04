CREATE TABLE IF NOT EXISTS telegram_files (
  id BIGSERIAL PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id BIGINT NOT NULL,
  file_id TEXT NOT NULL,
  file_unique_id TEXT,
  file_name TEXT NOT NULL,
  title TEXT NOT NULL,
  caption TEXT,
  mime_type TEXT,
  file_size BIGINT,
  duration INTEGER,
  width INTEGER,
  height INTEGER,
  thumb_file_id TEXT,
  kind TEXT NOT NULL DEFAULT 'document',
  group_key TEXT,
  part_index INTEGER,
  part_count INTEGER,
  original_file_name TEXT,
  original_mime_type TEXT,
  original_file_size BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, message_id)
);

CREATE INDEX IF NOT EXISTS telegram_files_created_at_idx
  ON telegram_files (created_at DESC);

CREATE INDEX IF NOT EXISTS telegram_files_kind_idx
  ON telegram_files (kind);

CREATE INDEX IF NOT EXISTS telegram_files_group_idx
  ON telegram_files (group_key, part_index);

CREATE INDEX IF NOT EXISTS telegram_files_visible_idx
  ON telegram_files (created_at DESC)
  WHERE group_key IS NULL OR part_index = 0;

CREATE INDEX IF NOT EXISTS telegram_files_title_idx
  ON telegram_files USING gin (to_tsvector('simple', title));

-- Optional but useful for fast partial-name search on larger libraries:
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS telegram_files_title_trgm_idx
  ON telegram_files USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS telegram_files_filename_trgm_idx
  ON telegram_files USING gin (file_name gin_trgm_ops);