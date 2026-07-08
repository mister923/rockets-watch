-- Phase 8 — launch operations pipeline config (mirrors server/db.mjs).
-- Per-team ops state (opsStepKey/opsStamps/opsHolds) and Flight.recoveryDeadline
-- ride inside the existing assignments/flights `doc`, so no schema change there.

CREATE TABLE IF NOT EXISTS opsPipelines (
  id TEXT PRIMARY KEY,
  eventId TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_opspipelines_event ON opsPipelines (eventId);
