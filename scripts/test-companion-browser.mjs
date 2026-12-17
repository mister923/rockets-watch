/**
 * Button keys end to end on a local stack: a livestream operator makes a key,
 * a "Stream Deck" presses a button with it, and a signed-out OBS overlay hears it.
 *
 *   node scripts/test-companion-browser.mjs http://localhost:8810 .stack/tokens.json [shots folder]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base = 'http://localhost:8810', tokenFile = '.stack/tokens.json', shots] = process.argv.slice(2);
assert.match(new URL(base).hostname, /^(localhost|127\.0\.0\.1)$/, 'local stacks only');
const tokens = JSON.parse(readFileSync(tokenFile, 'utf8'));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];
async function open(role, path) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  if (role) await context.addInitScript((t) => localStorage.setItem('rw-auth-token', t), tokens[role]);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  await page.goto(`${base}${path}`);
  return page;
}
/** A bare connection, as an OBS overlay or a stranger has. */
const listener = await open(null, '/login');
await listener.evaluate(() => new Promise((done) => {
  window.heard = [];
  window.sock = new WebSocket(`ws://${location.host}/cues`);
  window.sock.onmessage = (e) => window.heard.push(JSON.parse(e.data));
  window.sock.onopen = done;
}));
const heard = (type) => listener.waitForFunction((t) => window.heard.some((x) => x.msg?.type === t), type, { timeout: 8000 });
const press = (key) => fetch(`${base}/api/cue?${key ? `key=${key}&` : ''}type=ANIMATE_OUT`);

const desk = await open('livestream', '/companion');
await desk.getByRole('heading', { name: 'Button keys' }).waitFor({ timeout: 30000 });
await desk.getByText('RELAY: CONNECTED').waitFor({ timeout: 10000 });
await desk.getByLabel('Name').fill('Graphics desk');
await desk.getByRole('button', { name: 'Make a key' }).click();
const key = await desk.locator('.comp__newkey code').innerText();
assert.match(key, /^rwk_/);
assert.ok((await desk.locator('.comp__urlval code').first().innerText()).includes(key), 'button addresses carry the key');
if (shots) { await desk.locator('.comp__newkey').scrollIntoViewIfNeeded(); await desk.screenshot({ path: `${shots}/companion-keys-1366.png` }); }
console.log('PASS a livestream operator makes a key');

assert.equal((await press()).status, 401);
assert.equal((await press(key)).status, 200);
await heard('ANIMATE_OUT');
console.log('PASS a button with the key reaches a signed-out overlay; one without it is refused');

await desk.locator('.comp__deck button').first().click();
await listener.waitForFunction(() => window.heard.some((x) => x.msg && !['ANIMATE_OUT', 'PING', 'CATALOG_ANNOUNCE'].includes(x.msg.type)), null, { timeout: 8000 });
console.log('PASS the on-screen deck sends as the person signed in');

await listener.evaluate(() => window.sock.send(JSON.stringify({ id: 'x', msg: { type: 'CLEAR_OVERLAY' } })));
await listener.waitForFunction(() => window.heard.some((x) => x.denied === 'CLEAR_OVERLAY'), null, { timeout: 8000 });
console.log('PASS a stranger on the relay cannot send a cue');

const pad = await open('padManager', '/companion');
await pad.getByRole('heading', { name: 'You need a different role' }).waitFor({ timeout: 15000 });
assert.ok(await pad.getByText('Livestream', { exact: true }).isVisible());
const voice = await open('padManager', '/field-voice');
await voice.waitForTimeout(1500);
assert.equal(await voice.getByRole('heading', { name: 'You need a different role' }).count(), 0);
console.log('PASS a pad manager opens field voice but not the deck');

await desk.getByRole('button', { name: 'Turn off' }).first().click();
await desk.locator('.comp__keys li').first().waitFor({ state: 'detached', timeout: 8000 });
assert.equal((await press(key)).status, 401);
console.log('PASS a key that is turned off stops working');
assert.deepEqual(errors, []);
await browser.close();
