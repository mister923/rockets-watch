import { fileURLToPath } from 'node:url';

/** Sample OpenRocket design uploaded on camera (parsed client-side). */
const ORK_FILE = fileURLToPath(new URL('../../.ingest-cache/team2-grinnell.ork', import.meta.url));

export default {
  id: '01b-submit',
  dwell: [2, 3, 6, 5, 2],
  url: '/team-portal',
  gate: false,
  readySelector: '.portal-tabs',
  beats: [
    {
      vo: 'New teams register through a three-step wizard — team details, contacts, and brand colors.',
      run: async ({ page, ui }) => {
        await ui.caption('Team submission wizard');
        await page.waitForTimeout(600);
        // Team-info tab: ease down the form (verification, claim, team, colours).
        await ui.scroll(350, { steps: 8, delay: 80 });
      },
    },
    {
      vo: 'Then, the rocket. Teams upload their actual OpenRocket design file.',
      run: async ({ page, ui }) => {
        await ui.glideClick('.portal-tabs button:nth-child(2)');
        await page.waitForTimeout(700);
        await ui.glide('.portal-orkdrop');
        await page.waitForTimeout(400);
        // The drop zone's hidden file input — parses the .ork client-side.
        await page.setInputFiles('.portal-orkdrop input[type="file"]', ORK_FILE);
      },
    },
    {
      vo: 'The platform parses it into a live, spinnable 3D model — geometry, motors, and simulated performance included.',
      run: async ({ page, ui }) => {
        await page.waitForSelector('.orkpaint__canvas', { timeout: 15000 });
        await page.waitForTimeout(500);
        await ui.caption('Live 3D — parsed straight from the .ork');
        await ui.spotlight('.orkpaint__view');
        const box = await page.locator('.orkpaint__canvas').boundingBox();
        if (!box) return;
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        // Zoom in a little (OrbitControls wheel), then tilt and spin the rocket.
        await page.mouse.move(cx, cy, { steps: 18 });
        for (let i = 0; i < 9; i += 1) {
          await page.mouse.wheel(0, -130);
          await page.waitForTimeout(90);
        }
        await page.waitForTimeout(400);
        await page.mouse.down();
        await page.mouse.move(cx + 140, cy + 55, { steps: 35 });
        await page.mouse.up();
        await page.waitForTimeout(500);
        await page.mouse.down();
        await page.mouse.move(cx - 230, cy + 25, { steps: 55 });
        await page.mouse.up();
      },
    },
    {
      vo: 'A built-in paint editor matches the model to the team’s real livery. This exact model follows the team all the way to the broadcast.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Paint editor — click a section, pick a colour');
        // Select sections in the paint list; each highlights live on the model.
        await ui.glideClick('.orkpaint__row:nth-child(1)');
        await page.waitForTimeout(1300);
        await ui.glideClick('.orkpaint__row:nth-child(3)');
        await page.waitForTimeout(700);
        await ui.spotlight('.orkpaint__panel');
      },
    },
    {
      vo: 'Review, submit — and the application heads to the organizers.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Review & submit');
        await ui.glideClick('.portal-tabs button:nth-child(3)');
        await page.waitForTimeout(800);
        // Show the checklist — deliberately never click "Submit for review".
        await ui.spotlight('.portal-checklist');
        await ui.glide('.portal-checklist');
      },
    },
  ],
};
