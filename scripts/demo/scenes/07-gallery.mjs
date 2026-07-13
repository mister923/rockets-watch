/** Smooth-scroll a gallery tile (by its spotlight aria-label) to mid-viewport. */
const scrollToTile = (page, name) =>
  page.evaluate((n) => {
    const btn = document.querySelector(`button[aria-label="Spotlight ${n}"]`);
    btn?.closest('article')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, name);

/** CSS for the whole tile that hosts a given template (works in querySelector + Playwright). */
const tile = (name) => `article.devp-tile:has(button[aria-label="Spotlight ${name}"])`;

export default {
  id: '07-gallery',
  dwell: [4, 8, 8],
  chapter: { num: 7, title: 'Livestream Graphics', subtitle: '32 templates, cued live from event data' },
  url: '/dev-preview',
  gate: true,
  readySelector: '.devp__grid',
  settleMs: 1600,
  beats: [
    {
      vo: 'Everything the platform knows can go straight to the livestream. Thirty-two broadcast templates render from live event data.',
      // window ≈ 11.9s: caption, switch the test background to BROADCAST, drift down the gallery
      run: async ({ page, ui }) => {
        await ui.caption('Broadcast template gallery');
        await ui.glideClick('.devp__bgbtn[data-pbg="broadcast"]');
        await page.waitForTimeout(900);
        // drift through the hero / lineup / lower-third rows to show breadth
        // (mouse must sit over the scroll container, mid-viewport)
        await page.mouse.move(960, 620, { steps: 25 });
        await ui.scroll(1150, { steps: 22, delay: 110 });
      },
    },
    {
      vo: 'Leaderboards, flight cards, live weather, record watch.',
      // window ≈ 13.1s: hit the named sections — results board, pad card, record watch (replay), weather
      run: async ({ page, ui }) => {
        await ui.captionOff();
        await scrollToTile(page, 'Results Board');
        await page.waitForTimeout(1000);
        await ui.spotlight(tile('Results Board'));
        await page.waitForTimeout(2100);
        await scrollToTile(page, 'Pad Status Card');
        await page.waitForTimeout(900);
        await ui.spotlight(tile('Pad Status Card'));
        await page.waitForTimeout(1800);
        await scrollToTile(page, 'Record Watch');
        await page.waitForTimeout(900);
        await ui.spotlight(tile('Record Watch'));
        // replay so the climb gauge animates inside the spotlight
        await ui.glideClick(`${tile('Record Watch')} .devp-btn--ghost`);
        await page.waitForTimeout(2400);
        await scrollToTile(page, 'Weather — Full Report');
        await page.waitForTimeout(900);
        await ui.spotlight(tile('Weather — Full Report'));
      },
    },
    {
      vo: 'And full 3D rocket graphics — cutaways, exploded views — built from each team’s own uploaded design.',
      // window ≈ 16.1s: the OpenRocket-driven 3D explainers, replayed so they animate
      run: async ({ page, ui }) => {
        await ui.caption('3D graphics from real OpenRocket files');
        await scrollToTile(page, 'Rocket Cutaway (3D Section)');
        await page.waitForTimeout(1100);
        await ui.spotlight(tile('Rocket Cutaway (3D Section)'));
        await ui.glideClick(`${tile('Rocket Cutaway (3D Section)')} .devp-btn--ghost`);
        await page.waitForTimeout(4800);
        await ui.spotlight(tile('Rocket Exploded View'));
        await ui.glideClick(`${tile('Rocket Exploded View')} .devp-btn--ghost`);
      },
    },
  ],
};
