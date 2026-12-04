-- TeleCloud v2.1 migration — run ONCE on an existing database:
--   npx wrangler d1 execute telecloud_db --remote --file=./migration-v2.sql
-- Safe to skip on a fresh database created from schema.sql.

ALTER TABLE users ADD COLUMN tg_api_id TEXT;
ALTER TABLE users ADD COLUMN tg_api_hash TEXT;
ALTER TABLE users ADD COLUMN tg_phone TEXT;
ALTER TABLE users ADD COLUMN tg_session TEXT;

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','resolved')),
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id, status);
