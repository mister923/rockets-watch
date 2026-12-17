-- Email + password sign-in.
-- Hashes live here, never in users.doc, so no account API can return them.
-- The hashing parameters are stored per row so they can be raised later; a
-- row with no passwordHash only carries the session version.
CREATE TABLE IF NOT EXISTS account_credentials (
  userId TEXT PRIMARY KEY,
  passwordHash TEXT,
  salt TEXT,
  algorithm TEXT,
  iterations INTEGER,
  passwordSetAt TEXT,
  -- Every session token carries the version it was issued under. Raising this
  -- number ends every older session. Tokens issued before this migration count
  -- as version 0 and keep working until they expire or a password is set.
  sessionVersion INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);

-- Attempt counters for passwords, emailed codes and public forms. `bucket` is a
-- keyed hash, so neither addresses nor IPs are stored in readable form.
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  resetAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_reset ON auth_rate_limits (resetAt);
