-- Transient guard rows exist only inside the same atomic batch as a snapshot.
-- A mismatched base revision aborts the complete batch, including all deletes.
CREATE TABLE IF NOT EXISTS event_write_guards (
  eventId TEXT PRIMARY KEY,
  expectedVersion INTEGER NOT NULL,
  actualVersion INTEGER NOT NULL,
  CONSTRAINT event_revision_match CHECK (expectedVersion = actualVersion)
);
