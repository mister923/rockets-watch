#!/usr/bin/env node
/**
 * Use every feature of a running local stack the way staff do, and check that
 * each change reaches the database and another open window.
 *
 *   npm run test:app:flows -- --base http://localhost:8813 --tokens .stack/tokens.json
 *   --only <text>   flows whose name contains the text
 *   --shots <dir>   on a failure, save what each open page showed
 *
 * It changes the stack's data: use a throw-away local stack (scripts/dev-stack.mjs).
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { arg, BASE, captainToken, GATE, launch, openAs, tokens, watch } from './app-walk-lib.mjs';
import { makeOrk } from '../src/ork/orkFixture.mjs';

const EVENT = 'irec-2026';
const only = arg('only', '');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const headers = { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' };
const db = async (event = EVENT) => (await fetch(`${BASE}/api/db/state?event=${event}`, { headers })).json();
/** Poll until the stored state satisfies `test`, so a slow save is not a failure but a lost one is. */
async function stored(what, test, event) {
  let seen;
  for (let i = 0; i < 40; i++) {
    const s = await db(event);
    seen = test(s);
    if (seen) return seen;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`never reached the database: ${what}`);
}
/** Change stored state directly, for data the snapshot lacks. */
async function seed(change) {
  const s = await db();
  change(s);
  const res = await fetch(`${BASE}/api/db/state?event=${EVENT}`, { method: 'PUT', headers: { ...headers, 'If-Match': String(s.version) }, body: JSON.stringify({ ...s, version: s.version + 1 }) });
  assert.equal(res.status, 200, 'seed');
}

const browser = await launch();
const open = [];
const noise = [];
async function visit(role, path, { size, theme = 'dark', dialogs = [], ready } = {}) {
  const context = await openAs(browser, role, { theme, viewport: size ?? { width: 1366, height: 768 } });
  // Nothing here may send mail: answer the mail endpoint in the browser.
  await context.route('**/api/email**', (r) => r.fulfill({ json: { ok: true } }));
  const page = await context.newPage();
  open.push(context);
  watch(page, (m) => noise.push(m));
  page.said = [];
  // Confirm everything unless the flow says otherwise; prompts get the next scripted answer.
  page.on('dialog', async (d) => {
    page.said.push(d.message());
    const answer = dialogs.length ? dialogs.shift() : true;
    if (answer === false) await d.dismiss();
    else await d.accept(typeof answer === 'string' ? answer : undefined);
  });
  // The page shows built-in sample data until the first answer; acting before that would be lost.
  const loaded = page.waitForResponse((r) => r.url().includes('/api/db/state') && r.ok(), { timeout: 20000 }).catch(() => null);
  await page.goto(BASE + path, { waitUntil: 'load' });
  if (!/verify|admin\/events/.test(path)) { await loaded; await page.waitForTimeout(400); }
  if (ready) await page.locator(ready).first().waitFor({ timeout: 20000 });
  page.setDefaultTimeout(12000);
  return page;
}
const pickTeam = async (page, root, text) => {
  await root.locator('.ts-trigger').first().click();
  await page.locator('.ts-search').fill(text);
  await page.locator('.ts-pop [role=option]').first().click();
};
const label = (t) => `${t.teamNumber ? `#${t.teamNumber} ` : ''}${t.teamName}`;

const flows = [];
const flow = (name, run) => flows.push({ name, run });

flow('freq: assign and release', async () => {
  const s0 = await db();
  const rocket = s0.rockets.find((r) => s0.pads.some((p) => p.currentTeamId === r.teamId && p.status !== 'launched'));
  await seed((s) => {
    const r = s.rockets.find((x) => x.id === rocket.id);
    r.radios = [{ id: 'flow-radio', section: 'rocket', kind: 'cots_gps', gpsType: 'FW', txNumber: 1 }, { id: 'flow-srad', section: 'payload', kind: 'srad_900', bandGhz: 0.9, bandwidthMhz: 1, txNumber: 2 }];
  });
  const page = await visit('launchOps', '/input?tab=freq', { ready: '.fq-wrap' });
  const other = await visit('rso', '/freq', { ready: '.fq-wrap' });
  const team = s0.teams.find((t) => t.id === rocket.teamId);
  // On the desk only teams in the salvo show; find ours through the pre-assign list when it is not there.
  const row = (p) => p.locator('.fq-team', { hasText: team.teamName }).first();
  if (!(await row(page).isVisible())) await page.locator('.fq-preassign summary').click();
  await row(page).locator('button').first().click();
  await page.locator('.fq-slot:not([disabled]):not(.held)').first().click();
  const got = await stored('frequency', (s) => s.rockets.find((r) => r.id === rocket.id).radios[0].assignedSlotId);
  await other.locator('.fq-slot.held').first().waitFor();
  await page.locator('.fq-slot.held').first().click();
  await stored('release', (s) => !s.rockets.find((r) => r.id === rocket.id).radios[0].assignedSlotId);
  await other.locator('.fq-slot.held').first().waitFor({ state: 'detached' });
  return `slot ${got}`;
});

flow('queue: add, reorder, status, remove', async () => {
  const s0 = await db();
  const team = s0.teams.find((t) => !s0.assignments.some((a) => a.teamId === t.id) && s0.rockets.filter((r) => r.teamId === t.id).length === 1);
  const page = await visit('queueManager', '/input?tab=queue', { ready: '.in-queue' });
  const other = await visit('launchOps', '/input?tab=queue', { ready: '.in-queue' });
  await pickTeam(page, page.locator('.in-bar'), team.teamName);
  await page.getByRole('button', { name: '+ ADD TO QUEUE' }).click();
  const a = await stored('queued team', (s) => s.assignments.find((x) => x.teamId === team.id));
  assert.equal(a.status, 'queued');
  const row = (p) => p.locator('.queue-row', { hasText: team.teamName });
  await row(other).waitFor();
  const before = a.queuePosition;
  await row(page).getByRole('button', { name: 'Move up' }).click();
  await stored('new position', (s) => s.assignments.find((x) => x.id === a.id).queuePosition !== before);
  await row(page).getByLabel('Queue status').selectOption('on_deck');
  await stored('on deck', (s) => s.assignments.find((x) => x.id === a.id).status === 'on_deck');
  await row(page).getByRole('button', { name: 'REMOVE' }).click();
  await stored('removed', (s) => !s.assignments.some((x) => x.id === a.id));
  await row(other).waitFor({ state: 'detached' });
  return label(team);
});

flow('pads: assign, move, scrub, clear', async () => {
  const s0 = await db();
  const free = s0.pads.filter((p) => p.status === 'open' && !p.currentTeamId);
  const team = s0.teams.find((t) => !s0.pads.some((p) => p.currentTeamId === t.id) && !s0.flights.some((f) => f.teamId === t.id) && s0.rockets.filter((r) => r.teamId === t.id).length === 1);
  const page = await visit('padManager', '/input?tab=pads', { ready: '.in-pad-grid' });
  const other = await visit('rso', '/input?tab=pads', { ready: '.in-pad-grid' });
  const card = (p, pad) => p.locator('.in-card.pad').filter({ has: p.locator('.in-pad-label', { hasText: new RegExp(`^${pad.label}$`) }) });
  await pickTeam(page, card(page, free[0]), team.teamName);
  await card(page, free[0]).getByRole('button', { name: 'ASSIGN' }).click();
  await stored('pad assignment', (s) => s.pads.find((p) => p.id === free[0].id).currentTeamId === team.id);
  await card(other, free[0]).locator('.in-pad-current', { hasText: team.teamName }).waitFor();
  assert.ok(await card(page, free[0]).getByRole('button', { name: /LAUNCH/ }).isDisabled(), 'a pad manager cannot record a launch');
  await pickTeam(page, card(page, free[1]), team.teamName);
  await card(page, free[1]).getByRole('button', { name: 'ASSIGN' }).click();
  await stored('one pad per team', (s) => s.pads.filter((p) => p.currentTeamId === team.id).length === 1 && s.pads.find((p) => p.id === free[1].id).currentTeamId === team.id);
  await card(page, free[1]).getByRole('button', { name: 'MARK SCRUBBED' }).click();
  await stored('scrub', (s) => s.assignments.find((a) => a.teamId === team.id)?.status === 'scrubbed');
  await card(page, free[1]).getByRole('button', { name: 'CLEAR PAD' }).click();
  await stored('cleared pad', (s) => !s.pads.some((p) => p.currentTeamId === team.id));
  return `${label(team)} on ${free[0].label} then ${free[1].label}`;
});

flow('pads: launch, then enter the result', async () => {
  const s0 = await db();
  const pad = s0.pads.find((p) => p.currentTeamId && p.currentRocketId && p.status === 'assigned' && !s0.flights.some((f) => f.teamId === p.currentTeamId));
  const team = s0.teams.find((t) => t.id === pad.currentTeamId);
  const page = await visit('launchOps', '/input?tab=pads', { ready: '.in-pad-grid' });
  const card = page.locator('.in-card.pad').filter({ has: page.locator('.in-pad-label', { hasText: new RegExp(`^${pad.label}$`) }) });
  await card.getByRole('button', { name: /LAUNCH FROM PAD/ }).click();
  const flight = await stored('flight', (s) => s.flights.find((f) => f.teamId === team.id));
  assert.ok(!Number.isNaN(Date.parse(flight.launchTime)), 'launch time is a real time');
  assert.ok(await card.getByRole('button', { name: /LAUNCH FROM PAD/ }).isDisabled(), 'no second launch');
  await page.getByRole('button', { name: 'RESULTS', exact: true }).click();
  const row = page.locator('details.in-card', { hasText: team.teamName });
  await row.locator('summary').click();
  await row.getByLabel('Official (ft)').fill('9876');
  await row.getByLabel('Official altitude').focus();
  const done = await stored('altitude', (s) => s.flights.find((f) => f.id === flight.id && f.officialAltitudeFt === 9876));
  assert.equal(done.officialAltitude, '9,876 FT');
  const fans = await visit(null, '/spectator', { ready: '.sp-main' });
  await fans.locator('.sp-board', { hasText: '9,876 FT' }).waitFor();
  return `${label(team)} from ${pad.label}`;
});

flow('ops: hold and advance', async () => {
  const page = await visit('launchOps', '/input?tab=ops', { ready: '.in-table', dialogs: ['Wind gusts'] });
  const s0 = await db();
  const row = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Advance' }) }).first();
  const team = (await row.locator('strong').innerText()).trim();
  const t = s0.teams.find((x) => x.teamName === team);
  const held = page.locator('tbody tr', { hasText: team }).first();
  const step = (await db()).assignments.find((x) => x.teamId === t.id).opsStepKey;
  await row.getByRole('button', { name: 'Hold' }).click();
  await stored('hold', (s) => s.assignments.find((x) => x.teamId === t.id).status === 'hold');
  await held.getByRole('button', { name: 'Clear hold' }).click();
  await held.getByRole('button', { name: 'Advance' }).click();
  const next = await stored('next step', (s) => { const x = s.assignments.find((y) => y.teamId === t.id); return x.opsStepKey !== step && x.opsStepKey; });
  return `${team}: ${step} → ${next}`;
});

flow('range: status reaches spectators', async () => {
  const page = await visit('rso', '/input?tab=range', { ready: '.in-grid' });
  const fans = await visit(null, '/spectator', { ready: '.sp-main' });
  await page.getByLabel('Status').first().selectOption('wind_check');
  await page.getByLabel('Message').fill('Gusts on the north range');
  await page.getByLabel('Message').blur();
  await stored('range', (s) => s.range.status === 'wind_check' && s.range.message === 'Gusts on the north range');
  await fans.locator('.sp-header', { hasText: 'Gusts on the north range' }).waitFor();
  assert.ok(await page.getByLabel('Name').isDisabled(), 'event details are locked for the RSO');
  return 'ok';
});

flow('teams and rockets: edits show in another window', async () => {
  const team = (await db()).teams.find((t) => t.teamName && !/["\\]/.test(t.teamName));
  const page = await visit('registration', '/input?tab=teams', { ready: '.in-search' });
  const other = await visit(null, '/spectator', { ready: '.sp-main' });
  await page.locator('.in-search').fill(team.teamName);
  const row = page.locator('details.in-card', { hasText: team.teamName }).first();
  await row.locator('summary').click();
  const name = `${team.teamName} X`;
  const field = row.getByLabel('Team name');
  await field.fill(name);
  await field.blur();
  await stored('team name', (s) => s.teams.find((t) => t.id === team.id).teamName === name);
  await other.getByText(name).first().waitFor();
  return name;
});

flow('portal: submit, request changes, approve', async () => {
  const name = `Flow Test Rocketry ${Date.now() % 100000}`;
  const page = await visit(null, '/team-portal', { ready: '.portal-tabs', theme: 'light' });
  await page.getByLabel('Team name').fill(name);
  await page.getByLabel(/^Team number/).fill('998');
  await page.getByLabel(/University/).first().fill('Flow University');
  await page.getByLabel(/^Competition category|^Category/).selectOption({ index: 1 });
  await page.locator('input[type=email]').first().fill('flow@example.com');
  await page.locator('input[capture=user]').setInputFiles({ name: 'badge.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('.portal-tabs button').nth(1).click();
  await page.locator('input[accept=".ork"]').setInputFiles({ name: 'flow.ork', mimeType: 'application/octet-stream', buffer: Buffer.from(makeOrk({ name: 'Flow Rocket', apogee: 3100, designation: 'M1939W' })) });
  await page.locator('input').filter({ hasText: '' }).first().waitFor({ state: 'attached' });
  await page.getByLabel('Rocket name').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.portal-field input')].some((i) => i.value === 'Flow Rocket'));
  await page.locator('.portal-tabs button').nth(2).click();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  const sub = await stored('submission', (s) => s.submissions.find((x) => x.fields.teamName === name));
  const desk = await visit('eventAdmin', '/manage?section=submissions', { ready: '.cx-page-head', theme: 'light' });
  const row = desk.locator('tr', { hasText: name });
  await row.getByRole('button', { name: 'Review' }).click();
  await desk.locator('.sd-flag').first().click();
  await desk.locator('.sd-staged .sd-note').fill('Please give the full name');
  await desk.getByRole('button', { name: /change request/ }).click();
  await stored('change request', (s) => s.submissions.find((x) => x.id === sub.id).changeRequests?.length === 1);
  await desk.getByRole('button', { name: 'Approve', exact: true }).click();
  const team = await stored('approved team', (s) => s.teams.find((t) => t.teamName === name));
  const s = await stored('its rocket', (x) => x.rockets.some((r) => r.teamId === team.id && r.ork) && x);
  return `${name}, rocket ${s.rockets.find((r) => r.teamId === team.id).rocketName}`;
});

flow('fees: record a payment', async () => {
  const s0 = await db();
  const fee = s0.fees?.[0];
  const team = s0.teams.find((t) => !(s0.payments ?? []).some((p) => p.teamId === t.id));
  const page = await visit('eventAdmin', '/manage?section=fees', { ready: '.in-table', theme: 'light' });
  const pay = page.getByLabel(`${fee.label} for ${team.teamName}`, { exact: true }).first();
  await pay.selectOption('paid');
  await stored('payment', (s) => s.payments.some((p) => p.teamId === team.id && p.status === 'paid'));
  const team1 = await visit('captain', '/team-portal', { theme: 'light' });
  await team1.locator('.portal-tabs, .portal-home, main').first().waitFor();
  return label(team);
});

flow('portal: a captain edits their own team', async () => {
  const page = await visit('captain', '/team-portal', { theme: 'light' });
  if (await page.locator('.portal-mode button', { hasText: /manage/i }).count()) await page.locator('.portal-mode button', { hasText: /manage/i }).click();
  const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${tokens.captain}` } })).json();
  const { teamId } = me.memberships[0];
  const open = async (name) => {
    if (await page.getByRole('button', { name: '← Home' }).count()) await page.getByRole('button', { name: '← Home' }).first().click();
    await page.getByRole('button', { name, exact: true }).first().click();
  };
  const mark = `Flow ${Date.now() % 100000}`;
  await open('Team & waivers');
  await page.getByLabel(/Fun fact/i).fill(mark);
  assert.ok(await page.getByLabel('Division').isDisabled(), 'the division is read-only');
  await page.getByRole('button', { name: 'Save team info' }).click();
  await stored('fun fact', (s) => s.teams.find((t) => t.id === teamId).funFact === mark);
  await page.getByText('Saved ✓').waitFor();
  await page.locator('.portal-uploads input[type=file]').first().setInputFiles({ name: 'team.png', mimeType: 'image/png', buffer: PNG });
  await stored('team photo', (s) => s.media.some((m) => m.ownerId === teamId && m.fileName === 'team.png'));
  await page.getByText('your photo is now live').waitFor();
  await open('Rocket & flight');
  await page.getByLabel('Payload').fill(mark);
  assert.ok(await page.getByLabel('Motor type').isDisabled(), 'the motor type is read-only');
  await page.getByRole('button', { name: 'Save rocket info' }).click();
  await stored('payload', (s) => s.rockets.find((r) => r.teamId === teamId).payload === mark);
  await page.getByText('Saved ✓').waitFor();
  await open('Launch-day status');
  await page.getByText('Range staff update this').waitFor();
  return mark;
});

flow('checkpoints: a captain submits, registration passes it', async () => {
  const s0 = await db();
  const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${tokens.captain}` } })).json();
  const teamId = me.memberships[0].teamId;
  const cp = s0.checkpoints.find((c) => c.submissionType !== 'rubric' && !(s0.checkpointSubmissions ?? []).some((x) => x.teamId === teamId && x.checkpointId === c.id));
  assert.ok(cp, 'every checkpoint is already handed in; start the stack with --reset');
  const page = await visit('captain', '/team-portal', { theme: 'light' });
  if (await page.locator('.portal-mode button', { hasText: /manage/i }).count()) await page.locator('.portal-mode button', { hasText: /manage/i }).click();
  await page.getByRole('button', { name: 'Progress reports' }).click();
  const box = page.locator('details.in-card', { hasText: cp.name }).first();
  if ((await box.getAttribute('open')) === null) await box.locator('summary').click();
  for (const i of await box.locator('input[type=text], input:not([type]), textarea').all()) if (!(await i.inputValue())) await i.fill('Flow answer');
  for (const i of await box.locator('input[type=number]').all()) if (!(await i.inputValue())) await i.fill('12');
  for (const i of await box.locator('input[type=email]').all()) if (!(await i.inputValue())) await i.fill('flow@example.com');
  for (const i of await box.locator('input[type=url]').all()) if (!(await i.inputValue())) await i.fill('https://example.com');
  for (const i of await box.locator('input[type=date]').all()) if (!(await i.inputValue())) await i.fill('2026-05-01');
  for (const i of await box.locator('select').all()) if (!(await i.inputValue())) await i.selectOption({ index: 1 });
  for (const i of await box.locator('input[type=checkbox]').all()) await i.check();
  for (const i of await box.locator('input[type=file]').all()) {
    const ork = /ork/.test((await i.getAttribute('accept')) ?? '');
    await i.setInputFiles(ork ? { name: 'cp.ork', mimeType: 'application/octet-stream', buffer: Buffer.from(makeOrk({ name: 'Flow Rocket', apogee: 3100, designation: 'M1939W' })) } : { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await page.waitForTimeout(500);
  }
  await box.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.waitForTimeout(800);
  const complaint = await box.locator('.portal-orkerr').innerText().catch(() => '');
  const sub = await stored(`checkpoint submission ${complaint}`, (s) => s.checkpointSubmissions.find((x) => x.checkpointId === cp.id && x.status === 'submitted'));
  const desk = await visit('eventAdmin', '/manage?section=checkpoints', { ready: '.cx-page-head', theme: 'light' });
  await desk.locator('.in-btn', { hasText: cp.name }).first().click();
  const team = s0.teams.find((t) => t.id === sub.teamId);
  const card = desk.locator('details.in-card', { hasText: team.teamName }).first();
  await card.locator('summary').click();
  await card.getByRole('button', { name: /^Pass/ }).click();
  await stored('passed', (s) => s.checkpointSubmissions.find((x) => x.id === sub.id).status === 'passed');
  return `${cp.name}: ${label(team)}`;
});

flow('judging: assign, score, recompute, publish', async () => {
  const s0 = await db();
  const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${tokens.judge}` } })).json();
  const email = me.user?.email ?? me.email;
  const judgeId = me.user?.id ?? me.id;
  const team = s0.teams.find((t) => !(s0.scoreSheets ?? []).some((x) => x.teamId === t.id));
  const desk = await visit('eventAdmin', '/manage?section=judges', { ready: '.cx-card', theme: 'light' });
  const who = desk.locator('details.cx-card').filter({ hasText: new RegExp(email.split('@')[0], 'i') }).first();
  await who.locator('summary').click();
  await who.locator('input').first().fill(team.teamName);
  await who.locator('label, [role=option], li, button').filter({ hasText: team.teamName }).first().click();
  await stored('assignment', (s) => s.judgeAssignments.some((a) => a.judgeId === judgeId && a.teamId === team.id));
  const judge = await visit('judge', '/judge', { ready: '.jd-groups', theme: 'light' });
  await judge.locator('tr, li, .jd-row').filter({ hasText: team.teamName }).locator('.jd-open-btn').first().click();
  const sliders = judge.locator('.cx-slider input[type=range]');
  await sliders.first().waitFor();
  const n = await sliders.count();
  for (let i = 0; i < n; i++) { await sliders.nth(i).focus(); await judge.keyboard.press('End'); }
  for (const b of await judge.getByRole('button', { name: /^Pass \(/ }).all()) await b.click();
  await judge.getByPlaceholder(/Constructive feedback/).fill('Good work');
  await judge.locator('.jd-submit').click();
  const sheet = await stored('score sheet', (s) => s.scoreSheets.find((x) => x.teamId === team.id && x.judgeId === judgeId && x.status === 'submitted'));
  const rubric = s0.rubrics.find((r) => r.component === sheet.component);
  const max = rubric?.sections.flatMap((x) => x.criteria).reduce((t, c) => t + c.maxPoints, 0);
  const total = sheet.lines.reduce((t, l) => t + l.points, 0);
  if (max) assert.equal(total, max, 'every criterion was saved');
  const score = await visit('eventAdmin', '/manage?section=scoring', { ready: '.cx-standings', theme: 'light' });
  await score.getByRole('button', { name: 'Recompute all' }).click();
  const done = await stored('team score', (s) => s.teamScores?.find((t) => t.teamId === team.id && t.computed));
  await score.getByRole('button', { name: 'Publish all' }).click();
  await stored('published', (s) => s.teamScores.find((t) => t.teamId === team.id).status === 'published' || s.teamScores.find((t) => t.teamId === team.id).publishedAt);
  return `${label(team)} ${total}/${max ?? '?'} → ${JSON.stringify(done.computed.finalScore)}`;
});

flow('sessions and awards', async () => {
  let page = await visit('eventAdmin', '/manage?section=sessions', { ready: '.in-card', theme: 'light' });
  const name = `Flow podium ${Date.now() % 100000}`;
  await page.getByPlaceholder('Session name').fill(name);
  await page.locator('.in-card select').first().selectOption('podium');
  await page.getByPlaceholder('Session name').locator('xpath=..').getByRole('button').first().click();
  await stored('session', (s) => s.sessions?.some((x) => x.name === name));
  page = await visit('eventAdmin', '/manage?section=awards', { ready: '.in-card', theme: 'light' });
  await page.getByRole('button', { name: '+ Team Sportsmanship' }).or(page.getByRole('button', { name: /^\+ / })).first().click();
  const award = await stored('award', (s) => s.awards?.find((a) => !a.winnerTeamId));
  const row = page.locator('.in-bar').filter({ has: page.getByLabel(`Remove ${award.name}`) }).last();
  await pickTeam(page, page.locator('.in-card').first().locator('.in-bar', { has: page.getByLabel(`Remove ${award.name}`) }).first(), 'a');
  await stored('winner', (s) => s.awards.find((a) => a.id === award.id).winnerTeamId);
  await page.locator('.in-card').first().locator('.in-bar', { has: page.getByLabel(`Remove ${award.name}`) }).first().getByRole('button', { name: 'Finalize' }).first().click();
  await stored('final award', (s) => s.awards.find((a) => a.id === award.id).status === 'final');
  return `${name}, ${award.name}`;
});

flow('graphics: preview, take, reload, out', async () => {
  const ctl = await visit('livestream', '/controller', { ready: '.ctl__tpl-name', size: { width: 1440, height: 900 } });
  const air = await visit('livestream', `/overlay?gate=${GATE}`, { size: { width: 1920, height: 1080 } });
  await ctl.locator('.ctl__group button', { hasText: 'World Clock' }).click();
  const layers = air.locator('.graphic-layer');
  assert.equal(await layers.count(), 0, 'the overlay starts clear');
  await ctl.locator('.cue-take').click();
  await layers.first().waitFor();
  await ctl.reload();
  await ctl.locator('.ctl__layer-row').first().waitFor();
  await ctl.locator('.ctl__layer-row').first().getByRole('button', { name: 'OUT' }).click();
  await layers.first().waitFor({ state: 'detached' });
  return 'clock taken, survived a controller reload, taken out';
});

flow('companion and model control drive the overlay', async () => {
  const air = await visit('livestream', `/overlay?gate=${GATE}`, { size: { width: 1920, height: 1080 } });
  const layers = air.locator('.graphic-layer');
  const deck = await visit('livestream', '/companion', { ready: '.comp-key' });
  if (!(await deck.locator('.comp-key', { hasText: 'World Clock' }).count())) {
    await deck.locator('.comp-key').first().click({ button: 'right' });
    if (!(await deck.locator('.comp-picker').count())) await deck.locator('.comp-key--empty').first().click();
    await deck.locator('.comp-picker__item', { hasText: 'World Clock' }).click();
  }
  await deck.locator('.comp-key', { hasText: 'World Clock' }).first().click();
  await layers.first().waitFor();
  const ctl = await visit('livestream', '/controller', { ready: '.ctl__tpl-name' });
  await ctl.locator('.cue-clear').click();
  await layers.first().waitFor({ state: 'detached' });
  const model = await visit('livestream', `/control?gate=${GATE}`, { ready: '.cue-play' });
  await model.locator('.cue-play').click();
  await layers.first().waitFor();
  await model.locator('.cue-reset').click();
  await ctl.locator('.cue-clear').click();
  await layers.first().waitFor({ state: 'detached' });
  return 'deck key and model intro taken and cleared';
});

flow('certificate: issue without email, then verify', async () => {
  const page = await visit('eventAdmin', `/certificate?gate=${GATE}`, { ready: '.cert-card' });
  await page.locator('.cert-paste summary').click();
  await page.locator('.cert-paste textarea').fill('name,email\nFlow Tester,flow@example.com');
  await page.locator('.cert-paste button').first().click().catch(() => {});
  await page.locator('.cert-table tbody tr').first().waitFor();
  await page.locator('.cert-actions-row .cert-btn:not(.primary)').last().click();
  const download = page.waitForEvent('download', { timeout: 60000 });
  await page.locator('.cert-confirm .cert-btn.primary').click();
  const file = await download;
  const serial = (await page.locator('.cert-serial').first().innerText()).trim();
  const check = await visit(null, `/certificate/verify?s=${encodeURIComponent(serial)}`, { ready: '.cert-verify-card' });
  await check.locator('.cert-verify-details', { hasText: 'Flow Tester' }).waitFor();
  return `${serial} (${file.suggestedFilename()})`;
});

flow('events: create from the IREC preset', async () => {
  const name = `Flow Event ${Date.now() % 100000}`;
  const page = await visit('superAdmin', '/admin/events', { ready: '.input-body' });
  await page.getByPlaceholder('IREC 2027').fill(name);
  const preset = page.locator('select').nth(1);
  const options = await preset.locator('option').evaluateAll((o) => o.map((x) => x.value));
  await preset.selectOption(options.find((v) => v && v !== 'none') ?? options[0]);
  await page.locator('.in-btn.primary').first().click();
  const row = page.locator('tr, .in-card, li').filter({ hasText: name }).last();
  await row.waitFor();
  const events = await (await fetch(`${BASE}/api/db/events`, { headers })).json();
  const ev = events.find((e) => e.name === name);
  assert.ok(ev, 'event stored');
  await stored('preset content', (s) => s.checkpoints?.length && s.rubrics?.length && s.fees?.length, ev.id);
  assert.ok((await db()).teams.length > 100, 'the running event is untouched');
  return ev.id;
});

flow('view only: roles cannot edit what the server would refuse', async () => {
  const page = await visit('judge', '/input?tab=pads', { ready: '.input-tab.active' });
  await page.locator('.in-viewonly').first().waitFor();
  assert.equal(await page.getByRole('button', { name: 'ASSIGN' }).first().isDisabled(), true);
  return (await page.locator('.in-viewonly').first().innerText()).trim();
});

// ---- run ----
tokens.captain ??= await captainToken();
let bad = 0;
const shots = arg('shots');
if (shots) mkdirSync(shots, { recursive: true });
async function snap(name) {
  if (!shots) return;
  let i = 0;
  for (const c of open) for (const p of c.pages()) await p.screenshot({ path: join(shots, `${name.replace(/[^a-z]+/gi, '-').slice(0, 24)}-${i++}.png`) }).catch(() => {});
}
for (const f of flows.filter((x) => x.name.includes(only))) {
  noise.length = 0;
  let line;
  try { line = `  ok ${f.name}: ${await f.run()}`; } catch (e) { bad++; await snap(f.name); line = `  x  ${f.name}: ${e.message.split('\n').slice(0, 3).join(' ')} @ ${e.stack.match(/test-app-flows\.mjs:(\d+)/)?.[1] ?? ''}`; }
  if (shots && line.startsWith('  x')) for (const c of open) for (const p of c.pages()) if (p.said?.length) line += `\n     said: ${p.said.join(' | ')}`;
  console.log(line);
  for (const m of new Set(noise)) { bad++; console.log(`     x ${m}`); }
  for (const c of open.splice(0)) await c.close();
}
await browser.close();
console.log(bad ? `\n${bad} problems` : '\nevery flow works');
process.exit(bad ? 1 : 0);
