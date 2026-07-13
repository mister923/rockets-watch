/**
 * server.mjs — lifecycle for the throwaway demo dev server.
 *
 * Spawns `vite --port 5202` with EVENT_DB_PATH=/tmp/rb-demo.db, waits until it
 * answers, and guarantees teardown on exit. Refuses to start if the port is
 * already taken (protects against clobbering a running dev session).
 */
import { spawn } from 'node:child_process';
import { EVENT_DB_PATH, FILES_DIR, PORT, BASE, REPO_ROOT } from '../demo.config.mjs';

async function portResponds() {
  try {
    const res = await fetch(BASE, { signal: AbortSignal.timeout(2000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

export async function startServer({ log = console.log } = {}) {
  if (await portResponds()) {
    throw new Error(
      `Port ${PORT} is already in use — refusing to start the demo server. ` +
        `Stop whatever is on :${PORT} first (the demo owns this port).`,
    );
  }
  log(`[server] starting vite on :${PORT} with EVENT_DB_PATH=${EVENT_DB_PATH} FILES_DIR=${FILES_DIR}`);
  const child = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
    cwd: REPO_ROOT,
    env: { ...process.env, EVENT_DB_PATH, FILES_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`[server] vite exited early (${child.exitCode}):\n${out.slice(-2000)}`);
    }
    if (await portResponds()) {
      log(`[server] up at ${BASE}`);
      const stop = () => {
        if (child.exitCode === null) {
          try {
            child.kill('SIGTERM');
          } catch {
            /* already gone */
          }
        }
      };
      process.on('exit', stop);
      process.on('SIGINT', () => {
        stop();
        process.exit(130);
      });
      return { child, stop, logs: () => out };
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  child.kill('SIGTERM');
  throw new Error(`[server] vite did not answer on :${PORT} within 60s:\n${out.slice(-2000)}`);
}
