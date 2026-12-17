/**
 * Seed a deployed (or `wrangler dev`) instance's D1 event database with the
 * published IREC roster, by PUTting the generated EventState to /api/db/state.
 *
 *   node scripts/cf-seed.mjs https://rocket-broadcast.<acct>.workers.dev
 *   node scripts/cf-seed.mjs            # defaults to wrangler dev (http://localhost:8787)
 *
 * Set SEED_AUTH_TOKEN to an event administrator's session token when the target
 * enforces sign-in.
 */
import { writeFileSync } from 'node:fs';
import esbuild from 'esbuild';

const target = (process.argv[2] || process.env.CF_SEED_URL || 'http://localhost:8787').replace(/\/$/, '');
const authHeaders = process.env.SEED_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.SEED_AUTH_TOKEN}` } : {};

const out = await esbuild.build({
  entryPoints: ['src/eventData/sampleData.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});
writeFileSync('/tmp/cf-seed-bundle.mjs', out.outputFiles[0].text);
const { makeSampleEventState } = await import('/tmp/cf-seed-bundle.mjs');

const state = makeSampleEventState();
console.log(`Seeding ${target}/api/db/state with ${state.teams.length} teams…`);
const { version = 1 } = await (await fetch(`${target}/api/db/state`)).json();
const res = await fetch(`${target}/api/db/state`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', 'If-Match': String(version), ...authHeaders },
  body: JSON.stringify({ ...state, version: version + 1 }),
});
console.log(`→ ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
