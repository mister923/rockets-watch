/**
 * ui.mjs — Node-side helpers scenes use to look human on camera.
 *
 * Never use bare locator.click() in scenes (it teleports the cursor);
 * glideClick moves the real mouse with steps so the injected cursor glides.
 */
export function makeUi(page) {
  const center = async (sel) => {
    const box = await page.locator(sel).first().boundingBox();
    if (!box) throw new Error(`ui: no visible element for "${sel}"`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  return {
    caption: (text) => page.evaluate((t) => window.__demo?.caption(t), text).catch(() => {}),
    captionOff: () => page.evaluate(() => window.__demo?.captionOff()).catch(() => {}),
    spotlight: (sel) => page.evaluate((s) => window.__demo?.spotlight(s), sel).catch(() => {}),
    spotlightOff: () => page.evaluate(() => window.__demo?.spotlightOff()).catch(() => {}),

    async glide(sel) {
      const { x, y } = await center(sel);
      await page.mouse.move(x, y, { steps: 28 });
    },

    async glideClick(sel) {
      const { x, y } = await center(sel);
      await page.mouse.move(x, y, { steps: 28 });
      await page.waitForTimeout(220);
      await page.mouse.down();
      await page.waitForTimeout(90);
      await page.mouse.up();
    },

    async pressAndHold(sel, ms) {
      const { x, y } = await center(sel);
      await page.mouse.move(x, y, { steps: 24 });
      await page.waitForTimeout(150);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      await page.mouse.up();
    },

    /** Smooth wheel scroll in small steps so the capture stays readable. */
    async scroll(dy, { steps = 10, delay = 70 } = {}) {
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, dy / steps);
        await page.waitForTimeout(delay);
      }
    },

    /** Type into a field at human speed (field must already be focused/clicked). */
    async type(text, { delay = 55 } = {}) {
      await page.keyboard.type(text, { delay });
    },
  };
}
