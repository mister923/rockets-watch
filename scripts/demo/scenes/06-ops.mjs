export default {
  id: '06-ops',
  dwell: [4, 4, 3],
  chapter: { num: 6, title: 'Launch Ops', subtitle: 'Pipeline, pads, queue, range' },
  url: '/input?tab=ops',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.input-body .in-table',
  beats: [
    {
      vo: 'On launch day, the operations console is the source of truth. Teams advance through a seven-step pipeline — check-in, safety, queue, pad, launch, recovery — each step stamped as it happens.',
      run: async ({ page, ui }) => {
        await ui.caption('Launch-day ops pipeline');
        await page.waitForTimeout(800);
        // The pipeline definition — "check-in, safety, queue, pad, launch, recovery".
        await ui.spotlight('.input-body .in-card');
        await page.waitForTimeout(3200);
        await ui.spotlightOff();
        // Stamped teams sit at the top of the board (pad / queue / safety review).
        await ui.glide('.in-table tbody tr:nth-child(3)');
        await page.waitForTimeout(1800);
        // Sweep down to the safety hold (ERFSEDS — Flight Safety Review · HOLD).
        const hold = await page.locator('.in-table tr:has(.in-pill.warn)').first().boundingBox();
        await page.mouse.move(960, 620, { steps: 12 });
        if (hold) await ui.scroll(hold.y - 420, { steps: 15, delay: 45 });
        await page.waitForTimeout(700); // let smooth-scroll settle before measuring
        await ui.spotlight('.in-table tr:has(.in-pill.warn)');
      },
    },
    {
      vo: 'Pads are grouped by bank with live status. The queue keeps what is next in order.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Pads & queue');
        await ui.glideClick('.input-tab:has-text("PADS")');
        await page.waitForSelector('.in-pad-grid', { timeout: 8000 });
        // Tab switches keep the shell's scroll offset — snap back to the top bank.
        await page.mouse.move(960, 560, { steps: 8 });
        await ui.scroll(-12000, { steps: 6, delay: 30 });
        await page.waitForTimeout(1400);
        await ui.scroll(650, { steps: 8, delay: 55 }); // through the solid banks
        await page.waitForTimeout(600);
        await ui.glideClick('.input-tab:has-text("QUEUE")');
        await page.waitForSelector('.in-queue', { timeout: 8000 });
        await page.mouse.move(960, 500, { steps: 8 });
        await ui.scroll(-12000, { steps: 5, delay: 30 });
      },
    },
    {
      vo: 'Range control tracks wind, ceiling, and status — one place to call a hold.',
      run: async ({ page, ui }) => {
        await ui.caption('Range control');
        await ui.glideClick('.input-tab:has-text("RANGE")');
        await page.waitForSelector('.in-card .in-grid', { timeout: 8000 });
        await ui.scroll(-12000, { steps: 4, delay: 30 });
        await page.waitForTimeout(500);
        // Glide over the controls — status, wind, message — WITHOUT changing them.
        await ui.glide('.in-card .in-grid .in-field select');
        await page.waitForTimeout(900);
        await ui.glide('.in-card .in-grid .in-field:nth-child(2) input');
        await page.waitForTimeout(900);
        await ui.glide('.in-card > .in-field input');
      },
    },
  ],
};
