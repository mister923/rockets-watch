export default {
  id: '00-intro',
  dwell: [3, 3],
  chapter: { num: 0, title: 'ROCKETS.watch', subtitle: 'One platform, from registration to livestream' },
  url: '/',
  gate: true,
  readySelector: '.landing-routes',
  settleMs: 1400,
  beats: [
    {
      vo: 'This is ROCKETS.watch — one platform that runs a collegiate rocket competition end to end.',
      run: async ({ page }) => {
        // Bring the cursor on screen and drift slowly toward the hero copy while
        // the launch-canvas animation plays.
        await page.mouse.move(520, 250, { steps: 20 });
        await page.waitForTimeout(700);
        await page.mouse.move(700, 420, { steps: 55 });
      },
    },
    {
      vo: 'Team registration, deliverables and fees, judging and scoring, launch-day operations, and the livestream itself. One system, one source of truth. Here is the full tour.',
      run: async ({ page, ui }) => {
        await ui.caption('app.rockets.watch');
        // Reveal the console directory ("Choose a console") and drift across it,
        // matching the narration's registration → judging → ops → stream sweep.
        await ui.scroll(760, { steps: 14, delay: 90 });
        await page.waitForTimeout(500);
        await ui.glide('.landing-route[href="/team-portal"]');
        await page.waitForTimeout(1300);
        await ui.glide('.landing-route[href="/judge"]');
        await page.waitForTimeout(1300);
        await ui.glide('.landing-route[href="/input"]');
        await page.waitForTimeout(1300);
        await ui.glide('.landing-route[href="/overlay"]');
      },
    },
  ],
};
