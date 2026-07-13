/**
 * seed.mjs — populate the throwaway demo DB with a fully-lived-in event.
 *
 * Layers, in order:
 *   1. scripts/cf-seed.mjs            — 144-team roster + config bundles (state PUT)
 *   2. scripts/seed-judges.mjs        — 12 judges + admin/registration/superAdmin accounts
 *   3. scripts/backfill-captains.mjs  — captain accounts + join codes
 *   4. scripts/seed-demo-full.mjs     — the transactional layer: members, payments,
 *      deliverables (+PDFs), judge assignments, score sheets, rollups, flights,
 *      ops state, sessions, awards, media
 */
import { spawn } from 'node:child_process';
import { BASE, EVENT_ID, REPO_ROOT } from './demo.config.mjs';

function runScript(script, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [script, ...args], { cwd: REPO_ROOT, stdio: 'inherit' });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} exited ${code}`)),
    );
  });
}

export async function seed() {
  console.log('[seed] roster + config (cf-seed)…');
  await runScript('scripts/cf-seed.mjs', [BASE]);
  console.log('[seed] demo judge/org accounts…');
  await runScript('scripts/seed-judges.mjs', [BASE, EVENT_ID]);
  console.log('[seed] captain accounts + join codes…');
  await runScript('scripts/backfill-captains.mjs', [BASE, EVENT_ID]);
  console.log('[seed] full transactional demo layer…');
  await runScript('scripts/seed-demo-full.mjs', [BASE, EVENT_ID]);
  console.log('[seed] complete.');
}
