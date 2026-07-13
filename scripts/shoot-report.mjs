/**
 * shoot-report.mjs — render docs/feedback-response/report.html headlessly and
 * capture key regions, to sanity-check layout + annotation-pin placement.
 *   node scripts/shoot-report.mjs <outPrefix>
 */
import { chromium } from 'playwright-core';

const out = process.argv[2] || '/tmp/report-check';
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=gl-egl', '--enable-gpu', '--hide-scrollbars', '--allow-file-access-from-files'],
});
const page = await (await browser.newContext({ viewport: { width: 1180, height: 1000 } })).newPage();
await page.goto(`file://${process.cwd()}/docs/feedback-response/report.html`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const grab = async (name, locator) => {
  try {
    await locator.screenshot({ path: `${out}-${name}.png` });
    console.log('ok', name);
  } catch (e) {
    console.log('skip', name, e.message.split('\n')[0]);
  }
};
await page.screenshot({ path: `${out}-top.png`, clip: { x: 0, y: 0, width: 1180, height: 1000 } });
console.log('ok top');
const byId = (id) => page.locator('.item').filter({ has: page.locator(`.id:text-is("${id}")`) }).first();
for (const id of ['F3', 'F5', 'S1', 'S5', 'R1', 'Q1', 'Q3', 'Q4']) await grab(`item-${id.toLowerCase()}`, byId(id));
await browser.close();
