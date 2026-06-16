/**
 * loadEnv.mjs — minimal .env reader for the Node relay (dev + standalone).
 *
 * Vite only exposes VITE_-prefixed vars to client code; server-side .mjs
 * handlers read process.env, which isn't populated from .env automatically.
 * This lazily parses the project .env once and fills in any missing keys, so
 * secrets like OPENAI_KEY work no matter how the relay was launched.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let loaded = false;

function loadDotEnv() {
  if (loaded) return;
  loaded = true;
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const txt = readFileSync(resolve(here, '..', '.env'), 'utf8');
    for (const line of txt.split('\n')) {
      const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      const key = m[1];
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    /* no .env — rely on the real environment */
  }
}

export function getEnv(name) {
  loadDotEnv();
  return process.env[name];
}
