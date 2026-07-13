/**
 * record.mjs — Playwright scene recorder.
 *
 * One headed Chrome launch per scene (isolates fake-media flags, keeps clips
 * independent), recordVideo at 1920×1080 with deviceScaleFactor 2 for crisp
 * text. Beats are paced against the TTS timing manifest: beat k's actions
 * start when its narration starts; the scene ends TAIL_HANDLE_SEC after the
 * joined VO ends, so every clip is ≥ VO + handle by construction.
 *
 * Also records a chapter title card ahead of every scene that opens a chapter.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import {
  BASE, BASE_ARGS, CHROME, DEMO_DIR, GATE_HASH, RENDER,
  TAIL_HANDLE_SEC, TITLE_CARD_SEC, WIDTH, HEIGHT,
} from './demo.config.mjs';
import { makeCache, sha, fileSha } from './lib/cache.mjs';
import { makeUi } from './lib/ui.mjs';
import { tokenFor } from './lib/auth.mjs';
import { loadScenes } from './scenes/index.mjs';

const CLIPS = path.join(RENDER, 'clips');
const TMP = path.join(RENDER, 'clips-tmp');
const ASSETS = path.join(RENDER, 'assets');
const OVERLAY_JS = path.join(DEMO_DIR, 'inject', 'overlay.js');
const TITLE_HTML = path.join(DEMO_DIR, 'titles', 'title.html');

const titleUrl = (params) =>
  `${pathToFileURL(TITLE_HTML).href}?${new URLSearchParams(params).toString()}`;

async function launch(extraArgs = []) {
  return chromium.launch({
    headless: true,
    executablePath: CHROME,
    args: [...BASE_ARGS, ...extraArgs],
  });
}

async function newRecordingContext(browser, { dpr = 2 } = {}) {
  mkdirSync(TMP, { recursive: true });
  return browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: dpr,
    recordVideo: { dir: TMP, size: { width: WIDTH, height: HEIGHT } },
  });
}

async function saveClip(page, context, dest) {
  const video = page.video();
  await context.close(); // finalizes the webm
  const tmpPath = await video.path();
  renameSync(tmpPath, dest);
}

async function webglProbe(browser) {
  const page = await browser.newPage();
  const info = await page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { renderer: 'NO WEBGL' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    };
  });
  await page.close();
  console.log(`[record] WebGL renderer: ${info.renderer}`);
  return info;
}

async function recordTitleCard(scene, cache) {
  const { num, title, subtitle } = scene.chapter;
  const dest = path.join(CLIPS, `card-${scene.id}.webm`);
  const hash = sha(fileSha(TITLE_HTML), num, title, subtitle, TITLE_CARD_SEC);
  if (cache.fresh('card', scene.id, hash, dest)) return;
  console.log(`[record] title card ${num}: ${title}`);
  const browser = await launch();
  const context = await newRecordingContext(browser, { dpr: 2 });
  const page = await context.newPage();
  const recStart = Date.now();
  await page.goto(titleUrl({ n: String(num).padStart(2, '0'), title, sub: subtitle }));
  const trimHeadSec = (Date.now() - recStart) / 1000;
  await page.waitForTimeout((TITLE_CARD_SEC + 0.6) * 1000);
  await saveClip(page, context, dest);
  await browser.close();
  writeFileSync(dest.replace(/\.webm$/, '.json'), JSON.stringify({ trimHeadSec }, null, 2));
  cache.stamp('card', scene.id, hash, dest);
}

async function recordScene(scene, voScene, cache, padCallWav) {
  const dest = path.join(CLIPS, `${scene.id}.webm`);
  const metaDest = path.join(CLIPS, `${scene.id}.json`);
  const hash = sha(
    fileSha(path.join(DEMO_DIR, 'scenes', `${scene.id}.mjs`)),
    fileSha(OVERLAY_JS),
    JSON.stringify(voScene.beats.map((b) => [b.startSec, b.endSec])),
  );
  if (cache.fresh('clip', scene.id, hash, dest)) {
    console.log(`[record] ${scene.id}: cached`);
    return;
  }
  console.log(`[record] ${scene.id} (${voScene.totalSec.toFixed(1)}s VO)…`);

  const extraArgs = (scene.browserArgs ?? []).map((a) => a.replace('%ASSETS%', ASSETS));
  const browser = await launch(extraArgs);
  try {
    const context = await newRecordingContext(browser, { dpr: scene.dpr ?? 2 });
    await context.addInitScript({ path: OVERLAY_JS });

    const token = scene.auth ? await tokenFor(scene.auth) : null;
    await context.addInitScript(
      ([gate, tok, imp]) => {
        try {
          if (gate) localStorage.setItem('rw-gate-v1', gate);
          if (tok) localStorage.setItem('rw-auth-token', tok);
          if (imp) localStorage.setItem('rw-impersonate', imp);
        } catch {}
      },
      [scene.gate ? GATE_HASH : null, token, scene.impersonate ?? null],
    );

    const page = await context.newPage();
    const recStart = Date.now();
    const url = scene.url === 'title:outro'
      ? titleUrl({ outro: '1', title: 'ROCKETS.watch', sub: 'app.rockets.watch' })
      : BASE + scene.url;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector(scene.readySelector ?? 'body', { timeout: 30000 });
    const ui = makeUi(page);
    const ctx = { BASE, page, ui, scene };
    if (scene.setup) await scene.setup(ctx);
    if (scene.settleMs !== 0) await page.waitForTimeout(scene.settleMs ?? 900);

    const trimHeadSec = (Date.now() - recStart) / 1000;
    const t0 = Date.now();
    const clock = () => (Date.now() - t0) / 1000;

    for (const [i, beat] of scene.beats.entries()) {
      const timing = voScene.beats[i];
      // Wait for this beat's narration to begin.
      const waitMs = (timing.startSec - clock()) * 1000;
      if (waitMs > 0) await page.waitForTimeout(waitMs);
      if (beat.run) {
        try {
          await beat.run(ctx);
        } catch (e) {
          console.warn(`[record] ${scene.id} beat ${i} action failed: ${e.message.split('\n')[0]}`);
        }
      }
    }
    // Hold until the joined VO (incl. final dwell) ends, plus the tail handle.
    const remainMs = (voScene.totalSec - clock() + TAIL_HANDLE_SEC) * 1000;
    if (remainMs > 0) await page.waitForTimeout(remainMs);

    await saveClip(page, context, dest);
    writeFileSync(metaDest, JSON.stringify({ trimHeadSec }, null, 2));
    cache.stamp('clip', scene.id, hash, dest);
  } finally {
    await browser.close();
  }
}

export async function runRecord({ force = [] } = {}) {
  const scenes = await loadScenes();
  const manifestFile = path.join(RENDER, 'vo', 'manifest.json');
  if (!existsSync(manifestFile)) throw new Error('[record] run tts first — no VO manifest');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const cache = makeCache(force);
  mkdirSync(CLIPS, { recursive: true });

  const probe = await launch();
  await webglProbe(probe);
  await probe.close();

  const only = process.env.DEMO_SCENES?.split(',').filter(Boolean);
  for (const scene of scenes) {
    if (only && !only.includes(scene.id)) continue;
    const voScene = manifest.scenes[scene.id];
    if (!voScene) throw new Error(`[record] no VO for scene ${scene.id} — re-run tts`);
    if (scene.chapter && existsSync(TITLE_HTML)) await recordTitleCard(scene, cache);
    await recordScene(scene, voScene, cache, manifest.padCall?.wav);
  }
  rmSync(TMP, { recursive: true, force: true });
  console.log('[record] all scenes done.');
}
