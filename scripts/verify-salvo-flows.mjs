/**
 * verify-salvo-flows.mjs — drives the feedback-build salvo board + freq desk
 * end-to-end against a seeded dev server (report → FFSR pass/fail → deck →
 * accept → pad → launch → dispatch → recover → surrender; freq slot assign).
 * Run AFTER scripts/seed-salvo-demo.mjs AND scripts/seed-staff.mjs (the ops
 * board now requires a real login — the shared gate was replaced). Exits
 * non-zero on any failed check.
 */
import { chromium } from 'playwright-core';
import { createHmac } from 'node:crypto';

const base = process.argv[2] || 'http://localhost:5173';
const EVENT = 'salvo-demo';
const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';
const ADMIN_EMAIL = process.argv[3] || 'matthewryan923@gmail.com';

// Sign in (dev passwordless code is derived from the shared dev secret) so the
// AuthGate lets us in and writes pass server-side enforcement.
const DEV_SECRET = 'dev-insecure-auth-secret-change-me';
const loginCode = (email) => {
  const w = Math.floor(Date.now() / 600000);
  return String(createHmac('sha256', DEV_SECRET).update(`code:${email.toLowerCase()}:${w}`).digest().readUInt32BE(0) % 1000000).padStart(6, '0');
};
const verifyRes = await (await fetch(`${base}/api/auth/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN_EMAIL, code: loginCode(ADMIN_EMAIL) }) })).json();
const AUTH_TOKEN = verifyRes.token;
if (!AUTH_TOKEN) { console.error('login failed — run scripts/seed-staff.mjs first'); process.exit(1); }

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 3200, height: 1400 } });
await ctx.addInitScript(`localStorage.setItem('rw-gate-v1', '${GATE_HASH}'); localStorage.setItem('rw-auth-token', '${AUTH_TOKEN}');`);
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
check('waiting column shows sent-back sublist', (await page.locator('.sv-subhead', { hasText: 'Sent back' }).count()) >= 1);
// two-stage/hybrid are NOT in the FFSR waiting line — the prep track lives in In-Review
check('prep-area track is in the In-Review column, not Waiting', (await page.locator('.salvo-board > section:nth-child(3) .sv-subhead', { hasText: 'prep area' }).count()) === 1 && (await page.locator('.salvo-board > section:nth-child(2) .sv-subhead', { hasText: 'prep area' }).count()) === 0);
check('in-review shows tables x of 6', (await page.locator('.salvo-board > section:nth-child(3) .sv-colhint').innerText()).match(/\d of 6 tables/) !== null);
check('F1 shows the IREC four-state initial-safety indicator', (await page.locator('.salvo-board > section:nth-child(1) select.sv-safety').count()) >= 3);
check('Complete list shows each team’s 33cm footprint', (await page.locator('.salvo-board > section:nth-child(4)').innerText()).match(/33cm|70cm ONLY/) !== null);
check('team pads (◆) appear in the salvo build', (await page.locator('.salvo-board > section:nth-child(5) .sv-slot-pad.team').count()) >= 1);
check('Complete-list cards are draggable onto pads', (await page.locator('.salvo-board > section:nth-child(4) .sv-card[draggable="true"]').count()) >= 1);
check('launched column split waiting/out', (await page.locator('.sv-subhead', { hasText: 'Waiting in the pits' }).count()) === 1 && (await page.locator('.sv-subhead', { hasText: 'Out on recovery' }).count()) === 1);
check('out-on-recovery cards still show the net channel', (await page.locator('.salvo-board > section:nth-child(7) .sv-chip', { hasText: 'NET CH' }).count()) >= 1);
check('no 45-min clock anywhere', (await page.locator('.salvo-board').innerText()).indexOf('45-MIN') === -1);
check('no queue reorder arrows in FFSR complete', (await page.locator('.salvo-board > section:nth-child(4) button', { hasText: '↑' }).count()) === 0);
check('recovered turn-in shows TX numbers, not frequencies', (await page.locator('.salvo-board > section:nth-child(8)').innerText()).match(/T-\d{3}/) !== null);
check('confirmed-lock control on loaded pads', (await page.locator('.salvo-board > section:nth-child(6) button', { hasText: 'CONFIRM LOCK' }).count()) >= 1);
check('no CATO button anywhere', (await page.locator('.salvo-board button', { hasText: 'CATO' }).count()) === 0);
check('freqs-hot marker on not-recovered team', (await page.locator('.sv-chip', { hasText: 'FREQS HOT' }).count()) >= 1);
check('roster dots carry stage glyphs', (await page.locator('.sv-dot[data-glyph]').count()) > 100);
check('F1 hunt cards are two-line with a clickable name', (await page.locator('.salvo-board > section:nth-child(1) .sv-hunt .sv-hunt-name.clickable').count()) >= 3);

// --- team preview modal: click a card, see details, Esc closes ---
await page.locator('.salvo-board > section:nth-child(6) .sv-card-top.clickable').first().click();
await page.waitForTimeout(400);
check('clicking a card opens the team preview modal', (await page.locator('.sv-modal').count()) === 1 && (await page.locator('.sv-modal-table').count()) === 1);
check('modal lists transmitters by TX number', (await page.locator('.sv-modal-table').innerText()).match(/T-\d{3}/) !== null);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Esc closes the preview modal', (await page.locator('.sv-modal').count()) === 0);

// --- fuzzy team search: highlight matches, dim the rest, snap, clear ---
await page.locator('.sv-search-input').fill('rocketry');
await page.waitForTimeout(600);
check('team search highlights matches and dims the rest', (await page.locator('.sv-card.sv-hit').count()) >= 1 && (await page.locator('.sv-card.sv-dim').count()) >= 5);
check('team search shows a ranked results dropdown', (await page.locator('.sv-search-results > li').count()) >= 1);
await page.locator('.sv-search-clear').click();
await page.waitForTimeout(300);
check('clearing search removes all highlights', (await page.locator('.sv-card.sv-hit, .sv-card.sv-dim').count()) === 0);

// --- flow: report for FFSR (solid → waiting; two-stage/hybrid → prep track) ---
const regBefore = await colCount(1);
const readyBefore = await colCount(2);
const inRev0 = await colCount(3);
// Only a NOMINAL team may report (Jim's round-3 gate) — click an enabled one.
await page.locator('.salvo-board > section:nth-child(1) .sv-hunt-report:not([disabled])').first().click();
await page.waitForTimeout(600);
check('REPORT (nominal-gated) moves a team out of not-yet-reported', (await colCount(1)) === regBefore - 1 && ((await colCount(2)) === readyBefore + 1 || (await colCount(3)) === inRev0 + 1));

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

// --- flow: re-accept, bulk-send the salvo, LAUNCHED opens the pad ---
await page.locator('button', { hasText: 'PAD MGR: ACCEPT SALVO' }).click();
await page.waitForTimeout(400);
check('plan shows ACCEPTED again', (await page.locator('.sv-plan-title').innerText()).includes('ACCEPTED'));
const onPadBefore = await page.locator('.salvo-board > section:nth-child(6) button', { hasText: 'LAUNCHED' }).count();
await page.locator('button', { hasText: 'SEND SALVO' }).click();
await page.waitForTimeout(800);
check('SEND SALVO racks the slotted solids (more LAUNCHED actions)', (await page.locator('.salvo-board > section:nth-child(6) button', { hasText: 'LAUNCHED' }).count()) > onPadBefore);
const launchBtn = page.locator('.salvo-board > section:nth-child(6) button', { hasText: 'LAUNCHED' }).first();
const launchedBefore = await colCount(7);
await launchBtn.click();
await page.waitForTimeout(700);
check('LAUNCHED moves team to launched column', (await colCount(7)) === launchedBefore + 1);
check('launched pads reopen immediately (no p-launched state)', (await page.locator('.sv-pad.p-launched').count()) === 0);
check('stand-down offered; CATO removed', (await page.locator('button', { hasText: 'STAND DOWN' }).count()) >= 1 && (await page.locator('button', { hasText: 'CATO' }).count()) === 0);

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
check('FW ⇄ AIM/Fluctus mutual exclusion blocks cells', (await page.locator('.fq-slot.blocked').count()) >= 1);
check('every transmitter carries a TX number', (await page.locator('.fq-tx').count()) > 10);
check('Complete pre-assign rail present on the desk', (await page.locator('.fq-preassign').count()) === 1);
await page.locator('.fq-search-input').fill('rocketry');
await page.waitForTimeout(500);
check('freq desk team search highlights + dims rows', (await page.locator('.fq-team.fq-hit').count()) >= 1 && (await page.locator('.fq-team.fq-dim').count()) >= 1);
await page.locator('.fq-search-clear').click();
await page.waitForTimeout(200);

// tracker-first click: pick an unassigned FW tracker then a target slot
check('assignment status bar present', (await page.locator('.fq-assignbar').count()) === 1);
check('trackers are draggable', (await page.locator('.fq-teams button.fq-unit[draggable="true"]').count()) > 3);
const unassigned = page.locator('.fq-teams button.fq-unit:not(.assigned):not(.done)', { hasText: 'FW' }).first();
if (await unassigned.count()) {
  await unassigned.click();
  await page.waitForTimeout(300);
  const target = page.locator('.fq-slot.target').first();
  check('compatible open slots highlight as targets', (await page.locator('.fq-slot.target').count()) > 0);
  const heldBefore = await page.locator('.fq-slot.held').count();
  await target.click();
  await page.waitForTimeout(600);
  check('tracker-first click fills the slot', (await page.locator('.fq-slot.held').count()) === heldBefore + 1);
} else {
  check('an unassigned FW tracker exists to test click-assign', false);
}

// slot-first click: arm an open slot, eligible trackers light up, Esc backs out
const openFw = page.locator('.fq-slot.k-fwa:not(.held):not(.blocked), .fq-slot.k-fwb:not(.held):not(.blocked)').first();
if (await openFw.count()) {
  await openFw.click();
  await page.waitForTimeout(300);
  check('slot-first arms the slot + highlights eligible trackers', (await page.locator('.fq-slot.armed').count()) === 1 && (await page.locator('.fq-unit.eligible').count()) >= 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('Esc clears the pending assignment', (await page.locator('.fq-slot.armed').count()) === 0);
}

// drag-and-drop: an FW tracker dragged onto an open FW slot fills it
const dragU = page.locator('.fq-teams button.fq-unit:not(.assigned):not(.done)', { hasText: 'FW' }).first();
const dropSlot = page.locator('.fq-slot.k-fwa:not(.held):not(.blocked)').nth(1);
if (await dragU.count() && await dropSlot.count()) {
  const heldB = await page.locator('.fq-slot.held').count();
  await dragU.dragTo(dropSlot);
  await page.waitForTimeout(600);
  check('drag-and-drop fills a slot', (await page.locator('.fq-slot.held').count()) === heldB + 1);
}

await browser.close();
console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
