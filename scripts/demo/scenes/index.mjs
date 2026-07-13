/**
 * scenes/index.mjs — ordered scene registry.
 *
 * A scene: {
 *   id, chapter?: {num, title, subtitle},   // chapter ⇒ a title card precedes it
 *   url,                                    // app path, or 'title:outro' for card-scenes
 *   auth?: email, gate?: bool, dpr?: 1|2, browserArgs?: [],
 *   readySelector, beats: [{ vo, run?({page, ui, ctx}) }],
 * }
 * Modules are loaded in filename order; a scene without `chapter` continues
 * the previous chapter (no card).
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function loadScenes() {
  const files = readdirSync(here)
    .filter((f) => /^\d.*\.mjs$/.test(f))
    .sort();
  const scenes = [];
  for (const f of files) {
    const mod = await import(path.join(here, f));
    const scene = mod.default;
    if (!scene?.id || !Array.isArray(scene.beats) || scene.beats.length === 0) {
      throw new Error(`scene module ${f} is malformed`);
    }
    scenes.push(scene);
  }
  return scenes;
}
