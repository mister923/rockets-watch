-- Event database schema for Cloudflare D1.
-- Mirrors the local SQLite store (server/db.mjs): one table per entity with the
-- id + a few promoted query columns + a JSON `doc` holding the full record,
-- plus a kv table for singletons (meta / range / version).

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  teamNumber TEXT, teamName TEXT, universityName TEXT, division TEXT, country TEXT,
  approvedForBroadcast INTEGER, active INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rockets (
  id TEXT PRIMARY KEY,
  teamId TEXT, rocketName TEXT, expectedAltitudeFt INTEGER, approvedForBroadcast INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pads (
  id TEXT PRIMARY KEY,
  label TEXT, status TEXT, currentTeamId TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  teamId TEXT, padId TEXT, status TEXT, queuePosition INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flights (
  id TEXT PRIMARY KEY,
  teamId TEXT, status TEXT, officialAltitudeFt INTEGER, actualAltitudeFt INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  ownerType TEXT, ownerId TEXT, type TEXT, approvedForBroadcast INTEGER,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  status TEXT, targetTeamId TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  at TEXT, actor TEXT, action TEXT,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rockets_team ON rockets (teamId);
CREATE INDEX IF NOT EXISTS idx_assignments_team ON assignments (teamId);
CREATE INDEX IF NOT EXISTS idx_flights_team ON flights (teamId);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions (status);
