import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import Database from 'better-sqlite3';
import { build } from 'esbuild';
const sqlite = new Database(':memory:');
for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
const DB = { prepare(sql) {
  let values = [];
  const statement = { bind(...args) { values = args; return this; },
    execute() { const r = sqlite.prepare(sql).run(...values); return { meta: { changes: r.changes } }; },
    async first() { return sqlite.prepare(sql).get(...values) ?? null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { return statement.execute(); } };
  return statement;
}, async batch(statements) { return sqlite.transaction(() => statements.map((s) => s.execute()))(); } };
const bundle = await build({ stdin: { contents: `export * from './worker/db.ts'; export * from './worker/auth.ts'; export { default as worker } from './worker/index.ts';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const env = { DB, AUTH_SECRET: 'isolated-test-secret', AUTHZ_ENFORCE: '1' };
await m.persistState(env, 'irec-2026', { eventId: 'irec-2026', version: 10, meta: {}, teams: [{ id: 't1', teamNumber: 1, teamName: 'Original' }], assignments: [{ id: 'a1', teamId: 't1', status: 'on_deck' }] });
for (const role of ['rso', 'viewer', 'livestream']) {
  await m.upsertUser(env, { id: role, email: `${role}@example.com`, active: true });
  await m.upsertMembership(env, { id: `m-${role}`, userId: role, role, eventId: 'irec-2026', status: 'active' });
}
async function put(state, base, role = 'rso', path = 'state', method = 'PUT') {
  const token = await m.signToken(env, { id: role, email: `${role}@example.com` });
  return m.worker.fetch(new Request(`https://test/api/db/${path}?event=irec-2026`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(base === undefined ? {} : { 'If-Match': String(base) }) }, body: JSON.stringify(state) }), env, {});
}
const original = await m.loadState(env, 'irec-2026');
const edited = structuredClone(original); edited.version++; edited.teams[0].teamName = 'Confirmed';
assert.equal((await put(edited, 10)).status, 200);
assert.equal((await put({ ...original, version: 12 }, 10)).status, 409);
assert.equal((await m.loadState(env, 'irec-2026')).teams[0].teamName, 'Confirmed');
console.log('PASS authorized write and stale client rejection');
await assert.rejects(m.persistState(env, 'irec-2026', { ...original, version: 20 }, false, 10), /event_revision_match/);
assert.equal((await m.loadState(env, 'irec-2026')).teams[0].teamName, 'Confirmed');
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM event_write_guards').get().n, 0);
console.log('PASS atomic guard rolls back full snapshot and leaves no guard rows');
assert.equal((await put(edited, 11, 'viewer')).status, 403);
assert.equal((await put(edited, undefined)).status, 409);
const current = await m.loadState(env, 'irec-2026');
const media = structuredClone(current); media.version++; media.assignments[0].liveVideoStatus = 'connected';
assert.equal((await put(media, current.version, 'livestream')).status, 200);
const overreach = structuredClone(media); overreach.version++; overreach.assignments[0].status = 'launched';
assert.equal((await put(overreach, media.version, 'livestream')).status, 403);
console.log('PASS viewer blocked; media can update video status but not launch');
assert.equal((await put({ teamName: 'Entity edit' }, undefined, 'rso', 'teams/t1', 'PATCH')).status, 200);
assert.equal((await m.loadState(env, 'irec-2026')).version, media.version + 1);
console.log('PASS per-entity writes advance snapshot revision');
sqlite.close();
