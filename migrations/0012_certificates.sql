-- Certificate of Participation / Attendance issuance ledger.
-- Standalone table (like voice_commands / the file store) — NOT part of the
-- event snapshot replace-all, so issued certificates survive state syncs.
--
-- Each row is one certificate: a unique human-readable `serial`, an HMAC digital
-- signature over its canonical fields (tamper-evident, keyed by AUTH_SECRET), and
-- pointers to the stored PDF (file_objects key + SHA-256) that back the public
-- verify page, history download, and re-send.

CREATE TABLE IF NOT EXISTS certificates (
  serial TEXT PRIMARY KEY,
  eventId TEXT,
  batchId TEXT,
  recipientName TEXT,
  recipientEmail TEXT,
  kind TEXT,                 -- participation | attendance
  status TEXT NOT NULL,      -- issued | generated | sent | failed | revoked
  issuedAt TEXT NOT NULL,
  sentAt TEXT,
  revokedAt TEXT,
  emailId TEXT,              -- Resend message id
  signature TEXT NOT NULL,   -- HMAC-SHA256 hex over canonical fields
  pdfKey TEXT,               -- file_objects key of the stored PDF
  pdfSha256 TEXT,            -- hex SHA-256 of the stored PDF bytes
  doc TEXT NOT NULL          -- full snapshot: template fields used, verifyUrl, etc.
);

CREATE INDEX IF NOT EXISTS idx_certificates_batch ON certificates (batchId, issuedAt);
CREATE INDEX IF NOT EXISTS idx_certificates_email ON certificates (recipientEmail);
CREATE INDEX IF NOT EXISTS idx_certificates_event ON certificates (eventId, issuedAt);
