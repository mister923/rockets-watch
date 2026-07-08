-- Team accounts: a global `invites` table (mirrors server/db.mjs). NOT event-scoped
-- and NOT in the state-PUT preserve/replace path — it lives alongside users/memberships.
-- The team↔member link is a Membership row (teamId + role); a pending join is a
-- Membership with doc.status='pending'. Membership.status, Team.joinCode,
-- AuditEntry.teamId, PortalSubmission.changeRequests and TeamScore.overrides are all
-- doc-only JSON fields and need no DDL.

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  eventId TEXT, teamId TEXT, email TEXT, role TEXT, status TEXT, token TEXT,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invites_team  ON invites (teamId);
CREATE INDEX IF NOT EXISTS idx_invites_email ON invites (email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invites_token ON invites (token);
