/**
 * Sync in a real browser against the real local stack.
 *
 *   node scripts/dev-stack.mjs --port 8811 --state <event-state.json>
 *   node scripts/test-event-browser.mjs [http://localhost:8811] [.stack/tokens.json]
 *
 * It edits the stack's event, so never point it at a server that matters.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base = 'http://localhost:8811', tokenFile = '.stack/tokens.json'] = process.argv.slice(2);
assert.match(new URL(base).hostname, /^(localhost|127\.0\.0\.1)$/, 'local stacks only');
const tokens = JSON.parse(readFileSync(tokenFile, 'utf8'));
const EV = 'irec-2026';
const CAT = 'select[aria-label^="Competition category, "]';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const contexts = [];
const pageErrors = [];
let failed = 0;

const api = async (path, role = 'superAdmin', init = {}) => (await fetch(`${base}/api/db/${path}${path.includes('?') ? '&' : '?'}event=${EV}`, { ...init, headers: { ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}), 'Content-Type': 'application/json' } })).json();
const patch = (role, ops) => api('state', role, { method: 'PATCH', body: JSON.stringify({ ops }) });
const team = (id) => api(`teams/${id}`);
async function until(what, check, ms = 12_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function operator(role, path = '/salvo?ws=0', { as } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  contexts.push(context);
  if (role) await context.addInitScript((t) => { if (!sessionStorage.getItem('signed-in')) { sessionStorage.setItem('signed-in', '1'); localStorage.setItem('rw-auth-token', t); } }, tokens[role]);
  // Show the controls of another role while the server still sees the real one.
  if (as) await context.route('**/api/auth/me', async (route) => {
    const res = await route.fetch(); const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, memberships: body.memberships.map((m) => ({ ...m, role: as })) } });
  });
  const page = await open(context, path);
  return { context, page };
}
async function open(context, path = '/salvo?ws=0') {
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(base + path);
  if (path.startsWith('/salvo')) await page.locator(CAT).first().waitFor({ timeout: 30_000 });
  return page;
}
const teams = (await api('state')).teams;
const name = (id) => teams.find((t) => t.id === id).teamName;
/** The picker on a card in the first column. */
const category = (page, id) => page.getByLabel(`Competition category, ${name(id)}`, { exact: true });
/** Choose a category other than the current one, and return it. */
async function change(page, id) {
  const select = category(page, id);
  const next = await select.evaluate((el) => [...el.options].map((o) => o.value).filter((v) => v && !v.includes(':') && v !== el.value)[0]); // COTS splits into (s) and (h), so its value is not the stored category
  await select.selectOption(next);
  return next;
}
const outbox = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rw-outbox:')).length);
const alertText = async (page) => (await page.locator('[role=alert], .event-wait').allTextContents())[0] ?? '';
async function test(what, run) {
  try { await run(); console.log(`PASS ${what}`); } catch (error) { failed++; console.log(`FAIL ${what}\n     ${String(error.message).split('\n').slice(0, 6).join('\n     ')}`); }
}

// Only teams whose name is unique and that the board lists can be picked by label.
const a = await operator('rso'); const b = await operator('superAdmin');
const listed = await a.page.locator(CAT).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label').replace('Competition category, ', '')));
const ids = teams.filter((t) => listed.filter((n) => n === t.teamName).length === 1).map((t) => t.id);
assert.ok(ids.length >= 12, 'enough teams on the board');
const [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12] = ids;

await test('two operators edit at the same moment and both edits survive everywhere', async () => {
  const [x, y] = await Promise.all([change(a.page, T1), change(b.page, T2)]);
  await until('both on the server', async () => (await team(T1)).category === x && (await team(T2)).category === y);
  await until('both screens', async () => (await category(a.page, T2).inputValue()) === y && (await category(b.page, T1).inputValue()) === x);
  assert.equal(await outbox(a.page), 0); assert.equal(await alertText(a.page), '');
});
await test('two operators edit different fields of one team at once', async () => {
  const [x] = await Promise.all([change(a.page, T3), patch('superAdmin', [{ e: 'teams', id: T3, p: ['funFact'], v: 'Browser test' }])]);
  await until('both fields', async () => { const t = await team(T3); return t.category === x && t.funFact === 'Browser test'; });
});
await test('an edit followed at once by closing the page is kept', async () => {
  for (let i = 0; i < 3; i++) {
    const { context, page } = await operator('rso');
    const x = await change(page, T4);
    await page.close();
    const again = await open(context);
    await until('the edit after reopening', async () => (await category(again, T4).inputValue()) === x);
    await until('the edit on the server', async () => (await team(T4)).category === x);
    await until('an empty outbox', async () => (await outbox(again)) === 0);
  }
});
await test('an edit made while the server is unreachable, then closed, is sent on the next visit', async () => {
  const { context, page } = await operator('rso');
  await context.route('**/api/db/**', (route) => route.abort());
  const x = await change(page, T5);
  await page.close();
  assert.notEqual((await team(T5)).category, x);
  await context.unroute('**/api/db/**');
  const again = await open(context);
  await until('the edit on the server', async () => (await team(T5)).category === x);
  await until('an empty outbox', async () => (await outbox(again)) === 0);
});
await test('offline edits are kept, announced, and sent on reconnecting, on top of what others did', async () => {
  await a.context.setOffline(true);
  const x = await change(a.page, T6);
  await until('an explanation', async () => /1 change kept on this device/.test(await alertText(a.page)));
  const y = await change(b.page, T7);
  await until('the other edit', async () => (await team(T7)).category === y);
  assert.notEqual((await team(T6)).category, x);
  await a.context.setOffline(false);
  await until('the offline edit on the server', async () => (await team(T6)).category === x);
  await until('the other edit on screen', async () => (await category(a.page, T7).inputValue()) === y);
  await until('no message', async () => (await alertText(a.page)) === '');
});
await test('undo reverts only my own edit, after somebody else changed something', async () => {
  const before = (await team(T8)).category;
  const x = await change(a.page, T8);
  await until('my edit saved', async () => (await team(T8)).category === x);
  const y = await change(b.page, T9);
  await until('their edit here', async () => (await category(a.page, T9).inputValue()) === y);
  await a.page.getByRole('button', { name: 'UNDO', exact: true }).click();
  await until('my edit undone', async () => (await team(T8)).category === before);
  assert.equal((await team(T9)).category, y);
  await a.page.getByRole('button', { name: 'REDO', exact: true }).click();
  await until('my edit redone', async () => (await team(T8)).category === x);
  await until('the redone value on the other screen', async () => (await category(b.page, T8).inputValue()) === x);
  const z = await change(b.page, T8);
  await until('their newer value here', async () => (await category(a.page, T8).inputValue()) === z);
  await a.page.getByRole('button', { name: 'UNDO', exact: true }).click();
  await until('an explanation', async () => /Cannot undo/.test(await alertText(a.page)));
  assert.equal((await team(T8)).category, z);
});
await test('a practice edit followed at once by a reload is kept, and never reaches the live event', async () => {
  const { page } = await operator('rso', '/salvo?ws=0&practice=1');
  const live = (await api('state')).version;
  for (let i = 0; i < 3; i++) {
    const x = await change(page, T10);
    await page.reload();
    await page.locator(CAT).first().waitFor();
    assert.equal(await category(page, T10).inputValue(), x);
  }
  for (let i = 0; i < 230; i++) await change(page, T11);
  const last = await category(page, T11).inputValue();
  await page.reload(); await page.locator(CAT).first().waitFor();
  assert.equal(await category(page, T11).inputValue(), last);
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rw-practice:')).length);
  assert.ok(kept < 200, `${kept} practice entries left unfolded`);
  assert.equal((await api('state')).version, live);
});
await test('a viewer can add a note', async () => {
  const { page } = await operator('viewer');
  await page.locator('.sv-team', { hasText: name(T1) }).first().click();
  const text = `Viewer note ${Date.now()}`;
  await page.getByLabel('Add note').fill(text);
  await page.getByRole('button', { name: 'ADD NOTE' }).click();
  const id = await until('the note on the server', async () => (await api('state')).teams.find((t) => t.notes?.some((n) => n.text === text))?.id);
  assert.ok(id); assert.equal(await alertText(page), ''); assert.equal(await outbox(page), 0);
});
await test('a viewer who tries to change a pad or a team is refused, told so, and not blocked', async () => {
  const { page } = await operator('viewer', '/salvo?ws=0', { as: 'rso' });
  const pad = (await api('state')).pads.find((p) => !p.currentTeamId && p.status === 'open' && !p.outOfService);
  await page.getByRole('button', { name: `${pad.label}, no team`, exact: true }).first().click();
  await until('the refusal', async () => /Not saved: Your role cannot change pads \(Pad .+\)\. That change was undone\./.test(await alertText(page)));
  const before = await category(page, T12).inputValue();
  await change(page, T12);
  await until('the old value back', async () => (await category(page, T12).inputValue()) === before);
  assert.match(await alertText(page), /Your role cannot change team details/);
  assert.equal(await outbox(page), 0);
  assert.ok(!(await api(`pads/${pad.id}`)).outOfService);
});
await test('two tabs of one browser share an outbox without losing anything', async () => {
  const second = await open(a.context);
  await a.context.route('**/api/db/**', (route) => route.abort());
  const [x, y] = [await change(a.page, T1), await change(second, T2)];
  await a.context.unroute('**/api/db/**');
  await until('both edits', async () => (await team(T1)).category === x && (await team(T2)).category === y, 40_000);
  await until('an empty outbox', async () => (await outbox(second)) === 0);
  await second.close();
});
await test('an unsent edit survives a full localStorage', async () => {
  const { context, page } = await operator('rso');
  await context.route('**/api/db/**', (route) => route.abort());
  await page.evaluate(() => { for (let size = 1 << 20, i = 0; size > 0; i++) { try { localStorage.setItem(`filler${i}`, 'x'.repeat(size)); } catch { size >>= 1; } } });
  const x = await change(page, T4);
  await page.waitForTimeout(500);
  assert.equal(await outbox(page), 0, 'localStorage had no room');
  await page.close();
  await context.unroute('**/api/db/**');
  await open(context);
  await until('the edit on the server', async () => (await team(T4)).category === x);
});
await test('unsent edits wait for the person who made them', async () => {
  const { context, page } = await operator('rso');
  await context.route('**/api/db/**', (route) => route.abort());
  const x = await change(page, T5);
  await page.evaluate((t) => localStorage.setItem('rw-auth-token', t), tokens.superAdmin);
  await page.reload({ waitUntil: 'commit' });
  await context.unroute('**/api/db/**');
  await until('the notice', async () => /1 change made by another account on this device/.test(await alertText(page)));
  assert.notEqual((await team(T5)).category, x);
  await page.evaluate((t) => localStorage.setItem('rw-auth-token', t), tokens.rso);
  await until('the edit on the server', async () => (await team(T5)).category === x);
  await until('no notice', async () => (await alertText(page)) === '');
});
await test('an expired sign-in keeps edits until the next sign-in', async () => {
  const { page } = await operator('rso');
  await page.evaluate((t) => localStorage.setItem('rw-auth-token', `${t}x`), tokens.rso);
  await page.waitForTimeout(3500);
  const pad = (await api('state')).pads.find((p) => !p.currentTeamId && p.status === 'open' && !p.outOfService);
  await page.getByRole('button', { name: `${pad.label}, no team`, exact: true }).first().click();
  await until('the explanation', async () => /Your sign-in has expired/.test(await alertText(page)));
  assert.ok(!(await api(`pads/${pad.id}`)).outOfService);
  await page.evaluate((t) => localStorage.setItem('rw-auth-token', t), tokens.rso);
  await until('the edit on the server', async () => (await api(`pads/${pad.id}`)).outOfService === true);
});
await test('signing in and out changes what is held, without a reload', async () => {
  const { page } = await operator(null, '/spectator');
  const held = () => page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('rw-event-data', 1); q.onsuccess = () => r(q.result); });
    const copy = await new Promise((r) => { const q = db.transaction('copies').objectStore('copies').get('live/irec-2026'); q.onsuccess = () => r(q.result); });
    db.close();
    return copy && { scope: copy.scope, contacts: copy.state.teams.filter((t) => t.contact).length };
  });
  const anonymous = await until('a saved public copy', held);
  assert.deepEqual(anonymous, { scope: 'public', contacts: 0 });
  await page.evaluate((t) => localStorage.setItem('rw-auth-token', t), tokens.rso);
  const signedIn = await until('the staff copy', async () => { const h = await held(); return h?.scope === 'staff' && h; }, 70_000);
  assert.ok(signedIn.contacts > 0);
  await page.evaluate(() => localStorage.removeItem('rw-auth-token'));
  await until('the staff copy gone', async () => (await held())?.scope !== 'staff');
});
await test('with no server and no saved copy nothing is invented; with a saved copy it is shown and labelled', async () => {
  const fresh = await browser.newContext(); contexts.push(fresh);
  await fresh.addInitScript((t) => localStorage.setItem('rw-auth-token', t), tokens.rso);
  await fresh.route('**/api/db/**', (route) => route.abort());
  const page = await fresh.newPage(); await page.goto(`${base}/salvo?ws=0`);
  await until('an explanation', async () => /server cannot be reached/.test(await alertText(page)));
  assert.equal(await page.locator(CAT).count(), 0);
  await fresh.unroute('**/api/db/**');
  await page.locator(CAT).first().waitFor({ timeout: 40_000 });
  await until('a saved copy', () => page.evaluate(() => new Promise((r) => { const q = indexedDB.open('rw-event-data', 1); q.onsuccess = () => { const g = q.result.transaction('copies').objectStore('copies').getAllKeys(); g.onsuccess = () => { q.result.close(); r(g.result.length > 0); }; }; })));
  await fresh.route('**/api/db/**', (route) => route.abort());
  await page.reload();
  await page.locator(CAT).first().waitFor();
  assert.match(await alertText(page), /Offline: showing the copy saved on this device/);
});
await test('the public pages work signed out, and the overlay needs no account', async () => {
  const { context, page } = await operator(null, '/overlay');
  const asked = []; page.on('request', (r) => { if (/\/api\/db\/(state|changes)/.test(r.url())) asked.push(r.url()); });
  await page.reload(); await page.waitForTimeout(1500);
  assert.deepEqual(asked, []);
  for (const path of ['/spectator', '/team-portal', '/certificate/verify']) {
    const p = await context.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + path); await p.waitForTimeout(2500);
    assert.deepEqual(errors, [], path);
    const text = await p.locator('body').innerText();
    assert.ok(text.length > 40 && !/@[a-z]+\.(edu|com)/i.test(text), path);
  }
});

for (const context of contexts) await context.close();
await browser.close();
if (pageErrors.length) { failed++; console.log('FAIL page errors', [...new Set(pageErrors)]); }
console.log(failed ? `${failed} failed` : 'all browser checks passed');
process.exit(failed ? 1 : 0);
