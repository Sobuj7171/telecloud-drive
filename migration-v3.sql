-- TeleCloud v2.3 migration: account-synced E2E key, Trash, Favorites.
-- Existing databases only: run ONCE via deploy-cloudflare.ps1 (auto) or manually.
ALTER TABLE users ADD COLUMN e2ee_key TEXT;
ALTER TABLE users ADD COLUMN e2ee_salt TEXT;
ALTER TABLE users ADD COLUMN e2ee_verifier TEXT;
ALTER TABLE users ADD COLUMN e2ee_updated_at INTEGER;
ALTER TABLE files ADD COLUMN is_favorite INTEGER DEFAULT 0;
ALTER TABLE files ADD COLUMN deleted_at INTEGER;
