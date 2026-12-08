-- TeleCloud v3: Google Photos + Cinema (Netflix) + Personal Vault support

ALTER TABLE files ADD COLUMN space_type TEXT NOT NULL DEFAULT 'drive';
ALTER TABLE files ADD COLUMN thumb_b64 TEXT;
ALTER TABLE files ADD COLUMN duration_sec INTEGER DEFAULT 0;
ALTER TABLE files ADD COLUMN watched_sec INTEGER DEFAULT 0;
ALTER TABLE files ADD COLUMN tmdb_id TEXT;
ALTER TABLE files ADD COLUMN poster_url TEXT;
ALTER TABLE files ADD COLUMN backdrop_url TEXT;
ALTER TABLE files ADD COLUMN rating REAL;
ALTER TABLE files ADD COLUMN release_year TEXT;
ALTER TABLE files ADD COLUMN genre TEXT;
ALTER TABLE files ADD COLUMN overview TEXT;

ALTER TABLE folders ADD COLUMN space_type TEXT NOT NULL DEFAULT 'drive';

CREATE TABLE IF NOT EXISTS user_spaces (
  user_id TEXT NOT NULL,
  space_key TEXT NOT NULL,
  tg_channel_id TEXT NOT NULL DEFAULT '',
  e2ee_required INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, space_key)
);

CREATE TABLE IF NOT EXISTS vault_settings (
  user_id TEXT PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  auto_lock_sec INTEGER NOT NULL DEFAULT 60,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS secret_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  cipher_blob TEXT NOT NULL,
  iv TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
