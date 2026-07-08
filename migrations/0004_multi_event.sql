-- Multi-event support (mirrors server/db.mjs).
-- Adds an `events` registry table (each row also holds that event's operational
-- singletons: meta / range / lowerThirds / version in its `doc`), an `eventId`
-- column on every scoped entity table, and backfills existing rows to 'irec-2026'.

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT, status TEXT,
  doc TEXT NOT NULL
);

ALTER TABLE teams ADD COLUMN eventId TEXT;
ALTER TABLE rockets ADD COLUMN eventId TEXT;
ALTER TABLE pads ADD COLUMN eventId TEXT;
ALTER TABLE assignments ADD COLUMN eventId TEXT;
ALTER TABLE flights ADD COLUMN eventId TEXT;
ALTER TABLE media ADD COLUMN eventId TEXT;
ALTER TABLE submissions ADD COLUMN eventId TEXT;
ALTER TABLE audit ADD COLUMN eventId TEXT;

-- Backfill existing single-event rows (column + doc) to IREC 2026.
UPDATE teams       SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE rockets     SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE pads        SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE assignments SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE flights     SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE media       SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE submissions SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;
UPDATE audit       SET eventId='irec-2026', doc=json_set(doc,'$.eventId','irec-2026') WHERE eventId IS NULL;

-- Seed the IREC 2026 registry row from the existing kv singletons.
INSERT OR IGNORE INTO events (id, slug, status, doc)
SELECT
  'irec-2026',
  'irec-2026',
  'live',
  json_object(
    'id', 'irec-2026',
    'slug', 'irec-2026',
    'status', 'live',
    'name', COALESCE(json_extract((SELECT value FROM kv WHERE key='meta'), '$.name'), 'IREC 2026'),
    'edition', json_extract((SELECT value FROM kv WHERE key='meta'), '$.edition'),
    'location', json_extract((SELECT value FROM kv WHERE key='meta'), '$.location'),
    'eventRecordFt', json_extract((SELECT value FROM kv WHERE key='meta'), '$.eventRecordFt'),
    'eventRecordHolder', json_extract((SELECT value FROM kv WHERE key='meta'), '$.eventRecordHolder'),
    'range', json((SELECT value FROM kv WHERE key='range')),
    'lowerThirds', json((SELECT value FROM kv WHERE key='lowerThirds')),
    'version', COALESCE(json((SELECT value FROM kv WHERE key='version')), 1)
  );

-- Default active event for headless/overlay consumers.
INSERT OR REPLACE INTO kv (key, value) VALUES ('activeEventId', '"irec-2026"');

CREATE INDEX IF NOT EXISTS idx_teams_event ON teams (eventId);
CREATE INDEX IF NOT EXISTS idx_rockets_event ON rockets (eventId);
CREATE INDEX IF NOT EXISTS idx_pads_event ON pads (eventId);
CREATE INDEX IF NOT EXISTS idx_assignments_event ON assignments (eventId);
CREATE INDEX IF NOT EXISTS idx_flights_event ON flights (eventId);
CREATE INDEX IF NOT EXISTS idx_media_event ON media (eventId);
CREATE INDEX IF NOT EXISTS idx_submissions_event ON submissions (eventId);
CREATE INDEX IF NOT EXISTS idx_audit_event ON audit (eventId);
