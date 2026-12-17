import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => localStorage.setItem('rw-auth-token', 'isolated-browser-test'));
let state = JSON.parse(readFileSync('.gstack/irec-before-feedback.json', 'utf8').replace(/^\uFEFF/, ''));
state.teams = [{ ...state.teams[0], id: 'team-test', teamNumber: 603, teamName: 'Long Team Name for Readability', universityName: 'The University of Michigan', category: '10k-cots' }];
state.rockets = [{ ...state.rockets[0], id: 'rocket-test', teamId: 'team-test', staging: '1 stage', ork: undefined, propulsionType: 'Solid', deployedPayload: true, radios: [{ id: 'tx-r', section: 'rocket', kind: 'cots_gps', assignedSlotId: 'fw-1' }, { id: 'tx-p', section: 'payload', kind: 'cots_gps', assignedSlotId: 'fw-2' }] }];
state.assignments = []; state.flights = []; state.salvoPlan = { number: 1 };
state.pads = [{ id: 'p-a1', label: 'A1', group: 'solid', bank: 'A', status: 'open' }, { id: 'p-ms1', label: 'MS1', group: 'multistage', status: 'open' }];
state.opsPipelines = [{ id: 'ops-test', eventId: 'irec-2026', steps: [{ key: 'initial', kind: 'gate' }, { key: 'final_safety', kind: 'gate', stampKey: 'finalSafetyAt' }, { key: 'queue', kind: 'queue' }, { key: 'pad', kind: 'pad' }, { key: 'launch', kind: 'launch' }, { key: 'recovery', kind: 'recovery' }] }];
let writes = 0; let role = 'rso';
await context.route('**/api/**', async (route) => {
  const req = route.request(); const url = new URL(req.url());
  let body = [];
  if (url.pathname === '/api/auth/me') body = { ok: true, user: { id: 'reviewer', email: 'reviewer@example.com' }, memberships: [{ id: 'm', userId: 'reviewer', role, eventId: 'irec-2026', status: 'active' }] };
  if (url.pathname === '/api/db/events') body = [{ id: 'irec-2026', name: 'Feedback test' }];
  if (url.pathname === '/api/db/state') {
    if (req.method() === 'PUT') { state = req.postDataJSON(); writes++; body = { ok: true }; }
    else body = state;
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});
const page = await context.newPage(); const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
try {
  await page.goto('http://127.0.0.1:5188/salvo?ws=0');
  await page.getByLabel('Competition category — Long Team Name for Readability').selectOption('30k-twostage');
  await page.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT');
  assert.equal(state.teams[0].category, '30k-twostage');
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT'), page.getByRole('button', { name: 'UNDO', exact: true }).click()]);
  assert.equal(state.teams[0].category, '10k-cots');
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT'), page.getByRole('button', { name: 'REDO', exact: true }).click()]);
  assert.equal(state.teams[0].category, '30k-twostage');
  await page.getByLabel('Initial flight safety check — Long Team Name for Readability').selectOption('nominal');
  await page.getByRole('button', { name: 'REPORT', exact: true }).click();
  await page.getByRole('button', { name: 'PAD MGR OK → PREP', exact: true }).click();
  await page.getByRole('button', { name: 'PASS → ON DECK', exact: true }).click();
  await page.getByLabel('Slot a team on MS1').selectOption('team-test');
  await page.getByRole('button', { name: 'SEND TO MS1', exact: true }).click();
  await page.getByRole('button', { name: 'LAUNCHED', exact: true }).click();
  await page.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT');
  assert.equal(state.flights.length, 1);
  assert.equal(await page.getByRole('button', { name: 'DISPATCH', exact: true }).count(), 3);
  await page.getByLabel(/Rocket recovery radio/).selectOption('5');
  await page.getByRole('button', { name: 'DISPATCH', exact: true }).first().click();
  await page.getByRole('button', { name: 'BACK EMPTY', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'DISPATCH', exact: true }).count(), 3);
  await page.locator('.sv-card-top').filter({ hasText: 'University of Michigan' }).first().click();
  await page.getByLabel('Flight result / observations', { exact: true }).fill('Nominal flight');
  await page.getByLabel('Damage summary · post-flight', { exact: true }).fill('No damage');
  await page.getByLabel('Rocket GPS coordinates', { exact: true }).fill('30.12, -103.45');
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT'), page.getByRole('button', { name: 'Close', exact: true }).click()]);
  assert.equal(state.flights[0].resultNotes, 'Nominal flight');
  await page.screenshot({ path: '.gstack/feedback-board.png', fullPage: true });
  const layout = await page.locator('.salvo-board').evaluate((e) => ({ width: e.clientWidth, scroll: e.scrollWidth, columns: e.children.length, left: e.getBoundingClientRect().left }));
  assert.ok(layout.scroll > layout.width); assert.equal(layout.columns, 8);
  const beforePractice = writes;
  await page.getByRole('button', { name: 'OPEN PRACTICE COPY' }).click();
  await page.getByRole('button', { name: 'RESET PRACTICE' }).click();
  await page.waitForTimeout(800); assert.equal(writes, beforePractice);
  assert.equal(await page.getByRole('button', { name: 'REPORT · needs nominal', exact: true }).count(), 1);
  role = 'viewer';
  const viewer = await context.newPage(); await viewer.goto('http://127.0.0.1:5188/salvo?ws=0');
  await viewer.getByText('Viewing only · ask an event administrator for an operator role').waitFor();
  assert.equal(await viewer.getByLabel('Filter category').isEnabled(), true);
  assert.equal(await viewer.getByRole('button', { name: 'DISPATCH', exact: true }).first().isDisabled(), true);
  await viewer.locator('.sv-card-top').filter({ hasText: 'University of Michigan' }).first().click();
  assert.equal(await viewer.getByLabel('Flight result / observations', { exact: true }).isDisabled(), true);
  role = 'livestream';
  const media = await context.newPage(); await media.goto('http://127.0.0.1:5188/salvo?ws=0');
  await media.locator('.sv-card-top').filter({ hasText: 'University of Michigan' }).first().click();
  await Promise.all([media.waitForResponse((r) => r.url().includes('/api/db/state') && r.request().method() === 'PUT'), media.getByLabel('Live video connection · media desk').selectOption('connected')]);
  assert.equal(state.assignments[0].liveVideoStatus, 'connected');
  await viewer.waitForFunction(() => Array.from(document.querySelectorAll('select')).some((el) => el.closest('label')?.textContent?.includes('Live video connection') && el.value === 'connected'));
  await viewer.close();
  await media.close();
  assert.deepEqual(errors, []);
  console.log('PASS browser: category persistence, undo/redo, two-stage path, launch, independent sections, back-empty, results, scrolling, practice isolation');
} catch (error) { console.log('Browser errors:', errors); console.log('Writes:', writes); await page.screenshot({ path: '.gstack/feedback-browser-failure.png', fullPage: true }); throw error; }
finally { await browser.close(); }
