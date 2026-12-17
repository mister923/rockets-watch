#!/usr/bin/env node
/**
 * Walk every operator and public page of a running stack the way staff see it on
 * a laptop, and fail on page errors, failed requests or anything unreadable.
 *
 *   node scripts/dev-stack.mjs --port 8813 --state <snapshot.json>
 *   npm run test:app -- --base http://localhost:8813 --tokens .stack/tokens.json
 *
 *   --only <text>      pages whose name contains the text
 *   --shots <dir>      save a screenshot per page (keep it outside the repo)
 *   --suffix <text>    screenshot name suffix, e.g. before / after
 *   --tall             add a tall screenshot per page, to read what is below the fold
 *   --quick            1366x768 only
 *
 * Local stacks only: it refuses any host that is not localhost.
 */
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { auditPage } from './app-walk-audit.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);
const BASE = arg('base', 'http://localhost:8813').replace(/\/$/, '');
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) { console.error('test:app only runs against a local stack'); process.exit(2); }
const tokensPath = resolve(root, arg('tokens', '.stack/tokens.json'));
if (!existsSync(tokensPath)) { console.error(`no tokens at ${tokensPath}; start scripts/dev-stack.mjs first`); process.exit(2); }
const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
const GATE = readFileSync(join(root, 'src/lib/gate.ts'), 'utf8').match(/GATE_HASH\s*=\s*'([0-9a-f]{64})'/)?.[1] ?? '';
const only = arg('only', '');
const shots = arg('shots');
const suffix = arg('suffix', 'after');
if (shots) mkdirSync(shots, { recursive: true });

/** Broadcast art previewed inside an operator page, and the board stream's panel. */
const SKIP = '[data-stage], .graphic-layer, .preview-stage__stage, canvas, .landing-canvas';

const input = (tab, role) => ({ name: `input-${tab}`, path: `/input?tab=${tab}`, role, ready: '.input-tab.active' });
const manage = (section) => ({ name: `manage-${section}`, path: `/manage?section=${section}`, role: 'eventAdmin', ready: '.cx-page-head', themes: ['light'] });
const PAGES = [
  { name: 'landing', path: '/', ready: '.landing-actions' },
  input('freq', 'launchOps'), input('teams', 'registration'), input('rockets', 'registration'), input('pads', 'padManager'),
  input('queue', 'queueManager'), input('ops', 'launchOps'), input('results', 'launchOps'), input('voice', 'launchOps'),
  input('range', 'rso'), input('audit', 'eventAdmin'),
  { name: 'freq', path: '/freq', role: 'launchOps', ready: '.input-header' },
  ...['overview', 'teams', 'rockets', 'submissions', 'fees', 'checkpoints', 'rubrics', 'judges', 'scoring', 'sessions', 'awards'].map(manage),
  { name: 'judge', path: '/judge', role: 'judge', ready: '.cx-page-head', themes: ['light'] },
  { name: 'spectator', path: '/spectator', ready: '.sp-main' },
  { name: 'spectator-team', path: '/spectator', ready: '.sp-main', act: (p) => p.locator('.sp-team-row, .sp-team-list button').first().click() },
  { name: 'team-portal', path: '/team-portal', ready: '.portal-tabs', themes: ['light'] },
  { name: 'team-portal-rocket', path: '/team-portal', ready: '.portal-tabs', themes: ['light'], act: (p) => p.locator('.portal-tabs button').nth(1).click() },
  { name: 'team-portal-review', path: '/team-portal', ready: '.portal-tabs', themes: ['light'], act: (p) => p.locator('.portal-tabs button').nth(2).click() },
  { name: 'team-portal-manage', path: '/team-portal', role: 'captain', ready: '.portal-topbar', themes: ['light'] },
  { name: 'controller', path: '/controller', role: 'livestream', ready: '.preview-stage' },
  { name: 'control', path: `/control?gate=${GATE}`, ready: '.control-page' },
  { name: 'companion', path: '/companion', role: 'livestream', ready: 'button' },
  { name: 'field-voice', path: '/field-voice', role: 'padManager', ready: 'button' },
  { name: 'certificate', path: '/certificate', role: 'eventAdmin', ready: 'button' },
  { name: 'certificate-verify', path: '/certificate/verify', ready: 'body *' },
  { name: 'admin-events', path: '/admin/events', role: 'eventAdmin', ready: 'table, .in-card, .cx-card' },
  { name: 'dev-preview', path: '/dev-preview', role: 'livestream', ready: '.preview-stage' },
];

const failures = [];
const fail = (where, message) => { failures.push(`${where}: ${message}`); };

/** A real team captain session, minted with the local stack's published test secret. */
async function captainToken() {
  const headers = { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' };
  const state = await (await fetch(`${BASE}/api/db/state?event=irec-2026`, { headers })).json();
  const team = state.teams.find((t) => state.rockets.some((r) => r.teamId === t.id && r.ork)) ?? state.teams[0];
  const now = new Date().toISOString();
  const post = async (entity, row) => {
    const res = await fetch(`${BASE}/api/db/${entity}?event=irec-2026`, { method: 'POST', headers, body: JSON.stringify(row) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`could not create the test captain (${entity}: ${res.status} ${JSON.stringify(data)})`);
    return data.row ?? row;
  };
  const user = await post('users', { email: 'walk-captain@example.com', displayName: 'Walk Captain', kind: 'team', active: true, createdAt: now });
  await post('memberships', { id: `mem-${user.id}`, userId: user.id, role: 'teamCaptain', eventId: 'irec-2026', teamId: team.id, status: 'active', createdAt: now });
  const secret = readFileSync(join(root, 'scripts/dev-stack.mjs'), 'utf8').match(/const SECRET = '([^']+)'/)[1];
  const body = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

export async function openAs(browser, role, { theme = 'dark', viewport = { width: 1366, height: 768 } } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(([token, t]) => {
    if (token) localStorage.setItem('rw-auth-token', token);
    localStorage.setItem('rockets.theme', t);
    // Coach-mark tours are a first-visit popover; the walk is about the page.
    for (const id of ['manage-console', 'judge-overview', 'judge-score', 'team-inbox']) localStorage.setItem(`rw-coach-${id}`, '1');
  }, [role ? tokens[role] : null, theme]);
  // A state snapshot carries no uploaded files, so stand in for the ones it misses.
  await context.route('**/api/files/**', async (route) => {
    const res = await route.fetch().catch(() => null);
    if (res && res.status() !== 404) return route.fulfill({ response: res });
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#48607a"/><circle cx="320" cy="200" r="80" fill="#9fb4c8"/><rect x="200" y="300" width="240" height="180" fill="#9fb4c8"/></svg>' });
  });
  return context;
}

/** Collect everything the browser complains about while `page` is open. */
export function watch(page, sink) {
  page.on('pageerror', (e) => sink(`page error: ${e.message.slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) sink(`console: ${m.text().slice(0, 200)}`); });
  page.on('response', (r) => { if (r.status() >= 400) sink(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE, '').slice(0, 120)}`); });
  page.on('requestfailed', (r) => { const why = r.failure()?.errorText ?? ''; if (!/ERR_ABORTED/.test(why)) sink(`request failed ${why} ${r.url().replace(BASE, '').slice(0, 120)}`); });
}

async function walk() {
  tokens.captain ??= await captainToken();
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const sizes = flag('quick') ? [[1366, 768]] : [[1366, 768], [1440, 900]];
  const report = [];
  for (const p of PAGES.filter((x) => x.name.includes(only))) {
    for (const theme of p.themes ?? ['dark', 'light']) {
      for (const [width, height] of sizes) {
        const label = `${p.name} ${theme} ${width}x${height}`;
        const noise = new Set();
        const context = await openAs(browser, p.role, { theme, viewport: { width, height } });
        const page = await context.newPage();
        watch(page, (m) => noise.add(m));
        try {
          await page.goto(BASE + p.path, { waitUntil: 'load' });
          await page.locator(p.ready).first().waitFor({ timeout: 20000 });
          await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
          if (p.act) { await p.act(page); await page.waitForTimeout(500); }
          await page.waitForTimeout(600);
          const found = await page.evaluate(auditPage, { skip: SKIP });
          for (const f of found) { fail(label, `${f.kind} ${f.where} "${f.text}" ${f.detail}${f.count > 1 ? ` (x${f.count})` : ''}`); report.push({ page: p.name, theme, size: `${width}x${height}`, ...f }); }
          if (shots && width === 1366) {
            await page.screenshot({ path: join(shots, `${p.name}${theme === (p.themes ?? ['dark'])[0] ? '' : `-${theme}`}-${suffix}.png`) });
            if (flag('tall')) { await page.setViewportSize({ width, height: 2600 }); await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `${p.name}-${theme}-tall-${suffix}.png`) }); }
          }
        } catch (e) { fail(label, `could not open: ${e.message.split('\n')[0]}`); }
        for (const m of noise) fail(label, m);
        await context.close();
      }
    }
  }
  await browser.close();
  if (shots) writeFileSync(join(shots, `report-${suffix}.json`), JSON.stringify(report, null, 1));
}

await walk();
const lines = [...new Set(failures)];
for (const l of lines) console.log(`  x ${l}`);
console.log(lines.length ? `\n${lines.length} problems` : '\nevery page is clean');
process.exit(lines.length ? 1 : 0);
