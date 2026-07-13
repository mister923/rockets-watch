export default {
  id: '04-assign',
  dwell: [4, 3],
  chapter: { num: 4, title: 'Judging', subtitle: 'Assignment, review, feedback' },
  url: '/manage?section=judges',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.cx-app',
  setup: async ({ page }) => {
    // Belt-and-braces: no coach tour renders on this section, but keep the
    // flag set in case a nav lands on Overview.
    await page.evaluate(() => localStorage.setItem('rw-coach-manage-console', '1'));
    await page.waitForSelector('.cx-judge-chips', { timeout: 15000 });
  },
  beats: [
    {
      vo: 'Judging starts with assignment. The console distributes judges across teams and components — technical reports, on-site inspections, podium sessions — automatically, and it is all adjustable.',
      run: async ({ page, ui }) => {
        await ui.caption('Judge assignment');
        // The judge roster with per-judge assignment counts.
        await ui.spotlight('.cx-judge-chips');
        await page.waitForTimeout(2800);
        await ui.spotlightOff();
        // "…across teams and components" → the component picker.
        await ui.glide('.cx-row.cx-between select');
        await page.waitForTimeout(1800);
        // "…and it is all adjustable" → open Rivera's team list (read-only
        // expand; do NOT touch Distribute all / Seed / checkboxes). Judge order
        // follows the users table, so Rivera may sit below the fold — scroll first.
        const summary = page.locator('details.cx-card summary:has-text("Rivera")');
        const sbox = await summary.boundingBox();
        if (sbox && (sbox.y > 820 || sbox.y < 120)) {
          await page.mouse.move(960, 560, { steps: 10 });
          await ui.scroll(sbox.y - 460, { steps: 9, delay: 50 });
        }
        await ui.glideClick('details.cx-card summary:has-text("Rivera")');
        await page.waitForSelector('details[open] .mts-list', { timeout: 5000 });
        // Bring the freshly-opened team list fully on screen (cursor is on the
        // summary, so this wheels the console shell, not the inner list)…
        await ui.scroll(280, { steps: 6, delay: 55 });
        await page.waitForTimeout(500);
        // …then browse the checkbox list itself.
        const mts = await page.locator('details[open] .mts-list').first().boundingBox();
        if (mts) {
          const cy = Math.min(mts.y + mts.height / 2, 1020);
          await page.mouse.move(mts.x + mts.width / 2, cy, { steps: 14 });
          await ui.scroll(320, { steps: 7, delay: 70 });
        }
      },
    },
    {
      vo: 'Admins can also see the platform as any user. Let us view as a judge.',
      run: async ({ page, ui }) => {
        await ui.caption('View as any user');
        await ui.glideClick('.va-picker > button');
        await page.waitForSelector('.va-pop .va-search', { timeout: 5000 });
        await page.waitForTimeout(400);
        await ui.type('rivera', { delay: 80 }); // va-search autofocuses
        await page.waitForTimeout(700);
        // Pick Dr. Elena Rivera ON CAMERA → impersonation banner appears.
        await ui.glideClick('.va-opt:has-text("Rivera")');
      },
    },
  ],
};
