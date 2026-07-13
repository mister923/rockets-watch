/**
 * assemble.mjs — three-pass assembly. No xfade chains, no offset bookkeeping.
 *
 *  Pass A  per-segment mezzanine: CFR 30, 1920×1080, yuv420p, VO muxed with
 *          apad + -t so audio and video length are locked per segment
 *          (drift is structurally impossible). CRF 14 keeps generational
 *          loss invisible.
 *  Pass B  concat demuxer, stream copy.
 *  Pass C  music bed (ducked by VO via sidechaincompress) + two-pass linear
 *          loudnorm to −16 LUFS, final x264 CRF 18 + AAC + faststart.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  FPS, RENDER, TAIL_HANDLE_SEC, TITLE_CARD_SEC, WIDTH, HEIGHT,
} from './demo.config.mjs';
import { makeCache, sha } from './lib/cache.mjs';
import { ffmpeg, probeDuration, run } from './lib/ffmpeg.mjs';
import { loadScenes } from './scenes/index.mjs';
import { ensureMusic } from './music.mjs';

const CLIPS = path.join(RENDER, 'clips');
const MEZZ = path.join(RENDER, 'mezz');
const OUT = path.join(RENDER, 'out');

const frameQuant = (sec) => Math.ceil(sec * FPS) / FPS;
const stat = (f) => {
  const s = statSync(f);
  return `${s.size}:${s.mtimeMs}`;
};
const readMeta = (webm) => {
  const f = webm.replace(/\.webm$/, '.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { trimHeadSec: 0 };
};

/** Ordered segment list: [card?, scene] per storyboard entry. */
async function buildSegments() {
  let scenes = await loadScenes();
  const only = process.env.DEMO_SCENES?.split(',').filter(Boolean);
  if (only) scenes = scenes.filter((s) => only.includes(s.id));
  const manifest = JSON.parse(readFileSync(path.join(RENDER, 'vo', 'manifest.json'), 'utf8'));
  const segments = [];
  for (const scene of scenes) {
    if (scene.chapter) {
      segments.push({ kind: 'card', id: `card-${scene.id}`, video: path.join(CLIPS, `card-${scene.id}.webm`) });
    }
    segments.push({
      kind: 'scene',
      id: scene.id,
      video: path.join(CLIPS, `${scene.id}.webm`),
      vo: manifest.scenes[scene.id].wav,
      voSec: manifest.scenes[scene.id].totalSec,
    });
  }
  return segments;
}

async function mezzanine(seg, index, nextIsCard, isLast, cache) {
  const dest = path.join(MEZZ, `${String(index).padStart(2, '0')}-${seg.id}.mkv`);
  const meta = readMeta(seg.video);
  const trim = meta.trimHeadSec ?? 0;

  let segSec;
  if (seg.kind === 'card') {
    segSec = frameQuant(TITLE_CARD_SEC);
  } else {
    segSec = frameQuant(seg.voSec + TAIL_HANDLE_SEC);
  }

  const hash = sha(stat(seg.video), seg.vo ? stat(seg.vo) : 'none', trim, segSec, nextIsCard, isLast, 'v3');
  if (cache.fresh('mezz', seg.id, hash, dest)) return dest;
  console.log(`[assemble] mezz ${seg.id} (${segSec.toFixed(2)}s)`);

  const fades = [];
  if (nextIsCard || isLast) fades.push(`fade=t=out:st=${(segSec - 0.45).toFixed(2)}:d=0.45`);

  const vf = [
    `trim=start=${trim.toFixed(3)}`,
    'setpts=PTS-STARTPTS',
    `fps=${FPS}`,
    `scale=${WIDTH}:${HEIGHT}:flags=lanczos`,
    'setsar=1',
    'format=yuv420p',
    `tpad=stop_mode=clone:stop_duration=${(segSec + 2).toFixed(2)}`,
    ...fades,
  ].join(',');

  const audioInput = seg.vo
    ? ['-i', seg.vo]
    : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono'];

  await ffmpeg([
    '-i', seg.video,
    ...audioInput,
    '-filter_complex',
    `[0:v]${vf}[v];[1:a]aresample=48000,apad[a]`,
    '-map', '[v]', '-map', '[a]',
    '-t', segSec.toFixed(3),
    '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast',
    '-c:a', 'pcm_s16le',
    dest,
  ]);
  cache.stamp('mezz', seg.id, hash, dest);
  return dest;
}

export async function runAssemble({ force = [] } = {}) {
  const cache = makeCache(force);
  mkdirSync(MEZZ, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  const segments = await buildSegments();
  for (const seg of segments) {
    if (!existsSync(seg.video)) throw new Error(`[assemble] missing clip ${seg.video} — run record`);
  }

  // ---- Pass A ---------------------------------------------------------------
  const mezzFiles = [];
  for (const [i, seg] of segments.entries()) {
    const nextIsCard = segments[i + 1]?.kind === 'card';
    const isLast = i === segments.length - 1;
    mezzFiles.push(await mezzanine(seg, i, nextIsCard, isLast, cache));
  }

  // ---- Pass B ---------------------------------------------------------------
  const listFile = path.join(MEZZ, 'segments.txt');
  writeFileSync(listFile, mezzFiles.map((f) => `file '${f}'`).join('\n'));
  const program = path.join(MEZZ, 'program.mkv');
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', program]);
  const totalSec = await probeDuration(program);
  console.log(`[assemble] program: ${(totalSec / 60).toFixed(2)} min`);

  // ---- Pass C ---------------------------------------------------------------
  const music = await ensureMusic();
  const duckChain =
    `[0:a]asplit[vo][key];` +
    `[1:a]aresample=48000,volume=-28dB,afade=t=in:d=2,atrim=0:${totalSec.toFixed(2)},` +
    `afade=t=out:st=${(totalSec - 4).toFixed(2)}:d=4[mus];` +
    `[mus][key]sidechaincompress=threshold=0.015:ratio=8:attack=120:release=900[duck];` +
    `[vo][duck]amix=inputs=2:normalize=0:duration=first[mix]`;

  // loudnorm pass 1: measure
  console.log('[assemble] loudnorm measure…');
  const { stderr } = await run('ffmpeg', [
    '-hide_banner', '-i', program, '-stream_loop', '-1', '-i', music,
    '-filter_complex', `${duckChain};[mix]loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json[ln]`,
    '-map', '[ln]', '-f', 'null', '-',
  ]);
  const jsonMatch = stderr.match(/\{[^]*?"input_i"[^]*?\}/);
  if (!jsonMatch) throw new Error('[assemble] loudnorm measure failed');
  const m = JSON.parse(jsonMatch[0]);

  const final = path.join(OUT, 'rockets-watch-demo.mp4');
  console.log('[assemble] final encode…');
  await ffmpeg([
    '-i', program, '-stream_loop', '-1', '-i', music,
    '-filter_complex',
    `${duckChain};[mix]loudnorm=I=-16:TP=-1.5:LRA=11:` +
      `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:` +
      `measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true[aout]`,
    '-map', '0:v', '-map', '[aout]',
    '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
    '-movflags', '+faststart',
    final,
  ]);
  console.log(`[assemble] done → ${final} (${(await probeDuration(final) / 60).toFixed(2)} min)`);
  return final;
}
