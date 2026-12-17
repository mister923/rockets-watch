-- Field-level sync. Additive: the previous Worker runs unchanged on this schema.

-- What changed at each event version, so clients fetch changes instead of the
-- whole event. `prev` is the version this one replaced: a broken chain tells a
-- client to download the full state. Large changes span several parts.
CREATE TABLE IF NOT EXISTS event_changes (
  eventId TEXT NOT NULL,
  version INTEGER NOT NULL,
  part INTEGER NOT NULL DEFAULT 0,
  parts INTEGER NOT NULL DEFAULT 1,
  prev INTEGER NOT NULL,
  ops TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (eventId, version, part)
);

-- Batches already applied. A device that never saw the reply sends the batch
-- again, possibly days later; it must not overwrite what happened since.
CREATE TABLE IF NOT EXISTS event_batches (
  id TEXT PRIMARY KEY,
  eventId TEXT NOT NULL,
  version INTEGER NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_event_batches_at ON event_batches (at);
