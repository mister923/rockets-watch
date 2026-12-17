CREATE TABLE IF NOT EXISTS auth_challenges (
  email TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  requestedAt INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0
);

-- Jim requested operational review access without platform-administration risk.
-- Keep his account and audit history; scope existing bootstrap grants to IREC.
UPDATE memberships
SET role='rso', eventId='irec-2026',
    doc=json_set(doc, '$.role', 'rso', '$.eventId', 'irec-2026', '$.status', 'active')
WHERE userId IN (SELECT id FROM users WHERE lower(email)='jimjarvis51@austin.rr.com')
  AND role IN ('superAdmin','rso') AND eventId IS NULL;
