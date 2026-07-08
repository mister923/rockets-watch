-- Accounts & roles (mirrors server/db.mjs). Global tables — NOT event-scoped;
-- a user holds per-event memberships. authProvider/externalId are the Clerk seam.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT, kind TEXT, active INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  userId TEXT, eventId TEXT, teamId TEXT, role TEXT,
  doc TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships (userId);
CREATE INDEX IF NOT EXISTS idx_memberships_event ON memberships (eventId);
