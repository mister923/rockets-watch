/**
 * One-time backfill: give every approved team a captain account + a shareable
 * join code, so existing roster teams can sign in after the move to real accounts
 * (the two-word team code is retired). Mirrors RegistrationService.ensureCaptain
 * over the REST API so it can run headless against prod.
 *
 * Sends NO email (passwordless — the captain signs in with their contact email).
 * Idempotent: deterministic ids upsert; teams that already have a joinCode/captain
 * are skipped. Reversible: delete the usr-cap-* / mem-cap-* rows.
 *
 *   node scripts/backfill-captains.mjs [targetUrl] [eventId]
 *   node scripts/backfill-captains.mjs https://app.rockets.watch irec-2026
 */
const target = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '');
const eventId = process.argv[3] || 'irec-2026';
const token = process.env.SEED_AUTH_TOKEN;
const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

const ADJ = ['carrot', 'maple', 'amber', 'copper', 'velvet', 'cosmic', 'silver', 'cedar', 'lunar', 'ember', 'frost', 'harbor', 'ivory', 'jade', 'mango', 'nimbus', 'opal', 'quartz', 'ranger', 'summit', 'tundra', 'violet', 'willow', 'zephyr', 'basalt', 'cobalt', 'dune', 'flint'];
const NOUN = ['clock', 'falcon', 'comet', 'rocket', 'canyon', 'orbit', 'meadow', 'beacon', 'lantern', 'compass', 'anchor', 'glacier', 'island', 'kite', 'meteor', 'nebula', 'otter', 'piston', 'quill', 'river', 'saturn', 'thunder', 'vector', 'xenon'];

async function req(method, path, body) {
  const res = await fetch(`${target}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${await res.text()}`);
  return res.json().catch(() => ({}));
}

const teams = await fetch(`${target}/api/db/teams?event=${eventId}`, { headers: authHeaders }).then((r) => r.json());
if (teams.some((t) => t.redacted)) throw new Error('Set SEED_AUTH_TOKEN to a staff session token: without it contact details are withheld');
const existing = await fetch(`${target}/api/db/teams?event=${eventId}`, { headers: authHeaders }).then((r) => r.json());
const taken = new Set(existing.flatMap((t) => [t.joinCode, t.validationCode]).filter(Boolean));
const mkCode = () => {
  for (let i = 0; i < 500; i++) {
    const c = `${ADJ[(Math.random() * ADJ.length) | 0]}-${NOUN[(Math.random() * NOUN.length) | 0]}`;
    if (!taken.has(c)) { taken.add(c); return c; }
  }
  return `team-${Date.now().toString(36)}`;
};

let captains = 0, codes = 0, skipped = 0;
const now = new Date().toISOString();
for (const t of teams) {
  const approved = t.approvedForBroadcast || t.registrationStatus === 'registered';
  const email = (t.contact || {}).email;
  if (!approved) { skipped++; continue; }
  try {
    if (!t.joinCode) {
      await req('PATCH', `/api/db/teams/${t.id}`, { joinCode: mkCode(), updatedAt: now });
      codes++;
    }
    if (email) {
      const userId = `usr-cap-${t.id}`;
      await req('POST', '/api/db/users', { id: userId, email: String(email).toLowerCase(), displayName: (t.contact || {}).name, kind: 'team', authProvider: 'local', active: true, createdAt: now });
      await req('POST', '/api/db/memberships', { id: `mem-cap-${t.id}`, userId, role: 'teamCaptain', eventId, teamId: t.id, status: 'active', createdAt: now });
      captains++;
    }
    console.log(`  ✓ ${t.teamName}${email ? '' : ' (no email — join code only)'}`);
  } catch (e) {
    console.error(`  ✗ ${t.teamName}: ${e.message}`);
  }
}
console.log(`Done — ${captains} captain accounts, ${codes} join codes minted, ${skipped} skipped.`);
