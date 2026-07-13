export default {
  id: '03-manage',
  dwell: [3, 5, 3],
  chapter: { num: 3, title: 'Registration Ops', subtitle: 'Approvals, fees, the whole field' },
  url: '/manage',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.cx-app',
  // Suppress the manage-console coach tour (it auto-runs 700ms after mount, so
  // the flag must be in localStorage BEFORE React mounts → set + reload).
  setup: async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('rw-coach-manage-console', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.cx-stats', { timeout: 15000 });
  },
  beats: [
    {
      vo: 'Organizers see the other side. The management console tracks the entire field — one hundred and forty-four teams — with live standings and registration stats.',
      run: async ({ page, ui }) => {
        await ui.caption('Management console');
        await page.mouse.move(960, 420, { steps: 24 });
        await page.waitForTimeout(1600);
        // "…one hundred and forty-four teams…" → the stat strip.
        await ui.spotlight('.cx-stats');
        await page.waitForTimeout(3600);
        // "…with live standings…" → the Top standings table.
        await ui.spotlight('.cx-section .cx-card');
        await ui.glide('.cx-section .cx-card');
      },
    },
    {
      vo: 'New submissions queue for review. Approve, or request changes — with a threaded conversation right on the submission.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Submission review');
        await ui.glideClick('button.cx-nav-link:has-text("Submissions")');
        await page.waitForSelector('.in-table tbody tr', { timeout: 8000 });
        await page.waitForTimeout(900);
        // Deterministic: first row whose status pill is "pending".
        await ui.glideClick('.in-table tbody tr:has(.in-pill.sub-pending) button:has-text("Review")');
        await page.waitForSelector('.sd-modal', { timeout: 8000 });
        await page.waitForTimeout(700);
        // Read the submission — wheel-scroll the modal body under the cursor.
        const body = await page.locator('.sd-body').boundingBox();
        if (body) await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2, { steps: 16 });
        await ui.scroll(520, { steps: 9, delay: 65 });
        await page.waitForTimeout(600);
        // Approve ON CAMERA. The follow-up "send email?" confirm() is a native
        // dialog Playwright auto-dismisses — the approval itself has landed.
        await ui.glideClick('.sd-foot button:has-text("Approve")');
      },
    },
    {
      vo: 'Fee tracking rolls up payment status across the event, and captain accounts are provisioned with one click.',
      run: async ({ page, ui }) => {
        await ui.caption('Fees across the field');
        await ui.glideClick('button.cx-nav-link:has-text("Fees")');
        await page.waitForSelector('.in-table', { timeout: 8000 });
        await page.waitForTimeout(700);
        // Scroll the payments rollup (cursor over the main pane).
        await page.mouse.move(1000, 620, { steps: 16 });
        await ui.scroll(760, { steps: 10, delay: 60 });
        await page.waitForTimeout(700);
        // "…captain accounts are provisioned with one click" → Overview control.
        await ui.glideClick('button.cx-nav-link:has-text("Overview")');
        await page.waitForSelector('.cx-stats', { timeout: 8000 });
        await page.waitForTimeout(400);
        await ui.spotlight('.cx-main .cx-card .cx-btn');
        await ui.glide('.cx-main .cx-card .cx-btn');
      },
    },
  ],
};
