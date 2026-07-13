export default {
  id: '06b-spectator',
  dwell: [7],
  url: '/spectator',
  gate: false,
  readySelector: '.sp-main',
  beats: [
    {
      vo: 'Friends and family follow along on the public spectator board — live weather, the launch queue, recoveries, and results, updating in real time.',
      run: async ({ page, ui }) => {
        await ui.caption('Public spectator board — no login needed');
        // Top: weather strip + live pad map (GRT ready / KRT loading / LUNAR hold).
        await page.mouse.move(960, 560, { steps: 18 });
        await page.waitForTimeout(1500);
        const yOf = async (sel) => (await page.locator(sel).boundingBox())?.y;
        // Up Next — the launch queue.
        let y = await yOf('#sp-upnext-h');
        if (y) await ui.scroll(y - 140, { steps: 9, delay: 50 });
        await page.waitForTimeout(900);
        // Launched — ranked flights with recoveries.
        y = await yOf('#sp-launched-h');
        if (y) await ui.scroll(y - 140, { steps: 9, delay: 50 });
        await page.waitForTimeout(900);
        // Team directory → AeroBears → the live 3D rocket showcase.
        y = await yOf('#sp-teams-h');
        if (y) await ui.scroll(y - 120, { steps: 9, delay: 50 });
        await ui.glideClick('.sp-search');
        await ui.type('aerobears', { delay: 55 });
        await page.waitForTimeout(500);
        await ui.glideClick('.sp-team-row'); // first match = #31 AeroBears
        await page.waitForTimeout(1200);
        // Rest of the beat: the spinnable Ursa Major IV orbits in view.
        await ui.glide('.sp-detail-block');
      },
    },
  ],
};
