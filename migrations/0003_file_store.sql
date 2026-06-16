-- D1-backed object store for production uploads.
-- Files are chunked so /api/files can stay durable without an R2 entitlement.

CREATE TABLE IF NOT EXISTS file_objects (
  key TEXT PRIMARY KEY,
  original_name TEXT,
  kind TEXT,
  content_type TEXT,
  byte_size INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_chunks (
  key TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  data_base64 TEXT NOT NULL,
  PRIMARY KEY (key, chunk_index),
  FOREIGN KEY (key) REFERENCES file_objects(key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_objects_kind ON file_objects (kind, created_at);
