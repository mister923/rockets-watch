import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { build } from 'esbuild';

const sqlite = new Database(':memory:');
for (const file of ['0005_accounts.sql', '0011_team_accounts.sql', '0013_auth_challenges.sql']) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
sqlite.exec('CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT)');
const DB = { prepare(sql) {
  let values = [];
  return { bind(...args) { values = args; return this; },
    async first() { return sqlite.prepare(sql).get(...values) ?? null; },
    async all() { return { results: sqlite.prepare(sql).all(...values) }; },
    async run() { const result = sqlite.prepare(sql).run(...values); return { meta: { changes: result.changes } }; } };
} };
const env = { DB, AUTH_SECRET: 'isolated-test-secret-not-for-deployment', RESEND_API_KEY: 'mock', EMAIL_FROM: 'test@example.com' };
const bundle = await build({ stdin: { contents: `export * from './worker/auth.ts'; export * from './worker/accountAccess.ts'; export * from './worker/db.ts';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
let capturedCode; let deliveryOk = true;
globalThis.fetch = async (_url, opts) => { const body = JSON.parse(opts.body); capturedCode = /code is (\d{6})/.exec(body.text)[1]; return new Response('{}', { status: deliveryOk ? 200 : 500 }); };
async function auth(route, body, token, method = 'POST') {
  const url = new URL(`https://test/api/auth/${route}`);
  return m.handleAuth(new Request(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }), env, url);
}
async function account(path, method = 'GET', body, token) {
  const url = new URL(`https://test/api/db/${path}`);
  return m.handleAccounts(new Request(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, url);
}
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }
let viewer;
await test('verification normalizes email and grants usable viewer access', async () => {
  assert.equal((await auth('request-code', { email: '  REVIEWER@example.com  ' })).status, 200);
  viewer = await (await auth('verify', { email: 'REVIEWER@example.com', code: capturedCode })).json();
  assert.ok(viewer.token);
  const me = await (await auth('me', null, viewer.token, 'GET')).json();
  assert.equal(me.user.email, 'reviewer@example.com'); assert.equal(me.memberships[0].role, 'viewer'); assert.equal(me.memberships[0].eventId, 'irec-2026');
});
await test('login code cannot be reused', async () => assert.equal((await auth('verify', { email: 'reviewer@example.com', code: capturedCode })).status, 401));
await test('request-code cooldown applies', async () => assert.equal((await auth('request-code', { email: 'reviewer@example.com' })).status, 429));
await test('five failed attempts exhaust a code', async () => {
  await auth('request-code', { email: 'attempts@example.com' }); const correct = capturedCode; const wrong = correct === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await auth('verify', { email: 'attempts@example.com', code: wrong })).status, 401);
  assert.equal((await auth('verify', { email: 'attempts@example.com', code: correct })).status, 401);
});
await test('expired code is refused', async () => { await auth('request-code', { email: 'expired@example.com' }); sqlite.prepare('UPDATE auth_challenges SET expiresAt=0 WHERE email=?').run('expired@example.com'); assert.equal((await auth('verify', { email: 'expired@example.com', code: capturedCode })).status, 401); });
await test('email provider failure does not falsely report a sent code', async () => { deliveryOk = false; assert.equal((await auth('request-code', { email: 'delivery@example.com' })).status, 500); deliveryOk = true; });
await test('anonymous account enumeration and viewer privilege grants are denied', async () => { assert.equal((await account('users')).status, 401); assert.equal((await account('memberships', 'POST', { userId: viewer.user.id, role: 'superAdmin', eventId: null }, viewer.token)).status, 403); });
await m.upsertUser(env, { id: 'admin', email: 'admin@example.com', active: true });
await m.upsertMembership(env, { id: 'admin-e1', userId: 'admin', eventId: 'irec-2026', role: 'eventAdmin', status: 'active' });
const adminToken = await m.signToken(env, { id: 'admin', email: 'admin@example.com' });
await test('event administrator can grant event RSO, but cannot grant global/cross-event privileges', async () => {
  assert.equal((await account('memberships', 'POST', { id: 'new-rso', userId: viewer.user.id, role: 'rso', eventId: 'irec-2026' }, adminToken)).status, 200);
  for (const input of [{ role: 'superAdmin', eventId: null }, { role: 'eventAdmin', eventId: 'other' }, { role: 'rso', eventId: null }]) assert.equal((await account('memberships', 'POST', { ...input, userId: viewer.user.id }, adminToken)).status, 403);
});
await test('patch cannot change grant scope or edit global membership via event query', async () => {
  assert.equal((await account('memberships/new-rso?event=irec-2026', 'PATCH', { role: 'superAdmin', eventId: null }, adminToken)).status, 403);
});
await test('staff provisioning preserves existing account id and memberships', async () => {
  const response = await account('users', 'POST', { id: 'replacement-id', email: 'reviewer@example.com' }, adminToken);
  const result = await response.json(); assert.equal(result.row.id, viewer.user.id); assert.equal((await m.listMembershipsForUser(env, viewer.user.id)).length, 2);
});
await test('duplicate role grant is idempotent', async () => {
  await account('memberships', 'POST', { userId: viewer.user.id, role: 'rso', eventId: 'irec-2026' }, adminToken);
  assert.equal((await m.listMembershipsForUser(env, viewer.user.id)).filter((r) => r.role === 'rso').length, 1);
});
await test('event admin cannot disable another shared account or revoke own administrator grant', async () => { assert.equal((await account(`users/${viewer.user.id}`, 'PATCH', { active: false }, adminToken)).status, 403); assert.equal((await account('memberships/admin-e1', 'DELETE', null, adminToken)).status, 409); });
await test('disabled account loses access with an existing signed token', async () => { await m.upsertUser(env, { ...viewer.user, active: false }); assert.equal((await auth('me', null, viewer.token, 'GET')).status, 401); });
await test('missing production auth secret fails closed', async () => { const noSecret = { ...env, AUTH_SECRET: undefined }; assert.equal(await m.verifyToken(noSecret, adminToken), null); });
console.log(`${passed} account/auth checks passed; no real emails sent`);
sqlite.close();
