/**
 * run.mjs — one-command demo-video builder.
 *
 *   npm run demo:build                 # everything: seed → tts → record → assemble
 *   node scripts/demo/run.mjs --only seed|plan|tts|record|assemble
 *   node scripts/demo/run.mjs --force <stage|sceneId|all>
 *
 * Owns the throwaway dev-server lifecycle; every stage is hash-cached so
 * iterating on narration or a single scene is cheap.
 */
import { parseArgs } from 'node:util';
import { mkdirSync } from 'node:fs';
import { RENDER } from './demo.config.mjs';
import { startServer } from './lib/server.mjs';

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    force: { type: 'string', multiple: true, default: [] },
  },
});

const only = values.only ?? 'all';
const force = values.force ?? [];
const wants = (stage) => only === 'all' || only === stage;

mkdirSync(RENDER, { recursive: true });

// Stages that need the app running.
const NEEDS_SERVER = ['seed', 'record', 'all'];

let server = null;
try {
  if (NEEDS_SERVER.includes(only)) {
    server = await startServer();
  }

  if (wants('seed')) {
    const { seed } = await import('./seed.mjs');
    await seed();
  }
  if (wants('plan') || wants('tts')) {
    const { runTts } = await import('./tts.mjs');
    await runTts({ force, planOnly: only === 'plan' });
  }
  if (wants('record')) {
    const { runRecord } = await import('./record.mjs');
    await runRecord({ force });
  }
  if (wants('assemble')) {
    const { runAssemble } = await import('./assemble.mjs');
    await runAssemble({ force });
  }
  console.log('[demo] done.');
} finally {
  server?.stop();
}
