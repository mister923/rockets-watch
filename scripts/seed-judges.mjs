/**
 * Seed a deployed (or dev) instance with a roster of demo judges + a couple of
 * org accounts, so the judge-assignment and View-as flows are demoable. Accounts
 * are GLOBAL (users/memberships), outside EventState, so cf-seed.mjs (which PUTs
 * the whole state) cannot create them — this script POSTs them per-row.
 *
 *   node scripts/seed-judges.mjs [targetUrl] [eventId]
 *   node scripts/seed-judges.mjs                       # localhost:8787, irec-2026
 *   node scripts/seed-judges.mjs http://localhost:5173 irec-2026
 *
 * Idempotent: deterministic ids mean re-running upserts the same rows.
 */
import { writeFileSync } from 'node:fs';
import esbuild from 'esbuild';

const target = (process.argv[2] || process.env.CF_SEED_URL || 'http://localhost:8787').replace(/\/$/, '');
const eventId = process.argv[3] || 'irec-2026';
const token = process.env.SEED_AUTH_TOKEN;
const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

// Bundle the pure DEMO_JUDGES roster (no service/React deps) for Node.
const out = await esbuild.build({
  entryPoints: ['src/eventData/demoJudges.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});
writeFileSync('/tmp/seed-judges-bundle.mjs', out.outputFiles[0].text);
const { DEMO_JUDGES, demoSlug } = await import('/tmp/seed-judges-bundle.mjs');

async function post(entity, row) {
  const res = await fetch(`${target}/api/db/${entity}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`${entity} POST → ${res.status} ${await res.text()}`);
}

console.log(`Seeding ${DEMO_JUDGES.length} demo accounts into ${target} (event ${eventId})…`);
let ok = 0;
const now = new Date().toISOString();
for (const j of DEMO_JUDGES) {
  const slug = demoSlug(j.email);
  const role = j.role || 'judge';
  try {
    await post('users', { id: `usr-demo-${slug}`, email: j.email, displayName: j.displayName, kind: 'org', authProvider: 'local', active: true, createdAt: now });
    await post('memberships', { id: `mem-demo-${slug}`, userId: `usr-demo-${slug}`, role, eventId: role === 'superAdmin' ? null : eventId, status: 'active', createdAt: now });
    ok++;
    console.log(`  ✓ ${j.displayName} (${role})`);
  } catch (e) {
    console.error(`  ✗ ${j.displayName}: ${e.message}`);
  }
}
console.log(`Done — ${ok}/${DEMO_JUDGES.length} accounts seeded.`);
process.exit(ok === DEMO_JUDGES.length ? 0 : 1);
