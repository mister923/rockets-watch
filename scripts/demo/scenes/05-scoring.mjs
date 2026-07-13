export default {
  id: '05-scoring',
  dwell: [3, 4, 3],
  chapter: { num: 5, title: 'Scoring', subtitle: 'The IREC engine, ledgers, awards' },
  url: '/manage?section=scoring',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.cx-app',
  setup: async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('rw-coach-manage-console', '1'));
    await page.waitForSelector('.cx-standings', { timeout: 15000 });
  },
  beats: [
    {
      vo: 'Every sheet feeds the scoring engine — the same IREC rules used on the range.',
      run: async ({ page, ui }) => {
        await ui.caption('IREC 2026 scoring engine');
        // The 25 engine-scored teams sit deep in the roster-ordered table —
        // sweep down to the block with real component scores + published pills.
        await page.mouse.move(1000, 620, { steps: 16 });
        const row = await page.locator('.cx-standings tr:has-text("WILDCAT ROCKETRY")').boundingBox();
        if (row) await ui.scroll(row.y - 420, { steps: 16, delay: 45 });
      },
    },
    {
      vo: 'Rollups combine judged components with flight performance. Penalties and bonuses sit on a transparent ledger, and overrides leave an audit trail.',
      run: async ({ page, ui }) => {
        await ui.caption('Penalty & bonus ledger');
        // Back to the top, then open FFR — the team carrying the −100 payload
        // penalty on its ledger (deterministic seeded entry).
        await ui.scroll(-9000, { steps: 9, delay: 35 });
        await page.waitForTimeout(300);
        await ui.glideClick('.cx-search');
        await ui.type('FFR', { delay: 90 });
        await page.waitForTimeout(600);
        await ui.glideClick('.cx-standings tbody tr.cx-row-click'); // row → ScoreDetail
        await page.waitForSelector('.cx-split', { timeout: 8000 });
        await page.waitForTimeout(800);
        // Down the inputs pane — consolidation cards (override fields) glide by,
        // ending on the Penalties & bonuses ledger card.
        const ledgerSel = '.cx-split .cx-pane:last-child .cx-pane-body > .cx-card:last-child';
        const ledger = await page.locator(ledgerSel).boundingBox();
        if (ledger) {
          await page.mouse.move(1400, 700, { steps: 12 });
          await ui.scroll(ledger.y - 560, { steps: 13, delay: 55 });
        }
        await ui.spotlight(ledgerSel);
        await ui.glide(ledgerSel);
      },
    },
    {
      vo: 'Ceremony tools close the loop. Podium sessions are scheduled, and awards tally straight from the standings.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Sessions & awards');
        await ui.glideClick('button.cx-nav-link:has-text("Sessions")');
        await page.waitForSelector('.cx-main .in-card', { timeout: 8000 });
        await page.waitForTimeout(400);
        await ui.spotlight('.cx-main .in-card'); // podium/poster session schedule
        await page.waitForTimeout(3400);
        await ui.spotlightOff();
        await ui.glideClick('button.cx-nav-link:has-text("Awards")');
        await page.waitForSelector('.cx-main .in-card', { timeout: 8000 });
        await page.waitForTimeout(400);
        await ui.spotlight('.cx-main .in-card'); // the 5 seeded winners
      },
    },
  ],
};
