export default {
  id: '08-voice',
  dwell: [2, 8, 8],
  chapter: { num: 8, title: 'Field Voice', subtitle: 'Spoken calls, transcribed and applied live' },
  url: '/field-voice?role=queue',
  gate: true,
  auth: 'admin.fields@demo.rockets.watch',
  readySelector: '.fv-talk',
  browserArgs: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    // %ASSETS% is substituted by record.mjs with render/assets
    '--use-file-for-fake-audio-capture=%ASSETS%/pad-call.wav',
  ],
  beats: [
    {
      vo: 'Out on the flight line, operators do not type — they talk. The field voice app is a one-button radio.',
      run: async ({ ui }) => {
        await ui.caption('Field Voice — push-to-talk');
        await ui.glide('.fv-talk');
      },
    },
    {
      vo: 'Hold, speak the call, release.',
      // hold ~6.5s — the fake mic loops the 5.6s pad call, so one hold captures
      // a full utterance: "Queue update. Move team eighty, Wildcat Rocketry, to on deck."
      run: async ({ ui }) => {
        await ui.captionOff();
        await ui.pressAndHold('.fv-talk', 6500);
      },
    },
    {
      vo: 'The clip uploads, and the platform transcribes and parses it into a structured update — live.',
      // window ≈ 16s: the real OpenAI transcribe+parse runs server-side; wait for
      // the interpretation echo and spotlight it.
      run: async ({ page, ui, BASE }) => {
        await ui.caption('Real transcription, real parsing');
        const echoed = await page
          .waitForSelector('.fv-echo', { timeout: 13000 })
          .then(() => true)
          .catch(() => false);
        if (echoed) {
          await ui.spotlight('.fv-echo');
          return;
        }
        // Backstop: confirm the command landed server-side, then show the status line.
        try {
          const r = await (await fetch(`${BASE}/api/voice-commands?limit=1`)).json();
          if (r.commands?.length) await ui.spotlight('.fv-state');
        } catch {
          /* leave the caption up */
        }
      },
    },
  ],
};
