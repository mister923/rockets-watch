-- Phase 3 — fees & payments (mirrors server/db.mjs). Categories are a Team field
-- (no table). Event-scoped.

CREATE TABLE IF NOT EXISTS fees (
  id TEXT PRIMARY KEY,
  eventId TEXT, key TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  eventId TEXT, teamId TEXT, feeKey TEXT, status TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fees_event ON fees (eventId);
CREATE INDEX IF NOT EXISTS idx_payments_event ON payments (eventId);
CREATE INDEX IF NOT EXISTS idx_payments_team ON payments (teamId);
