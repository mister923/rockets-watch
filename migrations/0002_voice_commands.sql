-- Field push-to-talk voice command audit trail (mirrors server/voiceStore.mjs).
-- Kept out of the entity snapshot replace-all so it survives state syncs.

CREATE TABLE IF NOT EXISTS voice_commands (
  id TEXT PRIMARY KEY,
  client_command_id TEXT UNIQUE,
  operator_id TEXT,
  decision TEXT,
  committed INTEGER DEFAULT 0,
  received_at TEXT NOT NULL,
  audio_key TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_decision ON voice_commands (decision, committed);
CREATE INDEX IF NOT EXISTS idx_voice_received ON voice_commands (received_at);
