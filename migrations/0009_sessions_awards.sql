-- Phase 7 — poster/podium sessions + awards (mirrors server/db.mjs).

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  eventId TEXT, kind TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessionSlots (
  id TEXT PRIMARY KEY,
  eventId TEXT, sessionId TEXT, teamId TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS awards (
  id TEXT PRIMARY KEY,
  eventId TEXT, kind TEXT, categoryId TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_event ON sessions (eventId);
CREATE INDEX IF NOT EXISTS idx_sessionslots_session ON sessionSlots (sessionId);
CREATE INDEX IF NOT EXISTS idx_awards_event ON awards (eventId);
