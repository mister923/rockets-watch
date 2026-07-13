/** POST a cue through the relay — exactly what a Stream Deck / Companion does. */
const postCue = (BASE, msg) =>
  fetch(`${BASE}/api/cue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(msg),
  }).catch(() => {});

/** RESOLVE_GRAPHIC: the hidden controller tab resolves the binding against live
 *  event data and re-broadcasts a concrete TAKE_GRAPHIC to this overlay. */
const take = (BASE, templateId, { variant, binding, layer, options, noAutoYield = true } = {}) =>
  postCue(BASE, {
    type: 'RESOLVE_GRAPHIC',
    payload: { mode: 'take', templateId, variant, binding, options, layer, noAutoYield },
  });

export default {
  id: '07c-overlay',
  dwell: [8],
  url: '/overlay',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.overlay-viewport',
  settleMs: 1200,
  setup: async ({ page, BASE }) => {
    // The overlay is a TRANSPARENT page (records black) — give it a broadcast-ish
    // backdrop so the cued graphics composite over something.
    await page.addStyleTag({
      content:
        'html{background:' +
        'radial-gradient(1400px 700px at 50% 108%, rgba(216,146,84,.28), rgba(0,0,0,0) 60%),' +
        'radial-gradient(1200px 800px at 50% 70%, #1a2a44, #05080f) !important}',
    });
    // Hidden controller tab = the RESOLVE_GRAPHIC resolver (binds live event data).
    const resolver = await page.context().newPage();
    await resolver.goto(`${BASE}/controller`, { waitUntil: 'domcontentloaded' });
    await resolver.waitForSelector('.ctl__tpl', { timeout: 20000 });
    // wait until live event state (pads strip) has synced so bindings resolve
    await resolver.waitForSelector('.ctl__pad', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
  },
  beats: [
    {
      vo: 'OBS captures a single transparent overlay page. This is the program output — lower thirds, leaderboards, live data — composited over the broadcast.',
      // window ≈ 20s: stack a lower third, a leaderboard and the weather bug on
      // independent layers, animating in one after another.
      run: async ({ page, BASE }) => {
        // hero team + a division with plenty of scored flights, from live state
        let teamId = 'team-31';
        let division;
        try {
          const s = await (await fetch(`${BASE}/api/state`)).json();
          const t31 = (s.teams ?? []).find((t) => String(t.teamNumber) === '31');
          if (t31) teamId = t31.id;
          const byDiv = new Map();
          const teamDiv = new Map((s.teams ?? []).map((t) => [t.id, t.division]));
          for (const f of s.flights ?? []) {
            if (!['launched', 'recovered', 'complete'].includes(f.status)) continue;
            const d = teamDiv.get(f.teamId);
            if (d) byDiv.set(d, (byDiv.get(d) ?? 0) + 1);
          }
          division = [...byDiv.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        } catch {
          /* fall back to defaults */
        }
        // lower third in…
        await take(BASE, 'lower-third-team', { binding: { teamId }, layer: 'lower' });
        await page.waitForTimeout(3800);
        // …clean wipe, then the full leaderboard takes the main slot…
        await postCue(BASE, { type: 'ANIMATE_OUT', payload: { layer: 'lower' } });
        await page.waitForTimeout(700);
        await take(BASE, 'division-leaderboard', {
          variant: 'altitude',
          binding: { division, metric: 'actual' },
          layer: 'primary',
        });
        await page.waitForTimeout(4100);
        // …live weather locks onto its own layer…
        await take(BASE, 'weather-bug', { layer: 'weather' });
        await page.waitForTimeout(4000);
        // …and the main slot cycles: board out, team ID back over the shot.
        await postCue(BASE, { type: 'ANIMATE_OUT', payload: { layer: 'primary' } });
        await page.waitForTimeout(1500);
        await postCue(BASE, { type: 'CLEAR_OVERLAY', payload: { layer: 'primary' } });
        await page.waitForTimeout(200);
        await take(BASE, 'lower-third-team', { binding: { teamId }, layer: 'lower' });
      },
    },
  ],
};
