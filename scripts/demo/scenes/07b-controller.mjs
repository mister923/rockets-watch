export default {
  id: '07b-controller',
  dwell: [5, 6],
  url: '/controller',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.ctl__tpl',
  settleMs: 1400,
  beats: [
    {
      vo: 'Operators run it like a broadcast switcher. Preview a graphic, bind it to live data.',
      // window ≈ 11.4s: pick the hero 3D intro, bind it to team #31 AeroBears
      run: async ({ page, ui }) => {
        await ui.caption('Graphics controller — preview / program');
        await ui.glideClick('.ctl__tpl:has-text("Rocket Intro")');
        await page.waitForTimeout(600);
        await ui.glideClick('.ctl__bind .ts-trigger');
        await page.waitForTimeout(600);
        await ui.type('31', { delay: 110 });
        await page.waitForTimeout(800);
        await page.keyboard.press('Enter'); // top fuzzy match: #31 AeroBears
        await page.waitForTimeout(800);
        await ui.spotlight('.ctl__pane--pvw');
        await page.waitForTimeout(2200);
        await ui.spotlightOff();
      },
    },
    {
      vo: 'And take it to air. Graphics stack on independent layers — the clock and weather stay locked while the main slot cycles.',
      // window ≈ 15.4s: TAKE the intro, stack the weather bug on its own layer, show the ON AIR list
      run: async ({ page, ui }) => {
        await ui.caption('TAKE TO AIR');
        await ui.glideClick('.cue.cue-take');
        await page.waitForTimeout(2600);
        // second, quick take: the weather bug locks onto its own 'weather' layer
        await page.evaluate(() => {
          const el = [...document.querySelectorAll('.ctl__tpl-name')].find((n) =>
            n.textContent?.includes('Weather Bug'),
          );
          el?.closest('.ctl__tpl')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        await page.waitForTimeout(900);
        await ui.glideClick('.ctl__tpl:has-text("Weather Bug")');
        await page.waitForTimeout(900);
        await ui.glideClick('.cue.cue-take');
        await page.waitForTimeout(1400);
        await page.evaluate(() => {
          document.querySelector('.ctl__layers')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        await page.waitForTimeout(800);
        await ui.spotlight('.ctl__layers');
        await page.waitForTimeout(3200);
        await ui.spotlightOff();
      },
    },
  ],
};
