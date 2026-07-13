/**
 * demo.config.mjs — single source of truth for the demo-video pipeline.
 *
 * Everything records against a THROWAWAY dev server (:5202, /tmp/rb-demo.db)
 * so the real server/data/event.db is never touched (same technique as the
 * platform-walkthrough PDF, see DECISIONS.md).
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const DEMO_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(DEMO_DIR, '..', '..');
export const RENDER = path.join(DEMO_DIR, 'render');

export const PORT = 5202;
export const BASE = `http://localhost:${PORT}`;
export const EVENT_DB_PATH = '/tmp/rb-demo.db';
export const FILES_DIR = '/tmp/rb-demo-files';
export const EVENT_ID = 'irec-2026';

/** SHA-256 of the shared access code — mirrors src/lib/gate.ts GATE_HASH. */
export const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';

export const CHROME = '/usr/bin/google-chrome';

/** Demo identities (accounts created by seed scripts). */
export const ADMIN_EMAIL = 'admin.fields@demo.rockets.watch';
export const JUDGE_EMAIL = 'judge.rivera@demo.rockets.watch';
export const HERO_TEAM_NUMBER = 31; // AeroBears — DEMO-division roster row

/** Video program. */
export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const TITLE_CARD_SEC = 3.2;
export const TAIL_HANDLE_SEC = 1.0;
export const BEAT_GAP_SEC = 0.35;
export const TOTAL_MIN_SEC = 7 * 60;
export const TOTAL_MAX_SEC = 10 * 60;

/** Voiceover. */
export const TTS_MODEL = 'gpt-4o-mini-tts';
export const TTS_VOICE = 'onyx';
export const TTS_INSTRUCTIONS =
  'Calm, confident product-demo narrator. Measured pace, warm and clear, ' +
  'slight enthusiasm on feature names. No radio-DJ energy.';

/**
 * Base Chrome flags for every recording launch. Recording runs HEADLESS:
 * the CDP screencast then captures the exact emulated viewport (no OS window
 * exists, so letterboxing/WM geometry can't bite), and the EGL-ANGLE flags
 * below give headless Chrome the real Intel GPU for the three.js scenes
 * (default headless falls back to SwiftShader software GL).
 */
export const BASE_ARGS = [
  '--use-gl=angle',
  '--use-angle=gl-egl',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--hide-scrollbars',
  '--force-color-profile=srgb',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--autoplay-policy=no-user-gesture-required',
  '--font-render-hinting=none',
  '--no-first-run',
  '--no-default-browser-check',
];
