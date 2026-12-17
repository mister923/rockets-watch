/**
 * Account and sign-in tests against the real Worker code over an in-memory
 * database with every migration applied. Email is captured, never sent.
 *
 *   node scripts/test-account-access.mjs
 */
import assert from 'node:assert/strict';
import { createHmac, pbkdf2Sync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import Database from 'better-sqlite3';
import { build } from 'esbuild';

const sqlite = new Database(':memory:');
for (const file of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
const DB = {
  prepare(sql) {
    let values = [];
    const statement = {
      bind(...args) {
        assert.ok(!args.includes(undefined), `undefined bound in: ${sql}`);
        values = args.map((v) => (typeof v === 'boolean' ? Number(v) : v));
        return statement;
      },
      execute: () => ({ meta: { changes: sqlite.prepare(sql).run(...values).changes } }),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => statement.execute(),
    };
    return statement;
  },
  batch: async (statements) => sqlite.transaction(() => statements.map((s) => s.execute()))(),
};
const SECRET = 'isolated-test-secret-not-for-deployment';
const env = { DB, AUTH_SECRET: SECRET, RESEND_API_KEY: 'mock', EMAIL_FROM: 'test@example.com', AUTHZ_ENFORCE: '1' };
const bundle = await build({ stdin: { contents: `export * from './worker/auth.ts'; export * from './worker/accountAccess.ts'; export * from './worker/db.ts'; export { default as worker, CueRelay } from './worker/index.ts';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const outbox = [];
let deliveryOk = true;
globalThis.fetch = async (_url, opts) => {
  if (deliveryOk) outbox.push(JSON.parse(opts.body));
  return new Response('{}', { status: deliveryOk ? 200 : 500 });
};
const lastCode = () => /code is (\d{6})/.exec(outbox.at(-1).text)[1];
const wrongCode = (code) => (code === '000000' ? '111111' : '000000');
console.error = () => {}; // expected failures are asserted, not printed

/** Any request through the whole Worker, exactly as a browser's would arrive. */
async function call(method, path, { body, token, ip = '10.0.0.1' } = {}) {
  const headers = { 'Content-Type': 'application/json', 'cf-connecting-ip': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const res = await m.worker.fetch(new Request(`https://test${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), env, {});
  const text = await res.text();
  assert.ok(!/passwordHash|"salt"|iterations/.test(text), `${path} must never return password data`);
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const auth = (route, body, token, opts) => call('POST', `/api/auth/${route}`, { body: body ?? {}, token, ...opts });
const me = (token) => call('GET', '/api/auth/me', { token });
const db = (method, path, body, token, event = 'irec-2026') => call(method, `/api/db/${path}?event=${event}`, { body, token });
const login = (email, password, ip) => auth('login', { email, password }, null, ip ? { ip } : {});
const afterCooldown = (email) => sqlite.prepare('UPDATE auth_challenges SET requestedAt=0 WHERE email=?').run(email);
const clearLimits = () => sqlite.exec('DELETE FROM auth_rate_limits');
async function newPassword(email, password) {
  afterCooldown(email);
  assert.equal((await auth('request-code', { email })).status, 200);
  return auth('set-password', { email, code: lastCode(), password });
}
/** A token in the format issued before passwords existed, unless `claims` says otherwise. */
function tokenWith(user, claims = {}) {
  const body = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 3600, ...claims })).toString('base64url');
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
async function person(id, role, extra = {}) {
  await m.upsertUser(env, { id, email: `${id}@example.com`, active: true });
  await m.upsertMembership(env, { id: `mem-${id}`, userId: id, role, eventId: 'irec-2026', status: 'active', ...extra });
  return tokenWith({ id, email: `${id}@example.com` });
}

let passed = 0;
async function test(name, fn) {
  await fn();
  clearLimits();
  passed++;
  console.log(`PASS ${name}`);
}
await m.persistState(env, 'irec-2026', {
  eventId: 'irec-2026', version: 1, meta: { name: 'IREC' },
  teams: [{ id: 't1', teamNumber: '1', teamName: 'One', joinCode: 'sample-comet' }, { id: 't2', teamNumber: '2', teamName: 'Two' }],
});

// ---- first sign-in ----------------------------------------------------------

let viewer;
const PASS = 'orbit lantern 42';
await test('a new person proves their address, chooses a password and is signed in with no role', async () => {
  assert.equal((await auth('request-code', { email: '  REVIEWER@example.com  ' })).status, 200);
  assert.equal(outbox.at(-1).to, 'reviewer@example.com');
  viewer = (await auth('set-password', { email: 'REVIEWER@example.com', code: lastCode(), password: PASS, displayName: '  Rey   Viewer ' })).body;
  assert.ok(viewer.token);
  assert.equal(viewer.user.displayName, 'Rey Viewer');
  const r = (await me(viewer.token)).body;
  assert.equal(r.user.email, 'reviewer@example.com');
  assert.equal(r.hasPassword, true);
  assert.deepEqual(r.memberships.map((x) => [x.role, x.eventId]), [], 'signing up grants nothing');
  // The rest of this file uses them as a viewer, so an administrator's grant is added here.
  await m.upsertMembership(env, { id: `viewer-${viewer.user.id}-irec-2026`, userId: viewer.user.id, role: 'viewer', eventId: 'irec-2026', status: 'active', createdAt: new Date().toISOString() });
});
await test('after that, email and password are enough, for 30 days', async () => {
  const r = await login('Reviewer@Example.com ', PASS);
  assert.equal(r.status, 200);
  assert.ok(r.body.user.lastLoginAt);
  const { exp } = JSON.parse(Buffer.from(r.body.token.split('.')[0], 'base64url'));
  assert.ok(Math.abs(exp - Date.now() / 1000 - 30 * 86400) < 5);
  assert.equal((await me(r.body.token)).status, 200);
});
await test('the hash is PBKDF2 at 100,000 rounds, salted per person, and absent from the user record', async () => {
  const row = sqlite.prepare('SELECT * FROM account_credentials WHERE userId=?').get(viewer.user.id);
  assert.equal(row.algorithm, 'PBKDF2-SHA-256');
  assert.equal(row.iterations, 100000);
  await newPassword('twin@example.com', PASS);
  const twin = sqlite.prepare("SELECT c.* FROM account_credentials c JOIN users u ON u.id=c.userId WHERE u.email='twin@example.com'").get();
  assert.notEqual(twin.salt, row.salt);
  assert.notEqual(twin.passwordHash, row.passwordHash);
  assert.ok(!sqlite.prepare('SELECT group_concat(doc) d FROM users').get().d.includes(row.passwordHash));
});
await test('a hash made with fewer rounds is upgraded on sign-in without ending sessions', async () => {
  const salt = Buffer.alloc(16, 7);
  const weak = pbkdf2Sync(PASS, salt, 1000, 32, 'sha256').toString('base64url');
  sqlite.prepare('UPDATE account_credentials SET passwordHash=?, salt=?, iterations=1000 WHERE userId=?').run(weak, salt.toString('base64url'), viewer.user.id);
  assert.equal((await login('reviewer@example.com', PASS)).status, 200);
  assert.equal(sqlite.prepare('SELECT iterations FROM account_credentials WHERE userId=?').get(viewer.user.id).iterations, 100000);
  assert.equal((await me(viewer.token)).status, 200);
  assert.equal((await login('reviewer@example.com', PASS)).status, 200);
});

// ---- codes --------------------------------------------------------------------

await test('a code works once', async () => {
  assert.equal((await auth('set-password', { email: 'twin@example.com', code: lastCode(), password: PASS })).status, 401);
});
await test('an emailed code alone no longer signs anyone in', async () => {
  afterCooldown('reviewer@example.com');
  await auth('request-code', { email: 'reviewer@example.com' });
  const r = await auth('verify', { email: 'reviewer@example.com', code: lastCode() });
  assert.equal(r.status, 410);
  assert.equal(r.body.token, undefined);
});
await test('a second code within a minute is refused, with the time left', async () => {
  const r = await auth('request-code', { email: 'reviewer@example.com' });
  assert.equal(r.status, 429);
  assert.equal(r.body.code, 'code_just_sent');
  assert.ok(r.body.retryAfter > 0 && r.body.retryAfter <= 60);
});
await test('five wrong tries use a code up', async () => {
  const email = 'attempts@example.com';
  await auth('request-code', { email });
  const correct = lastCode();
  for (let i = 0; i < 5; i++) assert.equal((await auth('set-password', { email, code: wrongCode(correct), password: PASS })).status, 401);
  assert.equal((await auth('set-password', { email, code: correct, password: PASS })).status, 401);
});
await test('an expired code is refused', async () => {
  const email = 'expired@example.com';
  await auth('request-code', { email });
  sqlite.prepare('UPDATE auth_challenges SET expiresAt=0 WHERE email=?').run(email);
  assert.equal((await auth('set-password', { email, code: lastCode(), password: PASS })).status, 401);
});
await test("one person's code cannot set another person's password", async () => {
  await auth('request-code', { email: 'attacker@example.com' });
  assert.equal((await auth('set-password', { email: 'reviewer@example.com', code: lastCode(), password: 'attacker chosen' })).status, 401);
  assert.equal((await login('reviewer@example.com', PASS)).status, 200);
});
await test('a password we refuse does not use the code up', async () => {
  const email = 'weak@example.com';
  await auth('request-code', { email });
  const code = lastCode();
  for (const password of ['short', 'password123', 'PASSWORD-123', 'aaaaaaaaaa', email, 'x'.repeat(201)]) {
    assert.equal((await auth('set-password', { email, code, password })).body.code, 'weak_password', password.slice(0, 20));
  }
  assert.equal((await auth('set-password', { email, code, password: PASS })).status, 200);
});
await test('parallel uses of one code succeed once', async () => {
  const email = 'race@example.com';
  await auth('request-code', { email });
  const code = lastCode();
  const results = await Promise.all([1, 2, 3].map((n) => auth('set-password', { email, code, password: `race password ${n}` })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401, 401]);
});
await test('codes per address are limited, which also caps guessing', async () => {
  const email = 'flood@example.com';
  const statuses = [];
  for (let i = 0; i < 8; i++) {
    afterCooldown(email);
    statuses.push((await auth('request-code', { email }, null, { ip: `10.9.0.${i}` })).status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 429, 429]);
});
await test('when the email cannot be sent the person is told, and can try again at once', async () => {
  const email = 'delivery@example.com';
  deliveryOk = false;
  const r = await auth('request-code', { email });
  deliveryOk = true;
  assert.equal(r.status, 502);
  assert.equal(r.body.code, 'email_failed');
  assert.equal((await auth('request-code', { email })).status, 200);
});

// ---- guessing and enumeration -----------------------------------------------------

await test('unknown address, no password yet and wrong password give the identical answer', async () => {
  await person('nopassword', 'rso');
  const answers = [];
  for (const email of ['nobody@example.com', 'nopassword@example.com', 'reviewer@example.com']) answers.push(JSON.stringify(await login(email, 'not the password')));
  assert.equal(new Set(answers).size, 1);
  assert.equal(JSON.parse(answers[0]).status, 401);
});
await test('and take about as long', async () => {
  const median = async (email) => {
    const runs = [];
    for (let i = 0; i < 9; i++) {
      const t = performance.now();
      await login(email, 'not the password', `10.7.${i}.1`);
      runs.push(performance.now() - t);
    }
    clearLimits();
    return runs.sort((a, b) => a - b)[4];
  };
  const known = await median('reviewer@example.com');
  const unknown = await median('nobody@example.com');
  assert.ok(Math.abs(known - unknown) < Math.max(known, unknown) * 0.5, `known ${known.toFixed(1)}ms, unknown ${unknown.toFixed(1)}ms`);
});
await test('asking for a code answers the same for known, unknown and turned-off accounts', async () => {
  await person('off', 'rso');
  sqlite.prepare("UPDATE users SET doc=json_set(doc,'$.active',json('false')) WHERE id='off'").run();
  const answers = [];
  for (const email of ['off@example.com', 'unknown2@example.com', 'twin@example.com']) {
    afterCooldown(email);
    answers.push(JSON.stringify(await auth('request-code', { email })));
  }
  assert.equal(new Set(answers).size, 1);
});
await test('ten wrong passwords stop that device, not the owner elsewhere; a reset code still gets in', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await login('reviewer@example.com', `guess ${i} ....`)).status, 401);
  const blocked = await login('reviewer@example.com', PASS);
  assert.equal(blocked.status, 429);
  assert.ok(blocked.body.retryAfter > 800);
  assert.equal((await login('reviewer@example.com', PASS, '10.0.0.99')).status, 200);
  viewer = (await newPassword('reviewer@example.com', PASS)).body;
  assert.equal((await login('reviewer@example.com', PASS)).status, 200);
});
await test('guessing one account from many networks is stopped', async () => {
  let stopped = 0;
  for (let i = 0; i < 45; i++) if ((await login('twin@example.com', 'guess guess', `10.1.0.${i}`)).status === 429) stopped++;
  assert.equal(stopped, 5);
});
await test('guessing many accounts from one network is stopped', async () => {
  let stopped = 0;
  for (let i = 0; i < 155; i++) if ((await login(`spray${i}@example.com`, 'guess guess', '10.2.0.1')).status === 429) stopped++;
  assert.equal(stopped, 5);
});
await test('parallel guesses cannot slip past the limit', async () => {
  const results = await Promise.all(Array.from({ length: 25 }, () => login('reviewer@example.com', 'guess guess')));
  assert.equal(results.filter((r) => r.status === 401).length, 10);
});
await test('limits reset after the window, and successful sign-ins are not counted', async () => {
  for (let i = 0; i < 12; i++) assert.equal((await login('reviewer@example.com', PASS)).status, 200);
  for (let i = 0; i < 11; i++) await login('reviewer@example.com', 'guess guess');
  sqlite.exec('UPDATE auth_rate_limits SET resetAt=0');
  assert.equal((await login('reviewer@example.com', PASS)).status, 200);
});
await test('malformed requests are refused cleanly', async () => {
  assert.equal((await auth('login', { email: 'a@b.co' })).status, 400);
  assert.equal((await auth('login', { email: { $ne: null }, password: ['x'] })).status, 400);
  assert.equal((await auth('request-code', { email: "x' OR 1=1 --" })).status, 400);
  const url = 'https://test/api/auth/login';
  assert.equal((await m.handleAuth(new Request(url, { method: 'POST', body: 'not json' }), env, new URL(url))).status, 400);
});

// ---- sessions ------------------------------------------------------------------------

await test('a token issued before passwords keeps working until a password is set', async () => {
  const before = tokenWith({ id: 'nopassword', email: 'nopassword@example.com' });
  const r = await me(before);
  assert.equal(r.status, 200);
  assert.equal(r.body.hasPassword, false);
  assert.equal((await auth('change-password', { currentPassword: 'x', newPassword: PASS }, before)).body.code, 'no_password');
  const now = (await newPassword('nopassword@example.com', PASS)).body;
  assert.ok(now.memberships.some((x) => x.role === 'rso'), 'roles granted earlier are kept');
  assert.equal((await me(before)).status, 401);
  assert.equal((await me(now.token)).status, 200);
});
await test('changing the password needs the current one, ends other sessions and keeps this one', async () => {
  const other = (await login('reviewer@example.com', PASS)).body.token;
  assert.equal((await auth('change-password', { currentPassword: 'wrong one', newPassword: 'another good one' }, viewer.token)).status, 401);
  assert.equal((await auth('change-password', { currentPassword: PASS, newPassword: 'short' }, viewer.token)).body.code, 'weak_password');
  const r = await auth('change-password', { currentPassword: PASS, newPassword: 'another good one' }, viewer.token);
  assert.equal(r.status, 200);
  assert.equal((await me(other)).status, 401);
  assert.equal((await me(viewer.token)).status, 401);
  assert.equal((await me(r.body.token)).status, 200);
  assert.equal((await login('reviewer@example.com', PASS)).status, 401);
  viewer.token = r.body.token;
});
await test('a stolen session cannot guess the current password without limit', async () => {
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await auth('change-password', { currentPassword: `guess ${i}`, newPassword: 'another good one' }, viewer.token)).status);
  assert.deepEqual(codes.slice(9), [401, 429, 429]);
});
await test('resetting a forgotten password ends every session', async () => {
  const r = (await newPassword('reviewer@example.com', PASS)).body;
  assert.equal((await me(viewer.token)).status, 401);
  viewer = r;
});
await test('sign out everywhere ends every session; signing in again works', async () => {
  const a = viewer.token;
  const b = (await login('reviewer@example.com', PASS)).body.token;
  assert.equal((await auth('sign-out-everywhere', {}, a)).status, 200);
  assert.equal((await me(a)).status, 401);
  assert.equal((await me(b)).status, 401);
  viewer = (await login('reviewer@example.com', PASS)).body;
  assert.equal((await me(viewer.token)).status, 200);
});
await test('forged, altered, expired and re-versioned tokens are refused', async () => {
  const [body, sig] = viewer.token.split('.');
  const altered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), sub: 'admin' })).toString('base64url');
  const bad = [
    `${altered}.${sig}`, `${body}.${sig.slice(0, -2)}xx`, body, `${body}.`, 'a.b',
    tokenWith(viewer.user), tokenWith(viewer.user, { sv: 99 }), tokenWith(viewer.user, { exp: 1 }),
    tokenWith({ id: 'admin', email: viewer.user.email }),
  ];
  for (const token of bad) assert.equal((await me(token)).status, 401);
});
await test('without AUTH_SECRET nothing verifies', async () => {
  assert.equal(await m.verifyToken({ ...env, AUTH_SECRET: undefined }, viewer.token), null);
});
await test('if the code is deployed before migration 0017, existing sessions survive', async () => {
  const token = await person('early', 'rso');
  sqlite.exec('ALTER TABLE account_credentials RENAME TO parked');
  assert.equal((await me(token)).status, 200);
  sqlite.exec('ALTER TABLE parked RENAME TO account_credentials');
});
await test('owner accounts always regain their platform role', async () => {
  const r = (await newPassword('matt@advancedpropulsion.org', PASS)).body;
  assert.ok(r.memberships.some((x) => x.role === 'superAdmin' && x.eventId === null));
  sqlite.prepare('DELETE FROM memberships WHERE userId=?').run(r.user.id);
  assert.ok((await me(r.token)).body.memberships.some((x) => x.role === 'superAdmin'));
  sqlite.prepare('DELETE FROM memberships WHERE userId=?').run(r.user.id);
  sqlite.prepare('DELETE FROM users WHERE id=?').run(r.user.id);
});

// ---- staff administration ----------------------------------------------------------------

const adminToken = await person('admin', 'eventAdmin');
const ownerToken = await person('owner', 'superAdmin', { eventId: null });
const grant = (userId, role, token, eventId = 'irec-2026') => db('POST', 'memberships', { userId, role, eventId }, token);

await test('accounts are private and viewers cannot grant anything', async () => {
  assert.equal((await db('GET', 'users')).status, 401);
  assert.equal((await call('GET', '/api/auth/staff')).status, 401);
  assert.equal((await call('GET', '/api/auth/staff', { token: viewer.token })).status, 403);
  assert.deepEqual((await db('GET', 'users', null, viewer.token)).body.map((u) => u.email), ['reviewer@example.com']);
  for (const role of ['superAdmin', 'eventAdmin', 'judge']) assert.equal((await grant(viewer.user.id, role, viewer.token, role === 'superAdmin' ? null : 'irec-2026')).status, 403);
  assert.equal((await db('PATCH', `memberships/viewer-${viewer.user.id}-irec-2026`, { role: 'eventAdmin' }, viewer.token)).status, 403);
  assert.equal((await db('PATCH', `users/${viewer.user.id}`, { kind: 'org' }, viewer.token)).status, 403);
});
await test('an event administrator grants event roles, but not platform or other-event roles', async () => {
  assert.equal((await db('POST', 'memberships', { id: 'new-rso', userId: viewer.user.id, role: 'rso', eventId: 'irec-2026' }, adminToken)).status, 200);
  assert.equal((await grant(viewer.user.id, 'superAdmin', adminToken, null)).status, 403);
  assert.equal((await grant(viewer.user.id, 'eventAdmin', adminToken, 'other')).status, 403);
  assert.equal((await grant(viewer.user.id, 'rso', adminToken, null)).status, 403);
  assert.equal((await db('POST', 'memberships', { userId: viewer.user.id, role: 'rso', eventId: 'other' }, adminToken, 'other')).status, 403);
  assert.equal((await db('PATCH', 'memberships/new-rso', { role: 'superAdmin', eventId: null }, adminToken)).status, 403);
  assert.equal((await db('PATCH', 'memberships/new-rso', { userId: 'admin' }, adminToken)).status, 400);
  assert.equal((await db('DELETE', 'memberships/mem-owner', null, adminToken)).status, 403);
  assert.equal((await db('DELETE', 'memberships/mem-admin', null, adminToken)).status, 409);
});
await test('adding a known address keeps the account and its roles; a repeated grant changes nothing', async () => {
  const r = await db('POST', 'users', { id: 'replacement-id', email: 'reviewer@example.com', active: false }, adminToken);
  assert.equal(r.body.row.id, viewer.user.id);
  await grant(viewer.user.id, 'rso', adminToken);
  assert.deepEqual((await m.listMembershipsForUser(env, viewer.user.id)).map((x) => x.role).sort(), ['rso', 'viewer']);
});
let added;
await test('staff added by an administrator are invited, and set a password with their roles in place', async () => {
  added = (await db('POST', 'users', { email: 'New.Staff@example.com', displayName: 'New Staff', passwordHash: 'x' }, adminToken)).body.row;
  const invite = (token) => auth('staff-invite', { userId: added.id, eventId: 'irec-2026' }, token);
  assert.equal((await invite(adminToken)).status, 404, 'no role yet');
  await grant(added.id, 'livestream', adminToken);
  assert.equal((await invite(viewer.token)).status, 403);
  assert.equal((await invite(adminToken)).status, 200);
  const mail = outbox.at(-1);
  assert.equal(mail.to, 'new.staff@example.com');
  assert.match(mail.text, /Livestream/);
  assert.match(mail.text, /https:\/\/test\/login\?email=new\.staff%40example\.com/);
  assert.doesNotMatch(mail.text, /\d{6}/);
  assert.equal((await invite(adminToken)).status, 429);
  const r = (await newPassword('new.staff@example.com', PASS)).body;
  assert.ok(r.memberships.some((x) => x.role === 'livestream'));
  added.token = r.token;
});
await test('a failed invitation email is reported, with a link to share instead', async () => {
  deliveryOk = false;
  const r = await auth('staff-invite', { userId: added.id, eventId: 'irec-2026' }, adminToken);
  deliveryOk = true;
  assert.equal(r.status, 502);
  assert.match(r.body.link, /\/login\?email=/);
});
await test('a name cannot put markup into an invitation email', async () => {
  await auth('profile', { displayName: '<a href="https://evil.example">Click</a>' }, adminToken);
  await auth('staff-invite', { userId: added.id, eventId: 'irec-2026' }, adminToken);
  assert.ok(!outbox.at(-1).html.includes('<a href="https://evil'));
  await auth('profile', { displayName: 'Ada Admin' }, adminToken);
});
await test('the staff list shows who has signed in, only for this event', async () => {
  await person('elsewhere', 'rso', { eventId: 'other' });
  const r = (await call('GET', '/api/auth/staff?event=irec-2026', { token: adminToken })).body;
  assert.equal(r.globalAdmin, false);
  const row = r.people.find((p) => p.id === added.id);
  assert.ok(row.lastLoginAt && row.invitedAt);
  assert.equal(row.hasPassword, true);
  assert.equal(r.people.find((p) => p.id === 'early').hasPassword, false);
  assert.ok(!r.people.some((p) => p.id === 'elsewhere'));
  assert.equal((await call('GET', '/api/auth/staff?event=other', { token: adminToken })).status, 403);
});
await test('a volunteer asks to judge and gets access only once an administrator approves', async () => {
  const token = (await newPassword('volunteer@example.com', PASS)).body.token;
  assert.equal((await auth('request-judge', { eventId: 'irec-2026' }, token)).body.status, 'pending');
  assert.equal((await auth('request-judge', { eventId: 'no-such' }, token)).status, 404);
  const mine = (await me(token)).body.memberships.find((x) => x.role === 'judge');
  assert.equal(mine.status, 'pending');
  assert.equal((await db('PATCH', `memberships/${mine.id}`, { status: 'active' }, token)).status, 403);
  assert.equal((await db('POST', 'scoreSheets', { id: 'ss1' }, token)).status, 403);
  assert.equal((await db('POST', 'memberships', { role: 'judge', userId: mine.userId, eventId: 'irec-2026', status: 'active' }, adminToken)).status, 200);
  assert.equal((await auth('request-judge', { eventId: 'irec-2026' }, token)).body.status, 'active');
  assert.equal((await db('POST', 'scoreSheets', { id: 'ss1' }, token)).status, 200);
});
await test('only a platform administrator turns accounts off, and it ends sessions for good', async () => {
  const path = `users/${added.id}`;
  assert.equal((await db('PATCH', path, { active: false }, adminToken)).status, 403);
  assert.equal((await db('PATCH', path, { active: false, email: 'stolen@example.com', passwordHash: 'x' }, ownerToken)).status, 200);
  assert.equal((await m.getEntity(env, 'users', added.id)).email, 'new.staff@example.com');
  assert.equal((await me(added.token)).status, 401);
  const off = await login('new.staff@example.com', PASS);
  assert.equal(off.status, 403);
  assert.equal(off.body.code, 'disabled');
  assert.equal((await login('new.staff@example.com', 'wrong wrong')).status, 401, 'a stranger is not told it is off');
  assert.equal((await newPassword('new.staff@example.com', PASS)).status, 403);
  assert.equal((await db('PATCH', path, { active: true }, ownerToken)).status, 200);
  assert.equal((await me(added.token)).status, 401, 'old sessions stay ended');
  assert.equal((await login('new.staff@example.com', PASS)).status, 200);
});
await test('the last platform administrator cannot be removed, even by two acting at once', async () => {
  const restore = async () => {
    await person('owner', 'superAdmin', { eventId: null });
    await person('second', 'superAdmin', { eventId: null });
    sqlite.exec("DELETE FROM account_credentials WHERE userId IN ('owner','second')");
  };
  assert.equal((await db('PATCH', 'users/owner', { active: false }, ownerToken)).status, 409);
  assert.equal((await db('DELETE', 'memberships/mem-owner', null, ownerToken)).status, 409);
  const secondToken = await person('second', 'superAdmin', { eventId: null });
  const removed = await Promise.all([db('DELETE', 'memberships/mem-second', null, ownerToken), db('DELETE', 'memberships/mem-owner', null, secondToken)]);
  assert.equal(removed.filter((r) => r.status === 200).length, 1, JSON.stringify(removed));
  await restore();
  const off = await Promise.all([db('PATCH', 'users/second', { active: false }, ownerToken), db('PATCH', 'users/owner', { active: false }, secondToken)]);
  assert.equal(off.filter((r) => r.status === 200).length, 1, JSON.stringify(off));
  await restore();
  assert.equal((await db('PATCH', 'memberships/mem-second', { role: 'viewer', eventId: 'irec-2026' }, ownerToken)).status, 409);
});

// ---- teams ------------------------------------------------------------------------------------

const registrarToken = await person('registrar', 'registration');
let captainToken;
let memberToken;
let memberRow;
await test('anyone can register a team, but only as a new entry waiting for review', async () => {
  const entry = { id: 'sub-1', status: 'approved', reviewedBy: 'me', fields: { teamName: 'New Team', contactEmail: 'cap@example.com' }, media: [] };
  assert.equal((await db('POST', 'submissions', entry)).status, 200);
  const saved = await m.getEntity(env, 'submissions', 'sub-1');
  assert.equal(saved.status, 'pending');
  assert.equal(saved.reviewedBy, undefined);
  assert.equal((await db('POST', 'submissions', entry)).status, 401, 'an entry cannot be overwritten');
  assert.equal((await db('POST', 'submissions', entry, await person('stranger', 'viewer'))).status, 403);
  assert.equal((await db('POST', 'submissions', { id: 'sub-x', fields: {} }, null, 'no-such-event')).status, 404);
  assert.equal((await db('DELETE', 'submissions/sub-1')).status, 401);
});
await test('registration staff can set up the captain of a team they approve, and grant no staff role', async () => {
  const user = (await db('POST', 'users', { email: 'cap@example.com', kind: 'team' }, registrarToken)).body.row;
  assert.equal((await db('POST', 'memberships', { id: 'cap', userId: user.id, role: 'teamCaptain', eventId: 'irec-2026', teamId: 't1', status: 'active' }, registrarToken)).status, 200);
  assert.ok((await db('GET', 'memberships', null, registrarToken)).body.some((x) => x.id === 'cap'));
  for (const role of ['rso', 'eventAdmin', 'registration']) assert.equal((await grant(user.id, role, registrarToken)).status, 403);
  captainToken = (await newPassword('cap@example.com', PASS)).body.token;
});
await test('a captain invites; only the invited address can accept, once', async () => {
  const invite = (id, teamId) => db('POST', 'invites', { id, eventId: 'irec-2026', teamId, email: 'mate@example.com', role: 'teamMember', status: 'pending' }, captainToken);
  const { token } = (await invite('i1', 't1')).body.row;
  assert.equal((await invite('i2', 't2')).status, 403);
  assert.equal((await auth('accept-invite', { token }, viewer.token)).status, 403);
  memberToken = (await newPassword('mate@example.com', PASS)).body.token;
  const r = await auth('accept-invite', { token }, memberToken);
  assert.equal(r.status, 200);
  memberRow = r.body.memberships.find((x) => x.teamId === 't1');
  assert.equal((await auth('accept-invite', { token }, memberToken)).status, 404);
});
await test('a join code asks; the captain confirms', async () => {
  const token = (await newPassword('joiner@example.com', PASS)).body.token;
  assert.equal((await auth('join-team', { eventId: 'irec-2026', joinCode: 'nope' }, token)).status, 404);
  assert.equal((await auth('join-team', { eventId: 'irec-2026', joinCode: ' Sample-Comet ' }, token)).body.status, 'pending');
  const row = (await me(token)).body.memberships.find((x) => x.teamId === 't1');
  assert.equal((await db('PATCH', `memberships/${row.id}`, { status: 'active' }, token)).status, 403);
  assert.equal((await db('PATCH', `memberships/${row.id}`, { status: 'active' }, captainToken)).status, 200);
});
await test('members sign their own waiver; nobody signs for them', async () => {
  const sign = (patch, token) => db('PATCH', `memberships/${memberRow.id}`, patch, token);
  assert.equal((await sign({ waiverSignedAt: 'forged' }, captainToken)).status, 403);
  assert.equal((await sign({ waiverSignedAt: 'forged' }, adminToken)).status, 403);
  assert.equal((await sign({ waiverSignedAt: '2026-06-01', role: 'teamCaptain' }, memberToken)).status, 403);
  assert.equal((await sign({ waiverSignedAt: '2026-06-01' }, memberToken)).status, 200);
});
await test('a captain cannot enrol people directly, move them or promote beyond the team', async () => {
  assert.equal((await db('POST', 'memberships', { userId: viewer.user.id, role: 'teamMember', eventId: 'irec-2026', teamId: 't1' }, captainToken)).status, 403);
  for (const patch of [{ teamId: 't2' }, { role: 'rso' }, { role: 'eventAdmin', teamId: 't1' }]) assert.equal((await db('PATCH', `memberships/${memberRow.id}`, patch, captainToken)).status, 403);
  assert.equal((await db('PATCH', `memberships/${memberRow.id}`, { role: 'teamCaptain' }, captainToken)).status, 200);
});
await test('a captain answers a reviewer without being able to rewrite the review', async () => {
  const stored = await m.getEntity(env, 'submissions', 'sub-1');
  const review = { ...stored, targetTeamId: 't1', status: 'changes_requested', changeRequests: [{ id: 'cr', status: 'open', messages: [{ id: 'm1', author: 'reviewer', body: 'Fix it' }] }] };
  assert.equal((await db('POST', 'submissions', review, registrarToken)).status, 200);
  const reply = { ...review, status: 'approved', fields: { teamName: 'Fixed' }, changeRequests: [{ id: 'cr', status: 'resolved', messages: [{ id: 'm1', author: 'reviewer', body: 'All good' }, { id: 'm2', author: 'reviewer', body: 'Done' }] }] };
  assert.equal((await db('POST', 'submissions', reply, captainToken)).status, 200);
  const now = await m.getEntity(env, 'submissions', 'sub-1');
  assert.equal(now.status, 'changes_requested');
  assert.equal(now.fields.teamName, 'Fixed');
  assert.equal(now.changeRequests[0].status, 'open');
  assert.deepEqual(now.changeRequests[0].messages.map((x) => [x.author, x.body]), [['reviewer', 'Fix it'], ['team', 'Done']]);
});
await test('a captain hands in checkpoints for their own team and cannot mark them', async () => {
  const cp = { id: 'cp1', teamId: 't1', checkpointId: 'c1', checkpointKey: 'pr1', status: 'submitted', values: [], scoreValue: 100, reviewedBy: 'me' };
  assert.equal((await db('POST', 'checkpointSubmissions', cp, captainToken)).status, 200);
  const saved = await m.getEntity(env, 'checkpointSubmissions', 'cp1');
  assert.equal(saved.scoreValue, undefined);
  assert.equal(saved.reviewedBy, undefined);
  assert.equal((await db('POST', 'checkpointSubmissions', { ...cp, status: 'passed' }, captainToken)).status, 400);
  assert.equal((await db('POST', 'checkpointSubmissions', { ...cp, id: 'cp2', teamId: 't2' }, captainToken)).status, 403);
  assert.equal((await db('POST', 'checkpointSubmissions', cp)).status, 401);
});

/** A role with a fresh account, for checking one route. */
async function tokenFor(role, n) {
  const user = { id: `route-${n}`, email: `route-${n}@example.com`, active: true, kind: 'org' };
  sqlite.prepare('INSERT INTO users(id,email,kind,active,doc) VALUES(?,?,?,1,?)').run(user.id, user.email, user.kind, JSON.stringify(user));
  await m.upsertMembership(env, { id: `route-mem-${n}`, userId: user.id, role, eventId: 'irec-2026', status: 'active', createdAt: new Date().toISOString() });
  return tokenWith(user);
}
const viewerT = await tokenFor('viewer', 1), adminT = await tokenFor('eventAdmin', 2), padT = await tokenFor('padManager', 3), regT = await tokenFor('registration', 4);
await test('mail goes out from our address only for staff who deal with teams', async () => {
  const mail = { to: ['a@example.com'], subject: 'Hello', text: 'x' };
  const before = outbox.length;
  assert.equal((await call('POST', '/api/email', { body: mail })).status, 401);
  assert.equal((await call('POST', '/api/email', { body: mail, token: viewerT })).status, 403);
  assert.equal((await call('POST', '/api/email/team-code/resend', { body: { team: { validationCode: 'x' }, to: ['a@example.com'] } })).status, 401);
  assert.equal((await call('GET', '/api/email/diagnostic')).status, 401);
  assert.equal(outbox.length, before);
  assert.equal((await call('POST', '/api/email', { body: mail, token: regT })).status, 200);
  assert.equal(outbox.length, before + 1);
});
await test('certificates: anyone can verify, only an event administrator can issue, list, send or revoke', async () => {
  const want = { name: 'A Person', email: 'a@example.com', eventId: 'irec-2026' };
  assert.equal((await call('POST', '/api/certificates/issue', { body: want })).status, 401);
  assert.equal((await call('POST', '/api/certificates/issue', { body: want, token: viewerT })).status, 403);
  const { status, body } = await call('POST', '/api/certificates/issue', { body: want, token: adminT });
  assert.equal(status, 200);
  assert.equal((await call('GET', `/api/certificates/verify?s=${body.serial}`)).body.valid, true);
  assert.equal((await call('GET', '/api/certificates')).status, 401);
  assert.equal((await call('GET', '/api/certificates', { token: adminT })).body.certificates.length, 1);
  for (const action of ['send', 'revoke', 'finalize']) assert.equal((await call('POST', `/api/certificates/${body.serial}/${action}`, { body: {} })).status, 401);
  assert.equal((await call('GET', `/api/certificates/verify?s=${body.serial}`)).body.valid, true);
});
await test('voice commands need a launch-day or broadcast role', async () => {
  assert.equal((await call('GET', '/api/voice-commands')).status, 401);
  assert.equal((await call('POST', '/api/voice-commands')).status, 401);
  assert.equal((await call('GET', '/api/voice-commands', { token: viewerT })).status, 403);
  assert.equal((await call('GET', '/api/voice-commands', { token: padT })).status, 200);
});
await test('an uploaded web page only downloads; photos and logos still show', async () => {
  const put = async (type, bytes) => {
    const res = await m.worker.fetch(new Request('https://test/api/files?name=x&kind=image', { method: 'POST', headers: type ? { 'Content-Type': type } : {}, body: bytes }), env, {});
    return m.worker.fetch(new Request(`https://test${(await res.json()).url}`), env, {});
  };
  const page = await put('text/html', new TextEncoder().encode('<script>1</script>'));
  assert.equal(page.headers.get('content-type'), 'application/octet-stream');
  assert.equal(page.headers.get('content-disposition'), 'attachment');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await put('', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]))).headers.get('content-type'), 'image/png');
  assert.match((await put('image/svg+xml', new TextEncoder().encode('<svg/>'))).headers.get('content-security-policy'), /^sandbox/);
});
await test('a payment notice is believed only when Stripe signed it', async () => {
  const text = JSON.stringify({ type: 'checkout.session.completed', data: { object: { metadata: { eventId: 'irec-2026', teamId: 't1', feeKey: 'entry', amount: '5' } } } });
  const send = (signature) => m.worker.fetch(new Request('https://test/api/payments/webhook', { method: 'POST', headers: signature ? { 'stripe-signature': signature } : {}, body: text }), env, {});
  const t = Math.floor(Date.now() / 1000);
  const sign = (key, at = t) => `t=${at},v1=${createHmac('sha256', key).update(`${at}.${text}`).digest('hex')}`;
  assert.equal((await send(sign('whsec'))).status, 400, 'no secret configured');
  env.STRIPE_WEBHOOK_SECRET = 'whsec';
  for (const bad of [null, sign('other'), sign('whsec', t - 4000)]) assert.equal((await send(bad)).status, 400);
  assert.equal((await send(sign('whsec'))).status, 200);
  delete env.STRIPE_WEBHOOK_SECRET;
});

const liveT = await tokenFor('livestream', 5);
const aired = [];
env.RELAY = { idFromName: () => 'x', get: () => ({ fetch: async (r) => { aired.push(JSON.parse(await r.text()).msg.type); return Response.json({ delivered: 1 }); } }) };
const press = (key, token) => call('GET', `/api/cue?${key ? `key=${key}&` : ''}type=ANIMATE_OUT`, { token });
let buttonKey, buttonId;
await test('a cue needs the livestream role, from a person or from a button key', async () => {
  assert.equal((await press()).status, 401);
  for (const token of [viewerT, padT, regT]) assert.equal((await press(null, token)).status, 403);
  assert.equal((await press(null, liveT)).status, 200);
  assert.equal((await call('POST', '/api/device-keys', { body: { label: 'Desk' } })).status, 401);
  assert.equal((await call('POST', '/api/device-keys', { body: { label: 'Desk' }, token: padT })).status, 403);
  const made = await call('POST', '/api/device-keys', { body: { label: 'Desk' }, token: liveT });
  buttonKey = made.body.key; buttonId = made.body.row.id;
  assert.equal((await press(buttonKey)).status, 200);
  assert.equal((await press(`${buttonKey.slice(0, -1)}${buttonKey.endsWith('A') ? 'B' : 'A'}`)).status, 401);
  assert.equal(aired.length, 2, 'refused cues never reach the relay');
  assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM device_keys').all()).includes(buttonKey), 'only a digest is stored');
  assert.ok(!JSON.stringify((await call('GET', '/api/device-keys', { token: liveT })).body).includes(buttonKey));
});
await test('a button key opens nothing else', async () => {
  for (const [method, path] of [['GET', '/api/auth/me'], ['GET', '/api/device-keys'], ['GET', '/api/voice-commands'], ['GET', '/api/db/users']]) assert.equal((await call(method, path, { token: buttonKey })).status, 401, path);
});
await test('a key stops when its account loses the role, is turned off, or the key is revoked', async () => {
  const role = (status) => sqlite.prepare("UPDATE memberships SET doc=json_set(doc,'$.status',?) WHERE id='route-mem-5'").run(status);
  role('pending'); assert.equal((await press(buttonKey)).status, 403);
  role('active'); assert.equal((await press(buttonKey)).status, 200);
  const on = (v) => sqlite.prepare("UPDATE users SET doc=json_set(doc,'$.active',json(?)) WHERE id='route-5'").run(v);
  on('false'); assert.equal((await press(buttonKey)).status, 401);
  on('true'); assert.equal((await press(buttonKey)).status, 200);
  assert.equal((await call('DELETE', `/api/device-keys/${buttonId}`, { token: adminT })).status, 404, "nobody else's key");
  assert.equal((await call('DELETE', `/api/device-keys/${buttonId}`, { token: liveT })).status, 200);
  assert.equal((await press(buttonKey)).status, 401);
});
await test('the relay lets anyone listen, and only a livestream connection send', async () => {
  const socket = (credential) => { let a = { credential, allowed: false, checkedAt: 0 }; return { got: [], readyState: 1, send(v) { this.got.push(JSON.parse(v)); }, serializeAttachment: (v) => { a = v; }, deserializeAttachment: () => a }; };
  globalThis.WebSocket = { READY_STATE_OPEN: 1 };
  const overlay = socket(null), desk = socket(liveT), pad = socket(padT);
  const relay = new m.CueRelay({ getWebSockets: () => [overlay, desk, pad] }, env);
  const send = (from, type) => relay.webSocketMessage(from, JSON.stringify({ id: '1', msg: { type, payload: { layers: [] } } }));
  await send(overlay, 'CLEAR_OVERLAY'); await send(pad, 'CLEAR_OVERLAY');
  assert.equal(desk.got.length, 0);
  assert.equal(overlay.got[0].denied, 'CLEAR_OVERLAY');
  await Promise.all([send(desk, 'TAKE_GRAPHIC'), send(desk, 'ANIMATE_OUT')]);
  assert.deepEqual(overlay.got.slice(1).map((x) => x.msg.type), ['TAKE_GRAPHIC', 'ANIMATE_OUT'], 'in order');
  await send(overlay, 'GRAPHIC_REPORT');
  assert.equal(desk.got[0].msg.type, 'GRAPHIC_REPORT');
  const before = overlay.got.length;
  await send(desk, 'EVENT_STATE_SYNC');
  assert.equal(overlay.got.length, before, 'whole events never cross the relay');
});

console.log(`${passed} account/auth checks passed; no real emails sent`);
sqlite.close();
