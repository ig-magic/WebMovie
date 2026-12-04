-- Run this once on databases created with the original schema.sql.
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS group_key TEXT;
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS part_index INTEGER;
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS part_count INTEGER;
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS original_file_name TEXT;
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS original_mime_type TEXT;
ALTER TABLE telegram_files ADD COLUMN IF NOT EXISTS original_file_size BIGINT;

CREATE INDEX IF NOT EXISTS telegram_files_group_idx
  ON telegram_files (group_key, part_index);

CREATE INDEX IF NOT EXISTS telegram_files_visible_idx
  ON telegram_files (created_at DESC)
  WHERE group_key IS NULL OR part_index = 0;