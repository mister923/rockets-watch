/**
 * Accounts in a real browser on the real stack: built SPA + Worker + D1.
 * Emails go to a stand-in on this machine, so a person's whole journey (code,
 * password, invitation) can be followed without sending anything.
 *
 *   node scripts/test-account-browser.mjs [--no-build] [--port 8812] [--shots <folder>]
 *
 * Uses Microsoft Edge, and a throwaway database in the temp folder.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright-core';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const port = Number(arg('port', 8812));
const base = `http://localhost:${port}`;
const dir = mkdtempSync(join(tmpdir(), 'rw-accounts-'));
const shots = resolve(arg('shots', join(dir, 'shots')));
mkdirSync(shots, { recursive: true });
const SECRET = 'local-stack-secret-not-for-deployment';
const EVENT = 'irec-2026';
const ROLES = ['superAdmin', 'eventAdmin', 'rso', 'registration', 'judge', 'safetyReviewer', 'launchOps', 'padManager', 'queueManager', 'livestream', 'viewer'];
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const run = (args) => {
  const r = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${args.join(' ')}\n${r.stdout}${r.stderr}`);
};

// ---- stand-in for the email service ---------------------------------------------
const inbox = [];
let mailWorks = true;
const mail = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c)).on('end', () => {
    if (mailWorks) inbox.push(JSON.parse(body));
    res.writeHead(mailWorks ? 200 : 500).end('{}');
  });
});
await new Promise((r) => mail.listen(0, '127.0.0.1', r));
const lastMail = (to) => inbox.filter((m) => [m.to].flat().includes(to)).at(-1);
const codeFor = (to) => /code is (\d{6})/.exec(lastMail(to)?.text ?? '')?.[1];

// ---- stack ------------------------------------------------------------------------
if (!process.argv.includes('--no-build')) run([join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error']);
run([wrangler, 'd1', 'migrations', 'apply', 'rocket-broadcast', '--local', '--persist-to', dir]);
const now = new Date().toISOString();
const q = (v) => (v == null ? 'NULL' : `'${String(v).replaceAll("'", "''")}'`);
const tokens = {};
const sql = [];
for (const role of ROLES) {
  const user = { id: `usr-${role.toLowerCase()}`, email: `${role.toLowerCase()}@example.com`, displayName: `Sample ${role}`, kind: 'org', active: true, createdAt: now };
  const m = { id: `mem-${role}`, userId: user.id, role, eventId: role === 'superAdmin' ? null : EVENT, status: 'active', createdAt: now };
  sql.push(`INSERT INTO users(id,email,kind,active,doc) VALUES(${q(user.id)},${q(user.email)},'org',1,${q(JSON.stringify(user))});`);
  sql.push(`INSERT INTO memberships(id,userId,eventId,role,doc) VALUES(${q(m.id)},${q(m.userId)},${q(m.eventId)},${q(role)},${q(JSON.stringify(m))});`);
  // The token format from before passwords: people signed in on release day carry these.
  const body = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 30 * 86400 })).toString('base64url');
  tokens[role] = `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
writeFileSync(join(dir, 'accounts.sql'), sql.join('\n'));
run([wrangler, 'd1', 'execute', 'rocket-broadcast', '--local', '--persist-to', dir, '--file', join(dir, 'accounts.sql')]);
const stack = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--persist-to', dir, '--var', `AUTH_SECRET:${SECRET}`, '--var', `RESEND_API_URL:http://127.0.0.1:${mail.address().port}`, '--show-interactive-dev-session=false'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
stack.stdout.on('data', (d) => (log += d));
stack.stderr.on('data', (d) => (log += d));
const stop = () => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(stack.pid), '/T', '/F']);
  else stack.kill();
  mail.close();
};

const request = async (method, path, body, token) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

let browser;
let passed = 0;
const problems = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (err) {
    problems.push(name);
    console.log(`FAIL ${name}\n     ${String(err.message).split('\n').slice(0, 12).join('\n     ')}`);
    let n = 0;
    for (const ctx of browser.contexts()) for (const p of ctx.pages()) await p.screenshot({ path: join(shots, `FAIL-${problems.length}-${++n}.png`) }).catch(() => {});
  }
}

const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const pageErrors = [];
async function visitor(token) {
  const ctx = await browser.newContext({ viewport: LAPTOP });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => pageErrors.push(`${page.url()} ${e.message}`));
  if (token) {
    await page.goto(`${base}/signup`);
    await page.evaluate((t) => localStorage.setItem('rw-auth-token', t), token);
  }
  return page;
}

/** Runs in the page: sideways scrolling, tiny text and low contrast inside our own screens. */
function inspect() {
  const out = [];
  const scope = document.querySelector('.acct-page, .staff') ?? document.querySelector('.acct-menu-pop');
  if (!scope) return ['no account screen on the page'];
  const edge = scope.getBoundingClientRect();
  if (scope.matches('.acct-menu-pop') && !scope.contains(document.elementFromPoint(edge.left + 10, edge.bottom - 10))) out.push('the menu is cut off');
  if (scope.scrollWidth > scope.clientWidth + 1) out.push(`scrolls sideways (${scope.scrollWidth} > ${scope.clientWidth})`);
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = c; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); layers.push(c); if (c[3] === 1) break; }
    return layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255]);
  };
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const el of scope.querySelectorAll('*')) {
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
    const box = el.getBoundingClientRect();
    if (!text || !box.width || el.closest(':disabled, option')) continue;
    const style = getComputedStyle(el);
    if (parseFloat(style.fontSize) < 12) out.push(`${style.fontSize} text: ${text.slice(0, 30)}`);
    const bg = behind(el);
    const [a, b] = [lum(over(rgba(style.color), bg)), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < 4.5) out.push(`contrast ${ratio.toFixed(2)}: ${text.slice(0, 30)}`);
    if (box.right > innerWidth + 1) out.push(`runs off the right: ${text.slice(0, 30)}`);
  }
  return [...new Set(out)];
}
/** Screenshot at both sizes. What `inspect` finds is collected, so one finding does not stop a journey. */
const layout = [];
async function look(page, name) {
  for (const [size, viewport] of [['1366', LAPTOP], ['390', PHONE]]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(shots, `${name}-${size}.png`) });
    const found = await page.evaluate(inspect);
    if (found.length) layout.push(`${name} at ${size}px: ${found.slice(0, 4).join('; ')}${found.length > 4 ? `; and ${found.length - 4} more` : ''}`);
  }
  await page.setViewportSize(LAPTOP);
}

const email = (page) => page.getByLabel('Email', { exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name }).first().waitFor();
const gateGone = (page) => page.waitForFunction(() => document.getElementById('root')?.childElementCount && !document.querySelector('.acct-page'));
async function typeCode(page, address, password) {
  await heading(page, 'Check your email');
  await page.getByLabel('Code from the email').fill(codeFor(address));
  await page.getByLabel('Choose a password').fill(password);
  await page.keyboard.press('Enter');
}
async function signIn(page, address, password) {
  await email(page).fill(address);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.keyboard.press('Enter');
}
async function signUp(as, address, name, password) {
  const page = await visitor();
  await page.goto(`${base}/signup?as=${as}`);
  await page.getByLabel('Your name').fill(name);
  await email(page).fill(address);
  await page.keyboard.press('Enter');
  await typeCode(page, address, password);
  await page.getByText(`You are signed in as ${name}`).waitFor();
  return page;
}
const PASSWORD = 'orbit lantern 42';
const NEW_PASSWORD = 'meadow copper 77';

try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/db/events`).then((r) => r.ok, () => false)) break;
    if (i > 120) throw new Error(`the stack did not start\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const current = await (await fetch(`${base}/api/db/state?event=${EVENT}`, { headers: { Authorization: `Bearer ${tokens.superAdmin}` } })).json();
  const teams = [['One', 'sample-comet', '101'], ['Two', 'amber-arrow', '102']].map(([n, joinCode, teamNumber]) => ({ id: `t-${teamNumber}`, teamNumber, teamName: `Team ${n}`, universityName: 'Sample University', joinCode }));
  const version = current?.version ?? 1;
  const seeded = await fetch(`${base}/api/db/state?event=${EVENT}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.superAdmin}`, 'If-Match': String(version) }, body: JSON.stringify({ ...current, eventId: EVENT, version: version + 1, meta: { ...(current?.meta ?? {}), name: 'IREC 2026' }, teams }) });
  assert.equal(seeded.status, 200, await seeded.text());
  // `wrangler dev` answers as the production host, so links the Worker writes (invitations) point at the
  // live site. This browser can resolve nothing but this machine (and the web fonts), whatever a page or a test asks for.
  browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com'] });
  await test('this browser cannot reach the live site', async () => {
    const page = await visitor();
    // Any outside address proves the rule; naming the live one would reach it if the rule ever broke.
    await assert.rejects(page.goto('https://example.com/'), /ERR_NAME_NOT_RESOLVED/);
    await page.context().close();
  });
  if (problems.length) throw new Error('refusing to continue without that block');

  // ---- somebody staff already added, on release day -------------------------------
  const ops = await visitor();
  await test('a staff page asks for sign-in and says which page it is for', async () => {
    await ops.goto(`${base}/salvo`);
    await ops.getByText('Sign in to open Salvo Board.').waitFor();
    await look(ops, 'signin');
  });
  await test('no password yet: the message is the same as for an unknown address', async () => {
    await signIn(ops, 'launchops@example.com', 'whatever it was');
    const text = await ops.locator('.acct-field-error').innerText();
    await look(ops, 'signin-wrong-password');
    await ops.reload();
    await signIn(ops, 'nobody-at-all@example.com', 'whatever it was');
    assert.equal(await ops.locator('.acct-field-error').innerText(), text);
  });
  await test('an emailed code and a new password, with each mistake explained in place', async () => {
    await email(ops).fill('launchops@example.com');
    await button(ops, 'Email me a code').click();
    await heading(ops, 'Check your email');
    assert.equal(await ops.evaluate(() => document.activeElement?.getAttribute('autocomplete')), 'one-time-code');
    await look(ops, 'code');
    const real = codeFor('launchops@example.com');
    await ops.getByLabel('Code from the email').fill(real === '000000' ? '111111' : '000000');
    await ops.getByLabel('Choose a password').fill(PASSWORD);
    await ops.keyboard.press('Enter');
    await ops.getByText('That code is not right').waitFor();
    await ops.getByLabel('Code from the email').fill(real);
    await ops.getByLabel('Choose a password').fill('short');
    await ops.keyboard.press('Enter');
    await ops.locator('.acct-field-error').waitFor();
    await look(ops, 'code-weak-password');
    await ops.getByLabel('Choose a password').fill(PASSWORD);
    await button(ops, 'Show password').click();
    assert.equal(await ops.getByLabel('Choose a password').getAttribute('type'), 'text');
    await button(ops, 'Save password and sign in').click();
    await gateGone(ops);
    assert.equal(new URL(ops.url()).pathname, '/salvo');
  });
  await test('from then on: email, password, Enter, and on to the page they wanted', async () => {
    const page = await visitor();
    await page.goto(`${base}/login?next=${encodeURIComponent('/input?tab=teams')}`);
    await signIn(page, 'launchops@example.com', PASSWORD);
    await page.waitForURL('**/input?tab=teams');
    await page.reload();
    await gateGone(page);
    await page.context().close();
  });
  await test('a crafted link cannot send somebody to another site', async () => {
    const page = await visitor(tokens.viewer);
    for (const next of ['//evil.example', 'https://evil.example/x', '/\\evil.example', 'javascript:alert(1)']) {
      await page.goto(`${base}/login?next=${encodeURIComponent(next)}`);
      await page.waitForURL((u) => u.pathname !== '/login');
      assert.equal(new URL(page.url()).origin, new URL(base).origin, next);
    }
    await page.context().close();
  });

  // ---- signed in since before the release ---------------------------------------------
  await test('a session from before the release keeps working and is offered a password', async () => {
    const page = await visitor(tokens.rso);
    await page.goto(`${base}/account`);
    await heading(page, 'Choose a password');
    await look(page, 'account-no-password');
    await button(page, 'Choose a password').click();
    await button(page, 'Email me a code').click();
    await typeCode(page, 'rso@example.com', PASSWORD);
    await heading(page, 'Change password');
    await look(page, 'account');
    await page.context().close();
  });
  await test('changing the password signs other devices out and keeps this one in', async () => {
    const here = await visitor();
    const there = await visitor();
    for (const p of [here, there]) {
      await p.goto(`${base}/login?next=/account`);
      await signIn(p, 'rso@example.com', PASSWORD);
      await heading(p, 'Change password');
    }
    await here.getByLabel('Current password').fill('not this one');
    await here.getByLabel('New password').fill(NEW_PASSWORD);
    await here.keyboard.press('Enter');
    await here.locator('.acct-field-error').waitFor();
    await here.getByLabel('Current password').fill(PASSWORD);
    await here.keyboard.press('Enter');
    await here.getByText('Password changed.').waitFor();
    await here.reload();
    await heading(here, 'Your account');
    await there.reload();
    await there.getByText('You have been signed out.').waitFor();
    await look(there, 'signed-out');
    await button(here, 'Sign out everywhere').click();
    await email(here).waitFor();
    await here.context().close();
    await there.context().close();
  });

  // ---- pages by role ----------------------------------------------------------------------
  await test('every page opens for the roles that need it and explains itself to the others', async () => {
    const graphics = ['superAdmin', 'eventAdmin', 'livestream'];
    const admins = ['superAdmin', 'eventAdmin'];
    const expected = {
      '/input': ROLES, '/salvo': ROLES, '/freq': ROLES, '/dev-preview': ROLES, '/overlay': ROLES,
      '/controller': graphics, '/control': graphics, '/companion': graphics,
      '/certificate': admins, '/judge': [...admins, 'judge'],
      '/manage': [...admins, 'registration', 'safetyReviewer', 'rso'],
      '/field-voice': [...admins, 'rso', 'launchOps', 'padManager', 'queueManager', 'livestream', 'safetyReviewer'],
    };
    const wrong = [];
    for (const role of ROLES) {
      const password = { rso: NEW_PASSWORD, launchOps: PASSWORD }[role];
      const token = password ? (await request('POST', '/api/auth/login', { email: `${role.toLowerCase()}@example.com`, password })).body.token : tokens[role];
      const page = await visitor(token);
      for (const [path, roles] of Object.entries(expected)) {
        await page.goto(base + path, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.getElementById('root')?.childElementCount && !document.querySelector('.acct-page[aria-busy]'));
        await page.waitForTimeout(300);
        const refused = (await page.getByRole('heading', { name: 'You need a different role' }).count()) > 0;
        if (!refused && (await page.locator('.acct-page').count())) wrong.push(`${role} ${path} asked to sign in`);
        else if (refused === roles.includes(role)) wrong.push(`${role} ${path} ${refused ? 'refused' : 'opened'}`);
      }
      if (role === 'viewer') {
        await page.goto(`${base}/controller`);
        await heading(page, 'You need a different role');
        await look(page, 'no-access');
      }
      await page.context().close();
    }
    assert.deepEqual(wrong, []);
  });

  // ---- OBS ---------------------------------------------------------------------------------
  const KEY = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';
  await test('the OBS address still opens the overlay unattended, and opens nothing else', async () => {
    const obs = await visitor();
    await obs.goto(`${base}/overlay?gate=${KEY}`);
    await gateGone(obs);
    await obs.goto(`${base}/overlay`); // remembered
    await gateGone(obs);
    await obs.goto(`${base}/controller?gate=${KEY}`);
    await obs.getByText('now opens with your own account').waitFor();
    await look(obs, 'signin-was-display-code');
    await obs.context().close();
    const stranger = await visitor();
    await stranger.goto(`${base}/overlay`);
    await stranger.getByLabel('Display code', { exact: true }).fill('guess');
    await stranger.keyboard.press('Enter');
    await stranger.getByText('That display code is not right.').waitFor();
    await look(stranger, 'overlay-locked');
    await stranger.context().close();
  });

  // ---- staff console -------------------------------------------------------------------------
  const admin = await visitor(tokens.superAdmin);
  const staffRow = (name) => admin.locator('.staff-list > li', { hasText: name });
  await test('an administrator adds somebody by email, who signs in from the invitation', async () => {
    await admin.goto(`${base}/manage?section=staff`);
    await heading(admin, 'Add someone');
    await look(admin, 'staff');
    await email(admin).fill('Newbie@Example.com');
    await admin.getByLabel('Name (optional)').fill('Nia Newbie');
    await admin.getByLabel('Role', { exact: true }).selectOption('queueManager');
    await button(admin, 'Add and send invitation').click();
    await admin.getByText('Nia Newbie is now').waitFor();
    await look(admin, 'staff-added');
    const link = new URL(/https?:\/\/\S+\/login\?\S+/.exec(lastMail('newbie@example.com').text)[0]);
    const page = await visitor();
    await page.goto(base + link.pathname + link.search);
    await heading(page, 'Welcome');
    assert.equal(await email(page).inputValue(), 'newbie@example.com');
    await look(page, 'invited');
    await button(page, 'Email me a code').click();
    await typeCode(page, 'newbie@example.com', PASSWORD);
    await page.waitForURL('**/salvo');
    await page.context().close();
    await admin.reload();
    await staffRow('Nia Newbie').getByText('Last signed in').waitFor();
  });
  await test('if the invitation cannot be sent the link can be copied, and it can be sent again', async () => {
    mailWorks = false;
    await staffRow('Sample judge').getByRole('button', { name: 'Send invitation' }).click();
    await button(admin, 'Copy sign-in link').waitFor();
    mailWorks = true;
    await staffRow('Sample judge').getByRole('button', { name: /end invitation/ }).click();
    await admin.getByText('Invitation sent to judge@example.com').waitFor();
  });
  await test('roles come and go, with undo, and the last administrator cannot go', async () => {
    await admin.getByLabel('Add a role to Nia Newbie').selectOption('padManager');
    await admin.getByText('now has the').waitFor();
    await staffRow('Nia Newbie').getByRole('button', { name: /Remove Pad/ }).click();
    await button(admin, 'Undo').click();
    await admin.getByText('now has the').waitFor();
    assert.equal(await staffRow('(you)').locator('.staff-chip button').count(), 0);
    const last = await request('DELETE', `/api/db/memberships/mem-superAdmin?event=${EVENT}`, undefined, tokens.superAdmin);
    assert.ok(last.status >= 400, 'the server refuses as well');
  });
  await test('turning an account off ends its session; turning it on does not bring that back', async () => {
    const page = await visitor();
    await page.goto(`${base}/login?next=/salvo`);
    await signIn(page, 'newbie@example.com', PASSWORD);
    await page.waitForURL('**/salvo');
    await staffRow('Nia Newbie').getByRole('button', { name: 'Turn account off' }).click();
    await look(admin, 'staff-turn-off');
    await staffRow('Nia Newbie').getByRole('button', { name: 'Turn off', exact: true }).click();
    await admin.getByText('has been signed out and cannot sign in').waitFor();
    await page.reload();
    await page.getByText('You have been signed out.').waitFor();
    await signIn(page, 'newbie@example.com', PASSWORD);
    await page.locator('.acct-notice.error, .acct-field-error').first().waitFor();
    await look(page, 'turned-off');
    await staffRow('Nia Newbie').getByRole('button', { name: 'Turn account on' }).click();
    await admin.getByText('can sign in again').waitFor();
    await page.reload();
    await email(page).waitFor();
    await page.context().close();
  });
  await test('an event administrator sees no platform powers; registration staff see no accounts', async () => {
    const page = await visitor(tokens.eventAdmin);
    await page.goto(`${base}/manage?section=staff`);
    await page.locator('.staff-list > li').first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Turn account off' }).count(), 0);
    assert.equal(await page.locator('#staff-role option[value=superAdmin]').count(), 0);
    await page.context().close();
    const reg = await visitor(tokens.registration);
    await reg.goto(`${base}/manage?section=staff`);
    await reg.getByRole('button', { name: 'Submissions' }).waitFor();
    for (const name of ['Staff & roles', 'Launch routes', 'Awards']) assert.equal(await reg.getByRole('button', { name }).count(), 0, name);
    await reg.screenshot({ path: join(shots, 'registration-sections-1366.png') });
    await reg.context().close();
  });
  await test('viewing as somebody else shows their screen and saves nothing', async () => {
    await admin.getByRole('button', { name: 'View as…' }).click();
    await admin.getByLabel('Search users').fill('Sample judge');
    await admin.locator('.va-opt').first().click();
    await admin.getByText('look only').waitFor();
    const status = await admin.evaluate(() => fetch('/api/db/scoreSheets?event=irec-2026', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status));
    assert.equal(status, 403);
    await admin.screenshot({ path: join(shots, 'view-as-1366.png') });
    await button(admin, 'Exit view-as').click();
  });

  // ---- sign-up ------------------------------------------------------------------------------
  await test('a judge signs up, waits, is approved in the staff console, and gets in', async () => {
    const start = await visitor();
    await start.goto(`${base}/signup`);
    await heading(start, 'What brings you here?');
    await look(start, 'signup');
    await start.getByRole('button', { name: /Judge or volunteer/ }).click();
    await look(start, 'signup-form');
    await start.context().close();
    const judge = await signUp('judge', 'ada@example.com', 'Ada Judge', PASSWORD);
    await button(judge, 'Ask to be a judge').click();
    await judge.getByText('Your request is in').waitFor();
    await look(judge, 'signup-judge-waiting');
    await judge.goto(`${base}/judge`);
    await heading(judge, 'Waiting for approval');
    await look(judge, 'waiting');
    await admin.goto(`${base}/manage?section=staff`);
    await heading(admin, 'Waiting for you');
    await look(admin, 'staff-waiting');
    await admin.locator('.staff-waiting li', { hasText: 'Ada Judge' }).getByRole('button', { name: 'Approve' }).click();
    await admin.getByText('Ada Judge now has the').waitFor();
    await button(judge, 'Check again').click();
    await gateGone(judge);
    await judge.context().close();
  });
  await test('a member joins a team with its code', async () => {
    const page = await signUp('member', 'mo@example.com', 'Mo Member', PASSWORD);
    await page.getByLabel('Team join code').fill('wrong-code');
    await page.keyboard.press('Enter');
    await page.locator('.acct-field-error').waitFor();
    await look(page, 'signup-member');
    await page.getByLabel('Team join code').fill('sample-comet');
    await page.keyboard.press('Enter');
    await page.getByText('We have asked Team One').waitFor();
    await page.context().close();
  });
  await test('a manager registers a team, registration staff approve it, and they are its captain', async () => {
    const page = await signUp('manager', 'cap@example.com', 'Cam Captain', PASSWORD);
    let said = '';
    page.on('dialog', (d) => { said = d.message(); void d.accept(); });
    await look(page, 'signup-manager');
    await page.getByRole('link', { name: 'Open the team portal' }).click();
    await button(page, 'Submit / claim a team').click();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'badge.png', mimeType: 'image/png', buffer: png });
    await page.getByLabel('Team name *').fill('Team Three');
    await page.locator('.portal-contacts input[type=email]').first().fill('cap@example.com');
    await page.getByRole('button', { name: /2 · Rocket info/ }).click();
    const ork = zipSync({ 'rocket.ork': strToU8('<?xml version="1.0"?><openrocket version="1.9"><rocket><name>Three</name><subcomponents><stage><name>Sustainer</name><subcomponents><bodytube><name>Body</name><length>1.0</length><radius>0.05</radius></bodytube></subcomponents></stage></subcomponents></rocket></openrocket>') });
    await page.locator('input[type=file][accept*=ork]').first().setInputFiles({ name: 'three.ork', mimeType: 'application/octet-stream', buffer: Buffer.from(ork) });
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: /3 · Review/ }).click();
    await page.locator('.portal-btn.primary.big').click();
    await page.getByText('Submit another team').waitFor().catch((e) => { throw new Error(`the form said: ${said}\n${e.message}`); });
    const reg = await visitor(tokens.registration);
    reg.on('dialog', (d) => void d.accept());
    await reg.goto(`${base}/manage?section=submissions`);
    await reg.getByText('Team Three').first().waitFor();
    await reg.screenshot({ path: join(shots, 'registration-review-1366.png') });
    await button(reg, 'Review').click();
    await button(reg, 'Approve').click();
    await reg.waitForTimeout(2500);
    await reg.screenshot({ path: join(shots, 'registration-approved-1366.png') });
    await reg.context().close();
    await page.goto(`${base}/team-portal`);
    await page.locator('.portal-topbar-team', { hasText: 'Team Three' }).getByText('Captain').waitFor();
    await page.context().close();
  });
  await test('the team portal’s own sign-in form leads to the new one and back', async () => {
    const page = await visitor();
    await page.goto(`${base}/team-portal?tab=manage`);
    await page.locator('input[type=email]').fill('mo@example.com');
    await button(page, 'Send code').click();
    await page.waitForURL('**/login?**');
    assert.equal(await email(page).inputValue(), 'mo@example.com');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForURL('**/team-portal?tab=manage');
    await page.getByText('Waiting for confirmation').waitFor();
    await page.context().close();
  });

  // ---- everyday things ------------------------------------------------------------------------
  await test('a lost connection does not sign anybody out', async () => {
    const page = await visitor(tokens.queueManager);
    await page.goto(`${base}/account`);
    await heading(page, 'Your account');
    await page.route('**/api/auth/me', (r) => r.abort());
    await page.reload();
    await heading(page, 'Your account');
    await page.context().close();
  });
  await test('the account menu, and signing out in one tab signs out the other', async () => {
    const page = await visitor(tokens.livestream);
    await page.goto(base);
    await page.getByRole('button', { name: /Sample livestream/ }).click();
    await look(page, 'home-menu');
    const other = await page.context().newPage();
    await other.goto(`${base}/account`);
    await button(other, 'Sign out').click();
    await page.locator('.landing-page').getByRole('link', { name: 'Sign in' }).waitFor();
    await page.context().close();
  });
  await test('the other theme', async () => {
    const page = await visitor(tokens.superAdmin);
    const flip = async () => {
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    };
    for (const [path, name] of [['/account', 'account-other-theme'], ['/manage?section=staff', 'staff-other-theme']]) {
      await page.goto(base + path);
      await page.locator('.acct-panel').first().waitFor();
      await flip();
      await look(page, name);
    }
    await page.evaluate(() => localStorage.removeItem('rw-auth-token'));
    await page.goto(`${base}/login`);
    await button(page, 'Sign in').click();
    await page.locator('.acct-field-error').waitFor();
    await flip();
    await look(page, 'signin-other-theme');
    await page.context().close();
  });
  await test('password sign-in is quick enough on the Worker runtime', async () => {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      assert.equal((await request('POST', '/api/auth/login', { email: 'mo@example.com', password: PASSWORD })).status, 200);
      times.push(Math.round(performance.now() - t));
    }
    console.log(`     ${times.join(', ')} ms`);
    assert.ok(Math.max(...times) < 2000);
  });
  await test('readable on every screen: nothing cut off, 12px or larger, AA contrast', async () => assert.equal(layout.join('\n'), ''));
  await test('no page threw an error along the way', async () => assert.deepEqual([...new Set(pageErrors)], []));
} catch (err) {
  problems.push('setup');
  console.error(err);
} finally {
  await browser?.close();
  stop();
  if (problems.length) writeFileSync(join(shots, 'worker.log'), log);
}
console.log(`${passed} browser checks passed, ${problems.length} failed. Screenshots: ${shots}`);
try {
  if (!shots.startsWith(dir)) rmSync(dir, { recursive: true, force: true });
} catch {
  // still locked by the runtime; it is in the temp folder
}
process.exit(problems.length ? 1 : 0);
