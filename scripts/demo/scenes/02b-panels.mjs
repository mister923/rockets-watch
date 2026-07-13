import { EVENT_ID } from '../demo.config.mjs';

/**
 * AeroBears roster accounts (users + memberships) so the collaboration panel
 * shows a lived-in team: 5 active (4 waivers signed) + 1 pending join request.
 * Matches HERO_MEMBERS in seed-assets/prose.mjs; POST /api/db upserts by id,
 * so this is idempotent across re-records.
 */
const ROSTER_ACCOUNTS = [
  ['m2', 'Leo Park', 'leo.park@demo.rockets.watch', 'active', true],
  ['m3', 'Ines Delgado', 'ines.delgado@demo.rockets.watch', 'active', true],
  ['m4', 'Owen Haas', 'owen.haas@demo.rockets.watch', 'active', true],
  ['m5', 'Priya Ramirez', 'priya.ramirez@demo.rockets.watch', 'active', true],
  ['m6', 'Sam Iwata', 'sam.iwata@demo.rockets.watch', 'pending', false],
];

export default {
  id: '02b-panels',
  dwell: [3, 3, 3, 2],
  url: '/team-portal?tab=manage',
  gate: false,
  auth: 'aerobears.captain@demo.rockets.watch',
  readySelector: 'body',
  settleMs: 900,
  // All of this happens before the clip's trim point: top up the seed data,
  // suppress the auto coach tour, and pre-open the roster panel so the scene
  // starts already on "Team & waivers" as the narration expects.
  setup: async ({ page, ui, BASE }) => {
    const post = async (entity, row) => {
      const res = await fetch(`${BASE}/api/db/${entity}?event=${EVENT_ID}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(row),
      });
      if (!res.ok) throw new Error(`seed ${entity}/${row.id} → ${res.status}`);
    };
    for (const [k, name, email, status, waived] of ROSTER_ACCOUNTS) {
      await post('users', {
        id: `usr-demo-31-${k}`,
        email,
        displayName: name,
        kind: 'team',
        authProvider: 'local',
        active: true,
        createdAt: '2026-06-20T12:00:00-05:00',
      });
      await post('memberships', {
        id: `mem-demo-31-${k}`,
        userId: `usr-demo-31-${k}`,
        role: 'teamMember',
        eventId: EVENT_ID,
        teamId: 'team-31',
        status,
        ...(waived ? { waiverSignedAt: '2026-06-21T09:30:00-05:00' } : {}),
        createdAt: '2026-06-20T12:05:00-05:00',
      });
    }
    // Align the hero join code with the documented seed facts (backfill mints a
    // random one).
    await fetch(`${BASE}/api/db/teams/team-31`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ joinCode: 'nimbus-river' }),
    });

    await page.evaluate(() => localStorage.setItem('rw-coach-team-inbox', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.inbox-feed', { timeout: 30000 });
    await page.waitForTimeout(600);
    // Open Team & waivers and frame the join code + members table together.
    await ui.glideClick('.inbox-link:has-text("Team & waivers")');
    await page.waitForSelector('.portal-table', { timeout: 15000 });
    await page.evaluate(() => {
      const h = [...document.querySelectorAll('.portal-card h2')].find((x) => x.textContent.includes('Members'));
      h?.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(500);
  },
  beats: [
    {
      vo: 'The roster lives here too. Captains share a join code, send invites, and confirm members as they join.',
      run: async ({ page, ui }) => {
        await ui.caption('Roster & invites');
        // "share a join code" → the nimbus-river field…
        await ui.glide('.portal-inline input[readonly]');
        await ui.spotlight('.portal-inline input[readonly]');
        await page.waitForTimeout(2600);
        // …"confirm members as they join" → the table, ending on the pending row.
        await ui.spotlight('.portal-table');
        await ui.glide(':nth-match(.portal-table tbody tr, 2)');
        await page.waitForTimeout(1600);
        await ui.glide('.portal-table tbody tr:has-text("Sam Iwata")');
        await page.waitForTimeout(2200);
        await ui.spotlightOff();
      },
    },
    {
      vo: 'Deliverables are submitted right in the portal. Each checkpoint has its own requirements and deadline, and feedback flows back the same way.',
      run: async ({ page, ui }) => {
        await ui.caption('Progress reports & deliverables');
        // Back up to the detail header, home, then into Progress reports.
        await ui.scroll(-1600, { steps: 10, delay: 55 });
        await page.waitForTimeout(300);
        await ui.glideClick('.portal-detail-head .portal-link');
        await page.waitForTimeout(700);
        await ui.glideClick('.inbox-link:has-text("Progress reports")');
        await page.waitForSelector('details.in-card', { timeout: 10000 });
        await page.waitForTimeout(800);
        // Open the scored technical report — the submitted PDF + status show.
        await ui.glideClick('details.in-card:has-text("Project Technical Report") summary');
        await page.waitForTimeout(700);
        await ui.spotlight('details.in-card[open]');
      },
    },
    {
      vo: 'Fees are itemized per team and per rocketeer, with late tiers handled automatically.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Fees & payments');
        await ui.glideClick('.portal-detail-head .portal-link');
        await page.waitForTimeout(700);
        await ui.glideClick('.inbox-link:has-text("Fees & payments")');
        await page.waitForSelector('.fees-list', { timeout: 10000 });
        await page.waitForTimeout(600);
        await ui.spotlight('.fees-list');
        await ui.glide(':nth-match(.fee-row, 1)');
        await page.waitForTimeout(1200);
        await ui.glide(':nth-match(.fee-row, 3)');
      },
    },
    {
      vo: 'And once judging begins, scores and written feedback land here — teams always know where they stand.',
      run: async ({ page, ui }) => {
        await ui.spotlightOff();
        await ui.caption('Score & judge feedback');
        await ui.glideClick('.portal-detail-head .portal-link');
        await page.waitForTimeout(700);
        await ui.glideClick('.inbox-link:has-text("Score & feedback")');
        await page.waitForSelector('.in-table', { timeout: 10000 });
        await page.waitForTimeout(800);
        // The published 717.4 / 1000 breakdown, then the judges' written notes.
        await ui.glide('.in-table');
        await page.waitForTimeout(1400);
        await ui.spotlight('.in-card');
        await ui.glide('.in-card');
      },
    },
  ],
};
