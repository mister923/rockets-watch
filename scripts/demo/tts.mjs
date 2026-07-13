/**
 * tts.mjs — voiceover generation.
 *
 * For every scene beat: OpenAI TTS (gpt-4o-mini-tts) → WAV, hash-cached on
 * (text, voice, model). Beats are normalized to 48k mono PCM and joined with
 * BEAT_GAP_SEC silences into one per-scene WAV, and a timing manifest records
 * each beat's start/end so the recorder can pace actions against the audio.
 *
 * `--only plan` (planOnly) estimates program length — real durations where a
 * beat is cached, ~2.6 words/sec otherwise — and errors outside 7–10 minutes.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getEnv } from '../../server/loadEnv.mjs';
import {
  RENDER, TTS_MODEL, TTS_VOICE, TTS_INSTRUCTIONS,
  BEAT_GAP_SEC, TAIL_HANDLE_SEC, TITLE_CARD_SEC, TOTAL_MIN_SEC, TOTAL_MAX_SEC,
} from './demo.config.mjs';
import { makeCache, sha } from './lib/cache.mjs';
import { ffmpeg, probeDuration } from './lib/ffmpeg.mjs';
import { loadScenes } from './scenes/index.mjs';

const VO_DIR = path.join(RENDER, 'vo');
const ASSETS = path.join(RENDER, 'assets');

async function ttsToFile(text, dest, { voice = TTS_VOICE, instructions = TTS_INSTRUCTIONS } = {}) {
  const key = getEnv('OPENAI_KEY') || getEnv('OPENAI_API_KEY');
  if (!key) throw new Error('OPENAI_KEY missing from .env — required for TTS');
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: TTS_MODEL, voice, input: text, instructions, response_format: 'wav' }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const raw = dest.replace(/\.wav$/, '.raw.wav');
  writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  // Normalize to 48k mono s16 so every downstream concat sees identical specs.
  await ffmpeg(['-i', raw, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', dest]);
}

const estimateSec = (text) => text.split(/\s+/).filter(Boolean).length / 2.6;

export async function runTts({ force = [], planOnly = false } = {}) {
  const scenes = await loadScenes();
  const cache = makeCache(force);
  mkdirSync(VO_DIR, { recursive: true });
  mkdirSync(ASSETS, { recursive: true });

  // ---- plan/length governor ------------------------------------------------
  const cards = scenes.filter((s) => s.chapter).length;
  let total = cards * TITLE_CARD_SEC;
  const rows = [];
  for (const scene of scenes) {
    let sceneSec = TAIL_HANDLE_SEC;
    for (const [i, beat] of scene.beats.entries()) {
      const beatWav = path.join(VO_DIR, scene.id, `${String(i).padStart(2, '0')}.wav`);
      const hash = sha(beat.vo, TTS_VOICE, TTS_MODEL, TTS_INSTRUCTIONS);
      const cached = cache.fresh('tts', `${scene.id}/${i}`, hash, beatWav);
      sceneSec +=
        (cached ? await probeDuration(beatWav) : estimateSec(beat.vo)) +
        BEAT_GAP_SEC + (scene.dwell?.[i] ?? beat.extraSec ?? 0);
    }
    rows.push({ id: scene.id, sec: sceneSec });
    total += sceneSec;
  }
  console.log('[tts] program plan:');
  for (const r of rows) console.log(`   ${r.id.padEnd(24)} ${r.sec.toFixed(1)}s`);
  console.log(`   ${'title cards'.padEnd(24)} ${(cards * TITLE_CARD_SEC).toFixed(1)}s`);
  console.log(`   TOTAL ≈ ${(total / 60).toFixed(1)} min (target 7–10)`);
  if (total < TOTAL_MIN_SEC || total > TOTAL_MAX_SEC) {
    const msg = `[tts] program length ${(total / 60).toFixed(1)} min is outside 7–10 min`;
    if (planOnly) throw new Error(msg);
    console.warn(`${msg} — adjust narration`);
  }
  if (planOnly) return;

  // ---- render beats ----------------------------------------------------------
  const manifest = { scenes: {} };
  const silences = new Map();
  async function silenceWav(sec) {
    const key = sec.toFixed(2);
    if (!silences.has(key)) {
      const f = path.join(VO_DIR, `gap-${key}.wav`);
      if (!existsSync(f)) {
        await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', key, '-c:a', 'pcm_s16le', f]);
      }
      silences.set(key, f);
    }
    return silences.get(key);
  }

  for (const scene of scenes) {
    const dir = path.join(VO_DIR, scene.id);
    mkdirSync(dir, { recursive: true });
    const beatFiles = [];
    for (const [i, beat] of scene.beats.entries()) {
      const beatWav = path.join(dir, `${String(i).padStart(2, '0')}.wav`);
      const hash = sha(beat.vo, TTS_VOICE, TTS_MODEL, TTS_INSTRUCTIONS);
      if (!cache.fresh('tts', `${scene.id}/${i}`, hash, beatWav)) {
        console.log(`[tts] ${scene.id} beat ${i}: "${beat.vo.slice(0, 50)}…"`);
        await ttsToFile(beat.vo, beatWav);
        cache.stamp('tts', `${scene.id}/${i}`, hash, beatWav);
      }
      beatFiles.push(beatWav);
    }
    // Timing manifest + joined scene WAV (beat, gap+dwell, beat, …).
    const beats = [];
    let t = 0;
    const concatList = [];
    for (const [i, f] of beatFiles.entries()) {
      const dur = await probeDuration(f);
      const gap = BEAT_GAP_SEC + (scene.dwell?.[i] ?? scene.beats[i].extraSec ?? 0);
      beats.push({ startSec: t, endSec: t + dur, durSec: dur, gapSec: gap, text: scene.beats[i].vo });
      t += dur + gap;
      concatList.push(`file '${f}'`, `file '${await silenceWav(gap)}'`);
    }
    const listFile = path.join(dir, 'concat.txt');
    writeFileSync(listFile, concatList.join('\n'));
    const sceneWav = path.join(VO_DIR, `${scene.id}.wav`);
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'pcm_s16le', sceneWav]);
    manifest.scenes[scene.id] = { beats, totalSec: t, wav: sceneWav };
  }

  // ---- fake-mic pad call for the voice chapter -------------------------------
  const padCallSrc = path.join(ASSETS, 'pad-call-src.wav');
  const padCall = path.join(ASSETS, 'pad-call.wav');
  const padText = 'Queue update. Move team eighty, Wildcat Rocketry, to on deck.';
  const padHash = sha(padText, 'ash', TTS_MODEL);
  if (!cache.fresh('tts', 'pad-call', padHash, padCall)) {
    console.log('[tts] pad-call clip for fake mic…');
    await ttsToFile(padText, padCallSrc, {
      voice: 'ash',
      instructions: 'Field radio operator, brisk and clear, slight urgency, plain delivery.',
    });
    await ffmpeg(['-i', padCallSrc, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', padCall]);
    cache.stamp('tts', 'pad-call', padHash, padCall);
  }
  manifest.padCall = { wav: padCall, durSec: await probeDuration(padCall), text: padText };

  writeFileSync(path.join(VO_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`[tts] manifest written — ${Object.keys(manifest.scenes).length} scenes.`);
}
