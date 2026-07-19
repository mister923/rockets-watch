/**
 * seed-staff.mjs — bootstrap staff accounts so server-side enforcement
 * (AUTHZ_ENFORCE) can be turned on WITHOUT locking everyone out.
 *
 * Creates one platform-global Super Admin (the operator) plus a demo RSO +
 * Launch Ops for the given event so the Staff console and RSO-flagged notes can
 * be exercised. Run this BEFORE enabling enforcement (the POSTs it makes are
 * themselves writes; once enforcement is on they'd need an admin token).
 *
 *   node scripts/seed-staff.mjs [base] [adminEmail] [event]
 *   node scripts/seed-staff.mjs http://localhost:5175 matthewryan923@gmail.com salvo-demo
 */
const [, , base = 'http://localhost:5175', adminEmail = 'matthewryan923@gmail.com', event = 'salvo-demo'] = process.argv;
const now = () => new Date().toISOString();
const id = (p) => `${p}-${Math.random().toString(36).slice(2, 10)}`;

async function post(entity, row) {
  const res = await fetch(`${base}/api/db/${entity}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`${entity} POST ${res.status}: ${await res.text()}`);
  return res.json();
}

async function ensureUser(email, displayName) {
  const user = { id: id('usr'), email: email.toLowerCase(), displayName, kind: 'org', authProvider: 'local', active: true, createdAt: now() };
  await post('users', user);
  return user;
}
async function grant(userId, role, eventId) {
  await post('memberships', { id: id('mem'), userId, role, eventId, status: 'active', createdAt: now() });
}

console.log(`Seeding staff on ${base} (event=${event})`);

// 1) Platform-global admins. These emails ALSO auto-get their roles on first
//    sign-in (see worker/auth.ts BOOTSTRAP_ADMINS), so this seed is
//    belt-and-suspenders — handy for pre-provisioning.
const BOOTSTRAP = {
  [adminEmail.toLowerCase()]: ['superAdmin'],
  'matt@advancedpropulsion.org': ['superAdmin'],
  'matthewryan923@gmail.com': ['superAdmin'],
  'jimjarvis51@austin.rr.com': ['superAdmin', 'rso'], // Jim — RSO + admin
};
for (const [email, roles] of Object.entries(BOOTSTRAP)) {
  const u = await ensureUser(email, 'Platform Admin');
  for (const role of roles) await grant(u.id, role, null);
  console.log(`  ✓ ${roles.join(' + ')} (global): ${email}`);
}

// 2) Demo field staff for this event, to exercise the Staff console + RSO notes.
const rso = await ensureUser('rso@irec.test', 'Dana RSO');
await grant(rso.id, 'rso', event);
console.log('  ✓ rso: rso@irec.test');

const lco = await ensureUser('lco@irec.test', 'Sam Launch');
await grant(lco.id, 'launchOps', event);
console.log('  ✓ launchOps: lco@irec.test');

console.log('\nDone. Sign in with any of these emails (dev prints the code to the relay console).');
console.log('Then you can enable AUTHZ_ENFORCE=1 without a lockout.');
