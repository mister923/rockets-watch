/**
 * music.mjs — royalty-free bed.
 *
 * Priority: MUSIC_FILE env override → downloaded CC-BY track (Kevin MacLeod /
 * incompetech; attribution written next to the render) → sox-synthesized
 * ambient drone (bland by design; sits cleanly under narration).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RENDER } from './demo.config.mjs';
import { probeDuration, run } from './lib/ffmpeg.mjs';

const MUSIC_DIR = path.join(RENDER, 'music');

const CANDIDATES = [
  {
    name: 'Tranquility Base',
    url: 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Tranquility%20Base.mp3',
  },
  {
    name: 'Floating Cities',
    url: 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Floating%20Cities.mp3',
  },
  {
    name: 'Deep Relaxation',
    url: 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Deep%20Relaxation.mp3',
  },
];

async function download(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 200_000) throw new Error('file too small');
  writeFileSync(dest, buf);
}

export async function ensureMusic() {
  mkdirSync(MUSIC_DIR, { recursive: true });

  if (process.env.MUSIC_FILE) {
    console.log(`[music] using MUSIC_FILE=${process.env.MUSIC_FILE}`);
    return process.env.MUSIC_FILE;
  }

  const bed = path.join(MUSIC_DIR, 'bed.mp3');
  if (existsSync(bed)) return bed;

  for (const c of CANDIDATES) {
    try {
      console.log(`[music] downloading "${c.name}" (incompetech, CC-BY 4.0)…`);
      await download(c.url, bed);
      const dur = await probeDuration(bed);
      if (dur < 90) throw new Error(`too short (${dur}s)`);
      writeFileSync(
        path.join(MUSIC_DIR, 'ATTRIBUTION.txt'),
        `Music: "${c.name}" — Kevin MacLeod (incompetech.com)\n` +
          `Licensed under Creative Commons: By Attribution 4.0\n` +
          `https://creativecommons.org/licenses/by/4.0/\n` +
          `\nInclude this credit in the video description.\n`,
      );
      console.log(`[music] ok — ${dur.toFixed(0)}s`);
      return bed;
    } catch (e) {
      console.warn(`[music] "${c.name}" failed (${e.message}) — trying next`);
    }
  }

  // Offline fallback: slow ambient drone via sox.
  console.warn('[music] downloads failed — synthesizing ambient pad with sox');
  const pad = path.join(MUSIC_DIR, 'bed-synth.wav');
  await run('sox', [
    '-n', '-r', '48000', '-c', '2', pad,
    'synth', '600', 'sine', '55', 'sine', '82.4', 'sine', '110', 'sine', '164.8',
    'gain', '-18',
    'chorus', '0.6', '0.9', '55', '0.4', '0.25', '2', '-t',
    'reverb', '70', '50', '100',
    'tremolo', '0.08', '25',
    'fade', 't', '4', '600', '6',
  ]);
  writeFileSync(
    path.join(MUSIC_DIR, 'ATTRIBUTION.txt'),
    'Music: synthesized ambient pad (sox) — no attribution required.\n',
  );
  return pad;
}
