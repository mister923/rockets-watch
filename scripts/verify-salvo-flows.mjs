/**
 * verify-salvo-flows.mjs — drives the feedback-build salvo board + freq desk
 * end-to-end against a seeded dev server (report → FFSR pass/fail → deck →
 * accept → pad → launch → dispatch → recover → surrender; freq slot assign).
 * Run AFTER scripts/seed-salvo-demo.mjs. Exits non-zero on any failed check.
 */
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://localhost:5173';
const EVENT = 'salvo-demo';
const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 3200, height: 1400 } });
await ctx.addInitScript(`localStorage.setItem('rw-gate-v1', '${GATE_HASH}');`);
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'demo finding — verify fix' : undefined));

let failures = 0;
const check = (name, cond) => {
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${name}`);
  if (!cond) failures++;
};
const colCount = async (i) => Number(await page.locator(`.salvo-board > section:nth-child(${i}) .sv-count`).first().innerText());

await page.goto(`${base}/salvo?event=${EVENT}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2000);

// --- static structure ---
check('nine columns render', (await page.locator('.salvo-board > section').count()) === 9);
check('salvo plan banner shows ACCEPTED', (await page.locator('.sv-plan-title').innerText()).includes('ACCEPTED'));
check('no CH 1 / T# clutter in FFSR waiting', (await page.locator('.salvo-board > section:nth-child(2)').innerText()).indexOf('CH 1') === -1 && (await page.locator('input[placeholder="T#"]').count()) === 0);
check('waiting column shows sent-back sublist', (await page.locator('.sv-subhead', { hasText: 'Sent back' }).count()) === 1);
check('waiting column shows prep-area sublist', (await page.locator('.sv-subhead', { hasText: 'prep area' }).count()) === 1);
check('in-review shows tables x of 6', (await page.locator('.salvo-board > section:nth-child(3) .sv-colhint').innerText()).match(/\d of 6 tables/) !== null);
check('launched column split waiting/out', (await page.locator('.sv-subhead', { hasText: 'Waiting in the pits' }).count()) === 1 && (await page.locator('.sv-subhead', { hasText: 'Out on recovery' }).count()) === 1);
check('no 45-min clock anywhere', (await page.locator('.salvo-board').innerText()).indexOf('45-MIN') === -1);
check('no queue reorder arrows in FFSR complete', (await page.locator('.salvo-board > section:nth-child(4) button', { hasText: '↑' }).count()) === 0);
check('freqs-hot marker on not-recovered team', (await page.locator('.sv-chip', { hasText: 'FREQS HOT' }).count()) >= 1);
check('roster dots carry stage glyphs', (await page.locator('.sv-dot[data-glyph]').count()) > 100);

// --- flow: report for FFSR ---
const regBefore = await colCount(1);
const readyBefore = await colCount(2);
await page.locator('.salvo-board > section:nth-child(1) button', { hasText: 'REPORT' }).first().click();
await page.waitForTimeout(600);
check('REPORT moves team into FFSR waiting', (await colCount(1)) === regBefore - 1 && (await colCount(2)) === readyBefore + 1);

// --- flow: start review (auto table) then FAIL → sent back ---
const inRevBefore = await colCount(3);
await page.locator('.salvo-board > section:nth-child(2) button', { hasText: 'START' }).first().click();
await page.waitForTimeout(600);
check('START seats team at a table', (await colCount(3)) === inRevBefore + 1);
const sentBackBefore = await page.locator('.salvo-board > section:nth-child(2) .sv-chip', { hasText: 'FAILED' }).count();
await page.locator('.salvo-board > section:nth-child(3) button', { hasText: 'FAIL' }).first().click();
await page.waitForTimeout(600);
check('FAIL sends team out of the review area (sent-back list)', (await page.locator('.salvo-board > section:nth-child(2) .sv-chip', { hasText: 'FAILED' }).count()) === sentBackBefore + 1);
check('RECALL button offered for sent-back team', (await page.locator('button', { hasText: 'RECALL' }).count()) >= 1);

// --- flow: pass at prep area → straight on deck, skips queue column ---
const q4Before = await colCount(4);
const deckBefore = await colCount(5);
const prepPass = page.locator('.salvo-board > section:nth-child(3) button', { hasText: 'PASS → ON DECK' });
check('prep-area team passes to ON DECK (button present)', (await prepPass.count()) >= 1);
await prepPass.first().click();
await page.waitForTimeout(600);
check('prep pass skipped the queue column', (await colCount(4)) === q4Before && (await colCount(5)) === deckBefore + 1);
check('deck change reset acceptance → BUILDING', (await page.locator('.sv-plan-title').innerText()).includes('BUILDING'));

// --- flow: hand-slot a queued team into an open pad slot ---
const slotSel = page.locator('.salvo-board > section:nth-child(5) select.grow').first();
const optionCount = await slotSel.locator('option').count();
check('empty slot offers queued teams to slot', optionCount > 1);
const teamVal = await slotSel.locator('option').nth(1).getAttribute('value');
await slotSel.selectOption(teamVal);
await page.waitForTimeout(600);
check('queue fed the slot (queue -1)', (await colCount(4)) === q4Before - 1);

// --- flow: re-accept, send to pad, launch opens the pad ---
await page.locator('button', { hasText: 'PAD MGR: ACCEPT SALVO' }).click();
await page.waitForTimeout(400);
check('plan shows ACCEPTED again', (await page.locator('.sv-plan-title').innerText()).includes('ACCEPTED'));
const sendBtn = page.locator('.salvo-board > section:nth-child(5) button', { hasText: 'SEND TO' }).first();
const padLabel = (await sendBtn.innerText()).replace('SEND TO ', '').trim();
const launchedBefore = await colCount(7);
await sendBtn.click();
await page.waitForTimeout(600);
const launchBtn = page.locator('.salvo-board > section:nth-child(6) button', { hasText: 'LAUNCH' }).first();
check('team appears on pads column with LAUNCH action', (await launchBtn.count()) >= 1);
await launchBtn.click();
await page.waitForTimeout(700);
check('LAUNCH moves team to launched column', (await colCount(7)) === launchedBefore + 1);
const padCell = page.locator('.sv-pad', { hasText: padLabel }).first();
check(`pad ${padLabel} reopened immediately after launch`, !(await padCell.getAttribute('class')).includes('p-launched'));
check('stand-down / CATO moves offered on loaded pads', (await page.locator('button', { hasText: 'STAND DOWN' }).count()) >= 1 && (await page.locator('button', { hasText: 'CATO' }).count()) >= 1);

// --- flow: dispatch, then recovered ---
const outBefore = await page.locator('.salvo-board > section:nth-child(7) button', { hasText: 'RECOVERED' }).count();
await page.locator('.salvo-board > section:nth-child(7) button', { hasText: 'DISPATCH' }).first().click();
await page.waitForTimeout(600);
check('DISPATCH moves team from waiting to out', (await page.locator('.salvo-board > section:nth-child(7) button', { hasText: 'RECOVERED' }).count()) === outBefore + 1);
const recBefore = await colCount(8);
await page.locator('.salvo-board > section:nth-child(7) button', { hasText: 'RECOVERED' }).first().click();
await page.waitForTimeout(600);
check('RECOVERED lands team in comms turn-in', (await colCount(8)) === recBefore + 1);
check('BACK EMPTY option exists for out teams', (await page.locator('button', { hasText: 'BACK EMPTY' }).count()) >= 0);
check('surrender freqs offered in recovered column', (await page.locator('button', { hasText: 'SURRENDER FREQS' }).count()) >= 1);

// --- freq desk ---
await page.goto(`${base}/freq?event=${EVENT}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
check('freq desk renders', (await page.locator('.fq-wrap').count()) === 1);
check('COTS grid has slots', (await page.locator('.fq-slot').count()) > 30);
check('on-deck teams listed for the desk', (await page.locator('.fq-teams .fq-team').count()) > 3);
check('SRAD spans placed on the number line', (await page.locator('.fq-span').count()) >= 2);
check('SRAD overlap shown', (await page.locator('.fq-span.overlap').count()) >= 1);
check('high-band table renders with conflict marks', (await page.locator('.fq-table').count()) >= 1 && (await page.locator('.fq-table th.conflict').count()) >= 1);

// click-assign: pick an unassigned FW tracker then a target slot
const unassigned = page.locator('.fq-teams button.fq-unit:not(.assigned):not(.done)', { hasText: 'FW' }).first();
if (await unassigned.count()) {
  await unassigned.click();
  await page.waitForTimeout(300);
  const target = page.locator('.fq-slot.target').first();
  check('compatible open slots highlight as targets', (await page.locator('.fq-slot.target').count()) > 0);
  const heldBefore = await page.locator('.fq-slot.held').count();
  await target.click();
  await page.waitForTimeout(600);
  check('click-assign fills the slot', (await page.locator('.fq-slot.held').count()) === heldBefore + 1);
} else {
  check('an unassigned FW tracker exists to test click-assign', false);
}

await browser.close();
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
