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
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditPage } from './app-walk-audit.mjs';
import { arg, BASE, captainToken, flag, GATE, launch, openAs, tokens, watch } from './app-walk-lib.mjs';

const only = arg('only', '');
const shots = arg('shots');
const suffix = arg('suffix', 'after');
if (shots) mkdirSync(shots, { recursive: true });

/** Broadcast art previewed inside an operator page, and text over the landing animation, whose backdrop the audit cannot see. */
const SKIP = '[data-stage], .graphic-layer, .preview-stage__stage, canvas, .landing-canvas, .landing-hero-copy';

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
  { name: 'control', path: `/control?gate=${GATE}`, role: 'livestream', ready: '.control-page' },
  { name: 'companion', path: '/companion', role: 'livestream', ready: 'button' },
  { name: 'field-voice', path: '/field-voice', role: 'padManager', ready: 'button' },
  { name: 'certificate', path: '/certificate', role: 'eventAdmin', ready: 'button' },
  { name: 'certificate-verify', path: '/certificate/verify', ready: 'body *' },
  { name: 'admin-events', path: '/admin/events', role: 'eventAdmin', ready: 'table, .in-card, .cx-card' },
  { name: 'dev-preview', path: '/dev-preview', role: 'livestream', ready: '.preview-stage' },
];

const failures = [];
const fail = (where, message) => { failures.push(`${where}: ${message}`); };

async function walk() {
  tokens.captain ??= await captainToken();
  const browser = await launch();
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
