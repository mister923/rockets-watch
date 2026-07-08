-- Phase 5 — scoring & judging (mirrors server/db.mjs). scoreSheets /
-- judgeAssignments / ledgerEntries are preserve-merged (multi-judge concurrency).

CREATE TABLE IF NOT EXISTS rubrics (
  id TEXT PRIMARY KEY,
  eventId TEXT, schemeId TEXT, component TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scoreSheets (
  id TEXT PRIMARY KEY,
  eventId TEXT, teamId TEXT, judgeId TEXT, component TEXT, status TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS judgeAssignments (
  id TEXT PRIMARY KEY,
  eventId TEXT, judgeId TEXT, teamId TEXT, component TEXT, status TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ledgerEntries (
  id TEXT PRIMARY KEY,
  eventId TEXT, teamId TEXT, kind TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teamScores (
  id TEXT PRIMARY KEY,
  eventId TEXT, teamId TEXT, category TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rubrics_event ON rubrics (eventId);
CREATE INDEX IF NOT EXISTS idx_scoresheets_event ON scoreSheets (eventId);
CREATE INDEX IF NOT EXISTS idx_scoresheets_team ON scoreSheets (teamId);
CREATE INDEX IF NOT EXISTS idx_judgeassign_judge ON judgeAssignments (judgeId);
CREATE INDEX IF NOT EXISTS idx_ledger_team ON ledgerEntries (teamId);
CREATE INDEX IF NOT EXISTS idx_teamscores_team ON teamScores (teamId);
