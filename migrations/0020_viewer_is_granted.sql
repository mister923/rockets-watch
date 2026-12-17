-- Every account used to become a Viewer by signing in, and viewers can read team
-- contacts. Viewer is now granted like any other role. Remove the automatic one
-- wherever the person also holds another role: staff do not need it, and it let
-- team members read every other team's contacts. Accounts that hold nothing else
-- keep it, for an administrator to review.
INSERT OR IGNORE INTO account_membership_archive(id,doc,reason)
SELECT m.id, m.doc, '0020 automatic viewer role' FROM memberships m
WHERE m.role='viewer' AND m.id='viewer-'||m.userId||'-irec-2026'
  AND EXISTS (SELECT 1 FROM memberships o WHERE o.userId=m.userId AND o.id<>m.id AND o.role<>'viewer' AND COALESCE(json_extract(o.doc,'$.status'),'active')='active');
DELETE FROM memberships WHERE id IN (SELECT id FROM account_membership_archive WHERE reason='0020 automatic viewer role');
