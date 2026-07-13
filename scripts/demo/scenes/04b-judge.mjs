export default {
  id: '04b-judge',
  dwell: [2, 3, 5, 4],
  url: '/judge',
  gate: true,
  auth: 'judge.rivera@demo.rockets.watch',
  readySelector: '.cx-main',
  // Suppress both judge coach tours (they auto-run ~700ms after mount, so the
  // flags must exist BEFORE React mounts → set + reload).
  setup: async ({ page }) => {
    await page.evaluate(() => {
      localStorage.setItem('rw-coach-judge-overview', '1');
      localStorage.setItem('rw-coach-judge-score', '1');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.jd-strip', { timeout: 15000 });
  },
  beats: [
    {
      vo: 'The judge portal opens on My Reviews — what is assigned, what is in progress, what is done.',
      run: async ({ page, ui }) => {
        await ui.caption('Judge portal — My Reviews');
        await page.mouse.move(960, 500, { steps: 20 });
        await page.waitForTimeout(1200);
        await ui.spotlight('.jd-strip'); // assigned / submitted / in-draft counts
      },
    },
    {
      vo: 'Reviewing is two-pane. The team’s actual submission on the left, the rubric on the right.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Submission left · rubric right');
        // Deterministic: first "Not started" row in the FIRST group (Technical
        // Report) → #19 CRAC. Starts a FRESH review on camera.
        await ui.glideClick('.jd-groups .jd-group:first-child tr:has(.cx-pill:has-text("Not started")) .jd-open-btn');
        await page.waitForSelector('.cx-split-judge', { timeout: 8000 });
        // Let the submission PDF render while the narration explains the panes.
        await page.waitForTimeout(1000);
        await ui.glide('.cx-doc .cx-pane-head');
      },
    },
    {
      vo: 'Sliders carry scoring-band hints, keeping every judge calibrated to the same standard.',
      run: async ({ page, ui }) => {
        await ui.caption('Band hints keep scoring consistent');
        // Drag the first slider (Style /20) — press, sweep up, settle back, release
        // so the band chip walks through Unsatisfactory → Outstanding on camera.
        const sweep = async (box, stops) => {
          const cy = box.y + box.height / 2;
          const at = (f) => box.x + box.width * f;
          await page.mouse.move(at(0.02), cy, { steps: 20 });
          await page.waitForTimeout(200);
          await page.mouse.down();
          for (const [f, holdMs] of stops) {
            await page.mouse.move(at(f), cy, { steps: 12 });
            await page.waitForTimeout(holdMs);
          }
          await page.mouse.up(); // commit on release (draft autosave)
        };
        const s1 = await page.locator('.cx-slider input[type="range"]').first().boundingBox();
        // Walk the band chip through Unsatisfactory → Outstanding, settle at 0.7.
        if (s1) await sweep(s1, [[0.3, 350], [0.55, 350], [0.9, 550], [0.7, 350]]);
        await page.waitForTimeout(900);
        // Second slider (Mechanics /10), quicker.
        const s2 = await page.locator('.cx-slider input[type="range"]').nth(1).boundingBox();
        if (s2) await sweep(s2, [[0.45, 250], [0.78, 400]]);
      },
    },
    {
      vo: 'Feedback for the team and private notes for organizers stay separate. Submitting locks the sheet — scores flow straight to the engine.',
      run: async ({ page, ui }) => {
        await ui.caption('Feedback · private notes · submit');
        // Scroll the console shell down to the feedback box — cursor over the
        // RIGHT column (the doc pane scrolls internally and would eat the wheel).
        const col = await page.locator('.cx-split-judge > div:last-child').boundingBox();
        if (col) await page.mouse.move(col.x + col.width / 2, 620, { steps: 14 });
        const fb = await page.locator('.cx-feedback textarea').boundingBox();
        if (fb) await ui.scroll(Math.max(0, fb.y - 520), { steps: 11, delay: 60 });
        await ui.glideClick('.cx-feedback textarea');
        await ui.type('Clear, well-evidenced report - expand the recovery testing data.', { delay: 40 });
        await page.waitForTimeout(300);
        await ui.glide('.cx-private textarea'); // internal-only notes
        await page.waitForTimeout(900);
        await ui.glideClick('.jd-submit'); // Submit ON CAMERA — locks the sheet
      },
    },
  ],
};
