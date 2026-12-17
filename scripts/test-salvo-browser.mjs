/**
 * Walks the 16 September 2026 review on the real page, one check per requirement
 * ID in docs/feedback-response/jim-2026-09-16-requirements.md.
 *
 *   node scripts/dev-stack.mjs --port 8810 --state <snapshot.json> --reset
 *   node scripts/test-salvo-browser.mjs http://localhost:8810 .stack/tokens.json [shots-dir]
 *
 * It edits the event it is pointed at, so it refuses anything but localhost.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base, tokenFile, shots] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(base ?? '')) throw new Error('Local stacks only');
const tokens = JSON.parse(readFileSync(tokenFile, 'utf8'));
if (shots) mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] });
const pageErrors = [];
async function open(role, path = '/salvo', size = { width: 1366, height: 768 }) {
  const context = await browser.newContext({ viewport: size });
  context.setDefaultTimeout(8000);
  await context.addInitScript((t) => localStorage.setItem('rw-auth-token', t), tokens[role]);
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${role} ${path}: ${e.message}`));
  await page.goto(base + path);
  await page.waitForSelector('.sv-card', { timeout: 30000 });
  await saved(page);
  return page;
}
async function saved(page) {
  await page.waitForTimeout(250);
  await page.waitForFunction(() => /saved|Practice/.test(document.querySelector('.sv-save')?.textContent ?? ''), null, { timeout: 20000 });
}
const col = (page, name) => page.locator(`.sv-col[aria-label="${name}"]`);
const cardIn = (scope, n) => scope.locator('.sv-card').filter({ has: scope.page().locator('.sv-num', { hasText: new RegExp(`^#${n}$`) }) });
const inCol = (page, name, n) => cardIn(col(page, name), n);
const group = (page, name) => page.locator(`.sv-grp[aria-label="${name}"]`).first();
const num = async (card) => (await card.locator('.sv-num').innerText()).slice(1);
const flat = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const state = async () => (await fetch(`${base}/api/db/state`, { headers: { Authorization: `Bearer ${tokens.superAdmin}` } })).json();
async function server(n) {
  const s = await state();
  const team = s.teams.find((t) => t.teamNumber === String(n));
  return { team, assignment: s.assignments.find((x) => x.teamId === team.id), rocket: s.rockets.find((x) => x.teamId === team.id) };
}

let passed = 0;
const failed = [];
async function check(id, name, fn) {
  try { await fn(); passed++; console.log(`PASS ${id} ${name}`); }
  catch (e) { failed.push(id); console.log(`FAIL ${id} ${name}\n     ${String(e.message).split('\n').slice(0, 8).join('\n     ')}`); }
}

const KEYS = ['10K COTS (s)', '30K COTS (s)', '10K SRAD - S', '30K SRAD - S', '30K 2-STAGE', '45K 2-STAGE', '10K COTS (h)', '30K COTS (h)', '10K SRAD - H', '30K SRAD - H', '5K LIQUIDS', '10K LIQUIDS', 'DEMO'];
const REPORT = 'Not yet reported', FFSR = 'FFSR in progress', DONE = 'FFSR complete (solids)', DECK = 'On-deck salvo', PADS = 'Salvo on the pads';
const p = await open('rso');

await check('A1-A3', 'undo, redo, search and tools share one row; no stage buttons', async () => {
  const items = await p.locator('.sv-top > :is(button, a, .sv-search)').evaluateAll((els) => els.map((e) => [e.innerText.trim(), Math.round(e.getBoundingClientRect().top)]));
  assert.deepEqual(items.slice(0, 2).map((y) => y[0]), ['UNDO', 'REDO']);
  const tops = items.map((y) => y[1]);
  assert.ok(Math.max(...tops) - Math.min(...tops) <= 3, JSON.stringify(items));
  assert.ok(items.some((y) => y[0] === 'IMPORT PR3'));
  assert.equal(await p.getByText(/EARLIER STAGES|LATER STAGES/).count(), 0);
});
await check('A4-A6', 'counts and full field are single rows; FFSR has one colour; SHOW / HIDE works', async () => {
  assert.ok((await p.locator('.sv-counts').boundingBox()).height < 32);
  assert.ok((await p.locator('.sv-field-row').boundingBox()).height < 34);
  assert.match(await p.locator('.sv-counts span').first().innerText(), /^\d+ – Not yet reported$/);
  assert.equal(await p.locator('.sv-key span').count(), 8);
  const toggle = p.locator('.sv-field-row button');
  if (await toggle.innerText() === 'HIDE') await toggle.click();
  assert.equal(await p.locator('.sv-dot').count(), 0);
  await toggle.click();
  assert.ok(await p.locator('.sv-dot').count() > 100);
});
await check('B1-B4 B6', 'every category lists its teams; order matches; the picker jumps and stays pinned', async () => {
  const c = col(p, REPORT);
  const picker = c.locator('.sv-pinned select');
  assert.deepEqual((await picker.locator('option').allInnerTexts()).slice(1, 14), KEYS);
  const heads = await c.locator('.sv-group').evaluateAll((h) => h.map((x) => x.childNodes[0].textContent));
  assert.deepEqual(heads.slice(0, 13), KEYS);
  const total = await c.locator('.sv-card').count();
  const filled = [];
  for (const [i, label] of KEYS.entries()) {
    const section = c.locator('.sv-catlist > section').nth(i);
    const numbers = (await section.locator('.sv-num').allInnerTexts()).map((t) => Number(t.slice(1)));
    assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), label);
    if (numbers.length) filled.push(label);
    await picker.selectOption({ label });
    await p.waitForTimeout(100);
    assert.equal(await c.locator('.sv-card').count(), total, 'list does not change');
    assert.ok(await picker.isVisible());
    const at = await section.evaluate((s) => {
      const body = s.closest('.sv-col-body');
      return { top: s.getBoundingClientRect().top - body.getBoundingClientRect().top, atEnd: body.scrollTop + body.clientHeight >= body.scrollHeight - 2 };
    });
    assert.ok(at.atEnd || (at.top >= -2 && at.top < 30), `${label} ${JSON.stringify(at)}`);
  }
  assert.ok(filled.length >= 5, filled.join());
});
await check('B7', 'picking a team in the full field finds it whatever the picker says', async () => {
  const c = col(p, REPORT);
  await c.locator('.sv-pinned select').selectOption({ label: '30K SRAD - H' });
  const n = await num(c.locator('.sv-card').first());
  await p.locator('.sv-dot').filter({ hasText: new RegExp(`^${n}\\D`) }).first().click();
  await p.waitForTimeout(200);
  assert.equal(await c.locator('.sv-pinned select').inputValue(), '');
  assert.ok(await inCol(p, REPORT, n).evaluate((e) => {
    const r = e.getBoundingClientRect(), b = e.closest('.sv-col-body').getBoundingClientRect();
    return r.top >= b.top - 2 && r.bottom <= b.bottom + 2;
  }));
});
await check('D1', 'column titles are exact and one line', async () => {
  const heads = await p.locator('.sv-colhead').evaluateAll((h) => h.map((x) => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), h: x.getBoundingClientRect().height })));
  assert.deepEqual(heads.map((h) => h.t.replace(/ \d+$/, '')), ['NOT YET REPORTED', 'FFSR IN PROGRESS', 'FFSR COMPLETE (SOLIDS)', 'ON-DECK SALVO', 'SALVO ON THE PADS', 'RECOVERY IN PROGRESS', 'RECOVERY COMPLETE', 'POST-FLIGHT COMPLETE']);
  assert.ok(heads.every((h) => h.h < 36 && /\d+$/.test(h.t)), JSON.stringify(heads));
});
await check('E1-E6', 'six headings in order; no ovals, numbering or status sentences', async () => {
  const c = col(p, FFSR);
  assert.deepEqual(await c.locator('.sv-group').evaluateAll((h) => h.map((x) => x.childNodes[0].textContent.toUpperCase())),
    ['SOLIDS - IN REVIEW', 'SOLIDS - WAITING', 'TWO-STAGE - AT PREP', 'TWO-STAGE - TO PREP', 'HYBRIDS - AT PREP', 'HYBRIDS - TO PREP']);
  assert.ok(!/AT PREP AREA|FAILED|reported —|\d · waiting/.test(await c.innerText()));
});

const pick = async (label, i = 0) => num(col(p, REPORT).locator('.sv-catlist > section').nth(KEYS.indexOf(label)).locator('.sv-card').nth(i));
async function report(n) {
  await inCol(p, REPORT, n).locator('.sv-safety').selectOption('nominal');
  await inCol(p, REPORT, n).getByRole('button', { name: 'REPORT' }).click();
  await inCol(p, FFSR, n).waitFor();
}
const choose = async (select, n) => select.selectOption({ label: (await select.locator('option').allTextContents()).find((o) => o.startsWith(`#${n} `)) });
let solid, staged, cotsH;

await check('C1 C2 E1 E2', 'REPORT leaves the radio at NR; a person issues it; START moves to review', async () => {
  solid = await pick('10K COTS (s)');
  await report(solid);
  const card = cardIn(group(p, 'Solids - waiting'), solid);
  const text = await flat(card);
  assert.match(text, /Waiting \d+m/);
  assert.match(text, /NR – No Radio/);
  await card.locator('.sv-flag').click();
  assert.match(await flat(card), /R – Radio Issued/);
  await card.getByRole('button', { name: 'START' }).click();
  const review = cardIn(group(p, 'Solids - in review'), solid);
  const flag = await review.locator('.sv-flag').boundingBox();
  const pass = await review.getByRole('button', { name: 'PASS → FFSR COMPLETE' }).boundingBox();
  assert.ok(flag.y < pass.y, 'radio status is above PASS');
});
await check('E2 recall', 'FAIL keeps the finding and the radio status; RECALL goes back to review', async () => {
  const review = cardIn(group(p, 'Solids - in review'), solid);
  await review.getByRole('button', { name: 'FAIL' }).click();
  await review.locator('.sv-ask input').fill('Loose shear pin');
  await review.locator('.sv-ask .danger').click();
  const back = cardIn(group(p, 'Solids - waiting'), solid);
  assert.match(await flat(back), /Loose shear pin.*Radio Issued/);
  await back.getByRole('button', { name: 'RECALL → REVIEW' }).click();
  await review.waitFor();
  assert.equal(await inCol(p, FFSR, solid).count(), 1);
});
await check('F1 H1', 'FFSR COMPLETE: same category, NF toggles to F, no radio', async () => {
  await cardIn(group(p, 'Solids - in review'), solid).getByRole('button', { name: /PASS/ }).click();
  const card = inCol(p, DONE, solid);
  await card.waitFor();
  const text = await flat(card);
  assert.match(text, /10K COTS \(s\)/);
  assert.match(text, /NF – No Freq/);
  assert.ok(!/Radio/.test(text));
  await card.locator('.sv-flag').click();
  assert.match(await flat(card), /F – Freq Assigned/);
});
await check('E3 E4', 'two-stage: to prep, at prep, fail, recall, pass to on-deck', async () => {
  staged = await pick('10K COTS (s)', 6);
  await inCol(p, REPORT, staged).locator('select').first().selectOption({ label: '30K 2-STAGE' });
  await report(staged);
  const to = cardIn(group(p, 'Two-stage - to prep'), staged), at = cardIn(group(p, 'Two-stage - at prep'), staged);
  assert.match(await flat(to), /Waiting \d+m NR – No Radio PAD MGR OK → PREP/);
  await to.getByRole('button', { name: /PAD MGR/ }).click();
  await at.getByRole('button', { name: 'FAIL' }).click();
  await at.locator('.sv-ask input').fill('Igniter');
  await at.locator('.sv-ask .danger').click();
  assert.match(await flat(to), /Igniter NR – No Radio RECALL → PREP/);
  await to.getByRole('button', { name: /RECALL/ }).click();
  await at.getByRole('button', { name: 'PASS → ON-DECK' }).click();
  await cardIn(group(p, 'Two-stage pads').locator('.sv-unslotted'), staged).waitFor();
});
await check('B5 E5 E6', 'a COTS team set to (h) follows the hybrid route in the same competition category', async () => {
  cotsH = await pick('30K COTS (s)');
  await inCol(p, REPORT, cotsH).locator('select').first().selectOption({ label: '30K COTS (h)' });
  await report(cotsH);
  await cardIn(group(p, 'Hybrids - to prep'), cotsH).getByRole('button', { name: /PAD MGR/ }).click();
  await cardIn(group(p, 'Hybrids - at prep'), cotsH).getByRole('button', { name: 'PASS → ON-DECK' }).click();
  await cardIn(group(p, 'Hybrid pads').locator('.sv-unslotted'), cotsH).waitFor();
  await saved(p);
  const { team } = await server(cotsH);
  assert.equal(team.category, '30k-cots');
  assert.equal(team.motorSubtype, 'h');
});
await check('I1-I5', 'solids: 20 pads, request button, heading and matrix pinned, service toggles', async () => {
  const c = col(p, DECK);
  assert.deepEqual(await c.locator('.sv-pinned .sv-padbox span').allInnerTexts(), ['A', 'B', 'C', 'D'].flatMap((b) => [1, 2, 3, 4, 5].map((n) => b + n)));
  const oos = await c.locator('.sv-pinned .oos').count(), filled = await c.locator('.sv-pinned .filled').count();
  assert.equal(await flat(c.locator('.sv-pinned .sv-group')), `SOLIDS ${filled}/${20 - oos} SLOTTED`);
  assert.ok(!/BUILDING|BANK/i.test(await c.innerText()));
  assert.equal(await c.locator('[aria-label="Solids pads"] > *').count(), 20);
  await c.locator('.sv-col-body').evaluate((b) => { b.scrollTop = 900; });
  assert.ok(await c.getByRole('button', { name: 'REQUEST PAD ACCEPTANCE' }).isVisible());
  const box = c.getByRole('button', { name: /^D5,/ });
  const first = c.getByLabel('Team for pad D5', { exact: true }).locator('option').first();
  await box.click();
  assert.equal(await first.textContent(), 'Out of Service');
  await box.click();
  assert.equal(await first.textContent(), 'Select Team');
});
await check('I6 I9 I10', 'a pad still holding a rocket can be planned; the row reads A1 - #n', async () => {
  const c = col(p, DECK);
  const select = c.getByLabel('Team for pad A1', { exact: true });
  assert.ok(await col(p, PADS).locator('.sv-team-pad', { hasText: 'A1' }).count(), 'A1 is occupied on the pads');
  const options = (await select.locator('option').allTextContents()).slice(1);
  assert.ok(options.every((o) => /^#\d/.test(o)), options.join('|'));
  await choose(select, solid);
  const card = inCol(p, DECK, solid);
  const text = await flat(card);
  assert.ok(text.startsWith(`A1 - #${solid} `), text);
  assert.match(text, /F – Freq Assigned ← FFSR COMPLETE REQUEST TEAM → PADS$/);
  assert.ok(!/Radio/.test(text));
  await card.getByRole('button', { name: /REQUEST TEAM/ }).click();
  await c.getByRole('button', { name: /^ACCEPT/ }).click();
  assert.match(await p.locator('.sv-toast').innerText(), /A1 still holds #/);
  await c.getByRole('button', { name: 'CANCEL REQUEST' }).click();
});
await check('I8 F1', '← FFSR COMPLETE returns the team with its category unchanged', async () => {
  await inCol(p, DECK, solid).getByRole('button', { name: '← FFSR COMPLETE' }).click();
  assert.match(await flat(inCol(p, DONE, solid)), /10K COTS \(s\)/);
});
await check('I7', 'nothing on the page can be dragged', async () => {
  assert.equal(await p.locator('[draggable=true]').count(), 0);
});
await check('J1-J8', 'two-stage pads: MS1 to MS4, MS1 works, list order, buttons', async () => {
  const g = group(p, 'Two-stage pads');
  assert.equal(await flat(g.locator('.sv-group')), 'TWO-STAGE PADS');
  assert.ok(!/NO SLOT YET|SENT INDIVIDUALLY/i.test(await g.innerText()));
  assert.ok(await g.getByLabel('Team for pad MS4', { exact: true }).count());
  const ms1 = g.getByLabel('Team for pad MS1', { exact: true });
  const options = await ms1.locator('option').evaluateAll((o) => o.map((x) => ({ t: x.textContent, blank: x.disabled && !x.textContent.trim() })));
  const blank = options.findIndex((o) => o.blank);
  assert.ok(blank > 1 && options.slice(blank + 1).some((o) => o.t.startsWith(`#${solid} `)), JSON.stringify(options));
  const waiting = cardIn(g.locator('.sv-unslotted'), staged);
  assert.match(await flat(waiting), /NF – No Freq ← FFSR IN PROGRESS$/);
  await waiting.getByRole('button', { name: /FFSR IN PROGRESS/ }).click();
  await cardIn(group(p, 'Two-stage - to prep'), staged).getByRole('button', { name: 'RECALL → PREP' }).click();
  await cardIn(group(p, 'Two-stage - at prep'), staged).getByRole('button', { name: /PASS/ }).click();
  await choose(ms1, staged);
  const slotted = cardIn(g, staged);
  assert.ok((await flat(slotted)).startsWith(`MS1 - #${staged} `));
  await slotted.getByRole('button', { name: /off MS1/ }).click();
  await waiting.waitFor();
  await choose(ms1, staged);
  await slotted.getByRole('button', { name: 'SEND TO MS1' }).click();
  await inCol(p, PADS, staged).waitFor();
  assert.ok((await flat(inCol(p, PADS, staged))).startsWith(`MS1 - #${staged} `));
});
await check('J6 K1-K3', 'hybrid pads H1 to H8; a solid can be planned on one and returned', async () => {
  const g = group(p, 'Hybrid pads');
  assert.equal(await flat(g.locator('.sv-group')), 'HYBRID PADS');
  const labels = (await g.locator('.sv-padrow > span, .sv-team-pad').allInnerTexts()).map((t) => t.replace(/\W/g, ''));
  assert.deepEqual(labels, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `H${n}`));
  await choose(g.getByLabel('Team for pad H2', { exact: true }), solid);
  const card = cardIn(g, solid);
  assert.match(await flat(card), /^H2 - #.*SEND TO H2/);
  await card.getByRole('button', { name: '← FFSR COMPLETE' }).click();
  await inCol(p, DONE, solid).waitFor();
});
await check('ROUTES', 'an event admin changes a type\'s route, teams in progress move after a confirmation, reset restores it', async () => {
  await saved(p);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  context.setDefaultTimeout(8000);
  await context.addInitScript((t) => localStorage.setItem('rw-auth-token', t), tokens.eventAdmin);
  const admin = await context.newPage();
  admin.on('pageerror', (e) => pageErrors.push(`eventAdmin /manage: ${e.message}`));
  await admin.goto(`${base}/manage?section=routing`);
  const row = admin.locator('tr[data-type="30k-cots:h"]');
  await row.waitFor({ timeout: 30000 });
  assert.equal(await admin.locator('tr[data-type]').count(), KEYS.length);
  for (const type of ['5k-liquid', '10k-liquid']) assert.equal(await admin.locator(`tr[data-type="${type}"] select`).inputValue(), 'hybrid');
  if (shots) await admin.screenshot({ path: `${shots}/routes-1366.png` });
  await row.locator('select').selectOption('solid');
  await row.getByText(/will move now/).waitFor();
  await row.getByRole('button', { name: 'Change route' }).click();
  await cardIn(p.locator('[aria-label="Solids pads"]'), cotsH).waitFor({ timeout: 20000 });
  await admin.getByRole('button', { name: 'Return all to standard' }).click();
  await cardIn(group(p, 'Hybrid pads').locator('.sv-unslotted'), cotsH).waitFor({ timeout: 20000 });
  await context.close();
  const rso = await browser.newContext();
  await rso.addInitScript((t) => localStorage.setItem('rw-auth-token', t), tokens.rso);
  const other = await rso.newPage();
  await other.goto(`${base}/manage?section=routing`);
  await other.waitForTimeout(2500);
  assert.equal(await other.locator('tr[data-type]').count(), 0, 'an RSO cannot open it');
  await rso.close();
});
const modal = p.locator('.sv-modal');
const field = (label) => modal.getByLabel(label, { exact: true }).last();
await check('G1 G2 G4-G7', 'panel: plain zero, layout, wording, same category list, no ABOUT', async () => {
  await inCol(p, DONE, solid).locator('.sv-team').click();
  const text = await modal.innerText();
  assert.match(await modal.locator('.sv-modal-num').evaluate((e) => getComputedStyle(e).fontFamily), /Arial/);
  assert.match(text, /OPERATIONS NOTES/);
  assert.ok(!/\bRSO\b|ABOUT/.test(text));
  assert.match(text, /NO GPS LOCK/);
  assert.deepEqual((await modal.locator('.sv-field > span').allInnerTexts()).slice(0, 2), ['Motor designation', 'Brief launch announcement']);
  const row = async (...names) => {
    const ys = [];
    for (const n of names) { const b = await modal.locator('label', { hasText: n }).first().boundingBox(); ys.push(b.y + b.height); }
    assert.ok(Math.max(...ys) - Math.min(...ys) < 8, `${names} ${ys}`);
  };
  await row('Motor designation', 'Brief launch announcement');
  await row('Deployed payload', 'Deployment location', 'Active controls');
  await row('SRAD altimeter', 'Live video equipped', 'Range radio serial');
  await row('Flight card declared', 'Live video connection');
  assert.deepEqual(await modal.locator('.sv-form select').first().locator('option').allInnerTexts(), KEYS);
  await modal.getByRole('button', { name: 'Toggle Lock Status' }).click();
  assert.match(await modal.innerText(), /GPS LOCK ✓/);
});
await check('G2 G3 G8 C3', 'typed entries survive Escape and a reload; returning the radio clears its serial', async () => {
  await field('Flight card declared altitude (ft)').fill('10234');
  await field('Range radio serial number').fill('SN-80808');
  await field('Brief launch announcement').fill('First flight of the season');
  if (shots) await p.screenshot({ path: `${shots}/panel-filled.png` });
  await modal.locator('textarea').fill('Check the fins. Pat');
  await p.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  await saved(p);
  await p.reload();
  await p.waitForSelector('.sv-card');
  await saved(p);
  await inCol(p, DONE, solid).locator('.sv-team').click();
  assert.equal(await field('Flight card declared altitude (ft)').inputValue(), '10234');
  assert.equal(await field('Range radio serial number').inputValue(), 'SN-80808');
  assert.equal(await field('Brief launch announcement').inputValue(), 'First flight of the season');
  assert.deepEqual(await modal.locator('.sv-note p').allInnerTexts(), ['Check the fins. Pat']);
  assert.ok(!/@|rso|admin/i.test(await modal.locator('.sv-note').innerText()));
  await modal.locator('.sv-flag').click();
  assert.match(await modal.locator('.sv-flag').innerText(), /NR\s+– No Radio/);
  assert.equal(await field('Range radio serial number').inputValue(), '');
  await p.keyboard.press('Escape');
});
await check('G3 drag', 'letting go of a text selection outside the panel keeps it open; a half-typed note survives a reload', async () => {
  await inCol(p, DONE, solid).locator('.sv-team').click();
  const note = modal.locator('textarea');
  await note.fill('half a note');
  const b = await note.boundingBox();
  await p.mouse.move(b.x + 60, b.y + 12);
  await p.mouse.down();
  await p.mouse.move(20, b.y + 12, { steps: 4 });
  await p.mouse.up();
  assert.equal(await modal.count(), 1);
  await p.reload();
  await p.waitForSelector('.sv-card');
  await saved(p);
  await inCol(p, DONE, solid).locator('.sv-team').click();
  assert.equal(await note.inputValue(), 'half a note');
  await note.fill('');
  await p.keyboard.press('Escape');
});
await check('G2 viewer', 'a view-only account can open any panel and add a note, and nothing else', async () => {
  const v = await open('viewer');
  await inCol(v, DONE, solid).locator('.sv-team').click();
  assert.equal(await v.getByLabel('Motor designation').isDisabled(), true);
  await v.locator('.sv-modal textarea').fill('From the gate. Sam');
  await v.locator('.sv-modal').getByRole('button', { name: 'ADD NOTE' }).click();
  await saved(v);
  await v.waitForTimeout(800);
  assert.ok((await server(solid)).team.notes.some((n) => n.text === 'From the gate. Sam'));
  await v.context().close();
});
await check('G8 G9', 'two operators at the same moment: both changes reach both screens', async () => {
  const q = await open('launchOps');
  const a = await pick('10K COTS (s)', 0), b = await pick('10K COTS (s)', 3);
  await Promise.all([
    inCol(p, REPORT, a).locator('.sv-safety').selectOption('provisional'),
    inCol(q, REPORT, b).locator('.sv-safety').selectOption('denied'),
  ]);
  await Promise.all([saved(p), saved(q)]);
  await p.waitForTimeout(4000);
  for (const page of [p, q]) {
    assert.equal(await inCol(page, REPORT, a).locator('.sv-safety').inputValue(), 'provisional');
    assert.equal(await inCol(page, REPORT, b).locator('.sv-safety').inputValue(), 'denied');
    assert.equal(await page.locator('.sv-alert').count(), 0);
  }
  await q.context().close();
});

/** Runs in the page: text under 12px, clipped, or below 4.5:1 contrast. */
function legibility() {
  const lum = (c) => {
    const [r, g, b] = c.match(/[\d.]+/g).map(Number).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const back = (e) => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!/, 0\)$|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
  const bad = new Set();
  const root = document.querySelector('.sv-modal') ?? document.querySelector('.salvo-wrap');
  for (const e of root.querySelectorAll('*')) {
    const own = e.matches('input,textarea,select') || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own || !e.clientWidth || e.matches('option, [type=checkbox]')) continue;
    const s = getComputedStyle(e);
    const who = `${e.className || e.tagName} "${(e.textContent || '').slice(0, 20)}"`;
    if (parseFloat(s.fontSize) < 12) bad.add(`small ${s.fontSize} ${who}`);
    if (s.overflowX !== 'visible' && !e.matches('input,textarea') && e.scrollWidth > e.clientWidth + 1) bad.add(`clipped ${who}`);
    const [hi, lo] = [lum(s.color), lum(back(e))].sort((m, n) => n - m);
    const ratio = (hi + 0.05) / (lo + 0.05);
    if (ratio < 4.5) bad.add(`contrast ${ratio.toFixed(2)} ${who}`);
  }
  return [...bad].slice(0, 12);
}
await check('L1', 'laptop sizes, light and dark: nothing tiny, clipped or faint; columns and scroll bar on screen', async () => {
  for (const [width, height] of [[1366, 768], [1440, 900]]) for (const theme of ['light', 'dark']) {
    const q = await open('rso', '/salvo', { width, height });
    await q.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    assert.deepEqual(await q.evaluate(legibility), [], `${width} ${theme} board`);
    const board = q.locator('.salvo-board');
    const box = await board.boundingBox();
    assert.ok(box.y + box.height <= height + 1 && box.height > height * 0.55, JSON.stringify(box));
    assert.ok(await board.evaluate((e) => e.offsetHeight - e.clientHeight > 8), 'scroll bar visible');
    for (const [name, left] of [['left', 0], ['mid', 880], ['right', 99999]]) {
      await board.evaluate((e, x) => { e.scrollLeft = x; }, left);
      await q.waitForTimeout(150);
      if (shots) await q.screenshot({ path: `${shots}/salvo-${name}-${width}-${theme}.png` });
    }
    await board.evaluate((e) => { e.scrollLeft = 0; });
    await q.locator('.sv-team').first().click();
    assert.deepEqual(await q.evaluate(legibility), [], `${width} ${theme} panel`);
    if (shots) await q.screenshot({ path: `${shots}/panel-${width}-${theme}.png` });
    await q.context().close();
  }
});
await check('ERR', 'no page errors', async () => { assert.deepEqual(pageErrors, []); });
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed${failed.length ? `: ${failed.join('; ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
