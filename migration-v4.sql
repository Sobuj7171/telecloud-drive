-- TeleCloud v4 Migration: Chunked Public Shares, Zero-Knowledge Vault Recovery,
-- Video Thumbnails, Recursive Subfolders & Keyset Pagination

CREATE TABLE IF NOT EXISTS file_chunks (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  tg_bot_file_id TEXT NOT NULL,
  tg_message_id INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_lookup
  ON file_chunks(file_id, chunk_index ASC);

CREATE TABLE IF NOT EXISTS public_shares (
  token TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  password_hash TEXT,
  password_salt TEXT,
  expires_at INTEGER,
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_public_shares_user
  ON public_shares(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS vault_keys (
  user_id TEXT PRIMARY KEY,
  pin_wrapped_mvk TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  recovery_wrapped_mvk TEXT NOT NULL,
  recovery_salt TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL DEFAULT 210000,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Run once on existing DB (skip any ALTER that already exists):
ALTER TABLE folders ADD COLUMN parent_id TEXT;
ALTER TABLE files ADD COLUMN thumb_b64 TEXT;
ALTER TABLE files ADD COLUMN enc_meta TEXT;
ALTER TABLE files ADD COLUMN enc_meta_iv TEXT;
ALTER TABLE files ADD COLUMN total_chunks INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_folders_parent
  ON folders(user_id, is_vault, parent_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_files_keyset
  ON files(user_id, is_encrypted, deleted_at, created_at DESC, id DESC);
