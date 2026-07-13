import { readFileSync } from 'node:fs';

const api = (BASE, path, init) => fetch(`${BASE}${path}`, init).then((r) => r.json());

/** Push the pad-call clip through the real ingest pipeline (multipart, like the field app). */
async function postSyntheticClip(BASE) {
  const wav = readFileSync(new URL('../render/assets/pad-call.wav', import.meta.url));
  const fd = new FormData();
  fd.set('client_command_id', `demo-review-${Date.now().toString(36)}`);
  fd.set('operator_id', 'pad_ops_a');
  fd.set('operator_role', 'queue');
  fd.set('event_id', 'rockets_2026');
  fd.set('command_type', 'pad_assignment');
  fd.set('client_timestamp', new Date().toISOString());
  fd.set('context_version', '1');
  fd.set('audio_mime_type', 'audio/wav');
  fd.set('clip_duration_ms', '5600');
  fd.set('app_version', 'field-voice/1.0.0');
  fd.set('audio_blob', new Blob([wav], { type: 'audio/wav' }), 'clip-demo-review.wav');
  await fetch(`${BASE}/api/voice-commands`, { method: 'POST', body: fd }).catch(() => {});
}

export default {
  id: '08b-voicereview',
  dwell: [6],
  url: '/input?tab=voice',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.input-tabs',
  settleMs: 1200,
  // Guarantee exactly one actionable card in the review queue: reuse the clip
  // 08-voice just recorded (or ingest a synthetic one), force it to
  // needs_review so APPLY happens on camera, and tidy any strays. The open tab
  // auto-commits confident clips on its first poll, so wait that pass out and
  // verify the patch stuck (all off-camera — record.mjs trims the setup head).
  setup: async ({ page, BASE }) => {
    const patch = (id, body) =>
      api(BASE, `/api/voice-commands/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => {});

    let { commands = [] } = await api(BASE, '/api/voice-commands?limit=50').catch(() => ({}));
    let target = commands.find((c) => (c.actions ?? []).some((a) => a.valid && a.resolved?.teamId));
    if (!target) {
      await postSyntheticClip(BASE);
      ({ commands = [] } = await api(BASE, '/api/voice-commands?limit=50').catch(() => ({})));
      target = commands.find((c) => (c.actions ?? []).some((a) => a.valid && a.resolved?.teamId));
    }
    if (!target) return; // ingest failed — the tab still shows the (empty) queue gracefully
    for (const c of commands) {
      if (c.id === target.id) continue;
      if ((c.decision === 'needs_review' || c.decision === 'partial') && !c.committed) {
        await patch(c.id, { committed: true });
      }
    }
    // let the tab's initial auto-commit pass land before forcing review state
    await page.waitForTimeout(1500);
    for (let i = 0; i < 4; i++) {
      await patch(target.id, { decision: 'needs_review', committed: false });
      await page.waitForTimeout(700);
      const { commands: check = [] } = await api(BASE, '/api/voice-commands?limit=50').catch(() => ({}));
      const now = check.find((c) => c.id === target.id);
      if (now && now.decision === 'needs_review' && !now.committed) break;
    }
  },
  beats: [
    {
      vo: 'Calls land in a review queue. Staff confirm the interpreted command and apply it — the queue, the spectator board, and the broadcast all update at once.',
      // window ≈ 18.7s: transcript + parsed intent, APPLY on camera, committed pill
      run: async ({ page, ui }) => {
        await ui.caption('Voice review queue');
        const card = await page
          .waitForSelector('.in-voicecard', { timeout: 9000 })
          .then(() => true)
          .catch(() => false);
        if (!card) return; // graceful: queue view + caption still tell the story
        await ui.spotlight('.in-voicecard .in-voicecard__transcript');
        await page.waitForTimeout(2400);
        await ui.spotlight('.in-voicecard .in-voiceact');
        await page.waitForTimeout(2200);
        await ui.spotlightOff();
        await ui.glideClick('.in-voicecard .in-btn.primary');
        await page.waitForTimeout(1600);
        // the applied clip drops out of review and lands committed in the event log
        await ui.spotlight('.in-voicelog tbody tr:first-child');
        await page.waitForTimeout(2600);
        await ui.spotlightOff();
      },
    },
  ],
};
