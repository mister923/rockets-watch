-- Keys for buttons that cannot sign in (Stream Deck, Bitfocus Companion).
-- A key acts as the account that made it: the account and its role are checked
-- on every use. Only a digest is stored, so a key can be shown once.
CREATE TABLE IF NOT EXISTS device_keys (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  label TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  lastUsedAt TEXT,
  revokedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_keys_user ON device_keys (userId);
