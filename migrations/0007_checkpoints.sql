-- Phase 4 — parameterized checkpoints + submissions (mirrors server/db.mjs).
-- Admin documents (School Letter, Insurance, ITAR) are 'document'-type checkpoints.

CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY,
  eventId TEXT, key TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checkpointSubmissions (
  id TEXT PRIMARY KEY,
  eventId TEXT, checkpointId TEXT, teamId TEXT, status TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_event ON checkpoints (eventId);
CREATE INDEX IF NOT EXISTS idx_cpsubs_event ON checkpointSubmissions (eventId);
CREATE INDEX IF NOT EXISTS idx_cpsubs_team ON checkpointSubmissions (teamId);
CREATE INDEX IF NOT EXISTS idx_cpsubs_checkpoint ON checkpointSubmissions (checkpointId);
