export default {
  id: '02-inbox',
  dwell: [2, 4, 3],
  chapter: { num: 2, title: 'Team Home Base', subtitle: 'Tasks, roster, deliverables, fees' },
  url: '/team-portal?tab=manage',
  gate: false,
  auth: 'aerobears.captain@demo.rockets.watch',
  readySelector: 'body',
  settleMs: 1100,
  // The team-inbox coach tour auto-runs 700ms after mount on a fresh profile and
  // would cover the screen — mark it seen BEFORE React mounts (set + reload).
  // Beat 3 then replays it deliberately, on camera, via the "✦ Tips" button.
  setup: async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('rw-coach-team-inbox', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.inbox-feed', { timeout: 30000 });
    await page.waitForTimeout(600);
  },
  beats: [
    {
      vo: 'Once approved, the portal becomes the team’s home base.',
      run: async ({ page, ui }) => {
        // Drift along the mission-control strip: countdown → readiness → balance.
        await ui.glide('.inbox-strip .stat-tile:nth-child(1)');
        await page.waitForTimeout(1200);
        await ui.glide('.inbox-strip .stat-tile:nth-child(2)');
        await page.waitForTimeout(1200);
        await ui.glide('.inbox-strip .stat-tile:nth-child(4)');
      },
    },
    {
      vo: 'The task inbox sorts everything by urgency — upcoming deadlines, change requests, unpaid fees — so captains always know what is next.',
      run: async ({ page, ui }) => {
        await ui.caption('Task inbox — urgency-sorted');
        await ui.spotlight('.inbox-feed');
        await ui.glide(':nth-match(.task-card, 1)');
        await page.waitForTimeout(1500);
        await ui.glide(':nth-match(.task-card, 2)');
        await page.waitForTimeout(1500);
        await ui.glide(':nth-match(.task-card, 3)');
        await page.waitForTimeout(1200);
        // Ease the feed down to the optional card + done list, then settle back.
        await ui.scroll(300, { steps: 6, delay: 80 });
        await page.waitForTimeout(1400);
        await ui.scroll(-300, { steps: 5, delay: 70 });
        await ui.spotlightOff();
      },
    },
    {
      vo: 'Built-in tours walk new users through every screen.',
      run: async ({ page, ui }) => {
        await ui.caption('Guided tours — replay any time from ✦ Tips');
        // Start the coach tour ON CAMERA and step it once.
        await ui.glideClick('.coach-tips-btn');
        await page.waitForTimeout(1600);
        await ui.glideClick('.coach-btn.primary');
      },
    },
  ],
};
