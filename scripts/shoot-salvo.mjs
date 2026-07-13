/**
 * shoot-salvo.mjs — headless screenshots of the salvo board / freq console for
 * the feedback-response report. Reuses the demo pipeline's Chrome recipe
 * (headless + EGL-ANGLE GPU flags, gate bypassed via localStorage).
 *
 *   node scripts/shoot-salvo.mjs <outDir> <prefix> [base] [event]
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const [, , outDirArg, prefix = 'shot', base = 'http://localhost:5173', event = 'salvo-demo'] = process.argv;
const outDir = outDirArg || 'docs/feedback-response/img';
mkdirSync(outDir, { recursive: true });

const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';
const CHROME = '/usr/bin/google-chrome';
const ARGS = ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars'];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
const ctx = await browser.newContext({ viewport: { width: 3560, height: 1440 }, deviceScaleFactor: 1.4 });
await ctx.addInitScript(`localStorage.setItem('rw-gate-v1', '${GATE_HASH}');`);
const page = await ctx.newPage();

const out = (name) => path.join(outDir, `${prefix}-${name}.png`);
const shoot = async (name, locator) => {
  try {
    if (locator) await locator.screenshot({ path: out(name) });
    else await page.screenshot({ path: out(name), fullPage: true });
    console.log('✓', out(name));
  } catch (e) {
    console.log('✗', name, e.message.split('\n')[0]);
  }
};

await page.goto(`${base}/salvo?event=${event}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

// Whole wall board + summary + roster
await shoot('board-full', page.locator('.salvo-board'));
await shoot('summary', page.locator('.sv-summary'));
await shoot('roster', page.locator('details.in-card').first());
await shoot('page');

// Each pipeline column, by position (works pre- and post-refactor)
const cols = page.locator('.salvo-board > section');
const n = await cols.count();
for (let i = 0; i < n; i++) {
  const head = await cols.nth(i).locator('h4').first().innerText().catch(() => `col${i}`);
  const slug = head.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  await shoot(`col-${i + 1}-${slug}`, cols.nth(i));
}

// Frequency console (post-refactor; silently skipped if the route 404s)
await page.goto(`${base}/freq?event=${event}`, { waitUntil: 'networkidle' }).catch(() => {});
await page.waitForTimeout(1500);
if (await page.locator('.fq-wrap').count()) {
  await shoot('freq-page');
  for (const [name, sel] of [
    ['freq-cots', '.fq-cots'],
    ['freq-srad', '.fq-srad'],
    ['freq-highband', '.fq-highband'],
    ['freq-teams', '.fq-teams'],
  ]) {
    if (await page.locator(sel).count()) await shoot(name, page.locator(sel).first());
  }
}

await browser.close();
console.log('done');
