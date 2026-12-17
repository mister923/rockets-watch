-- Preserve recoverable copies before consolidating the two old bootstrap grants.
CREATE TABLE IF NOT EXISTS account_membership_archive (
  id TEXT PRIMARY KEY,
  doc TEXT NOT NULL,
  reason TEXT NOT NULL,
  archivedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO account_membership_archive(id,doc,reason)
SELECT m.id,m.doc,'0015 duplicate reviewer RSO grant'
FROM memberships m
WHERE m.userId IN (SELECT id FROM users WHERE lower(email)='jimjarvis51@austin.rr.com')
  AND m.role='rso' AND m.eventId='irec-2026' AND m.teamId IS NULL
  AND m.id<>(SELECT MIN(k.id) FROM memberships k WHERE k.userId=m.userId AND k.role=m.role AND k.eventId=m.eventId AND k.teamId IS NULL);
DELETE FROM memberships WHERE id IN (
  SELECT id FROM account_membership_archive WHERE reason='0015 duplicate reviewer RSO grant'
);
