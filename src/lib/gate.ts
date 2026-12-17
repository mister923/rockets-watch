/**
 * gate.ts — the display key for /overlay, the one page OBS loads unattended.
 *
 * Not an account: the SHA-256 of the display code ships in the bundle, and a
 * matching hash is what is stored to remember an unlock. It keeps casual
 * visitors off the overlay and grants nothing else. Every page a person
 * operates uses their account instead (AuthGate).
 */

/** SHA-256 of the display code. Plaintext is never in the source. */
const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';

const STORAGE_KEY = 'rw-gate-v1';

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Non-interactive unlock for the OBS Browser Source, which can't type. Add `?gate=<hash>` to the URL — the
 * hash, never the plaintext, grants access and is remembered. Returns true if
 * the URL granted access.
 */
export function urlGrantsAccess(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('gate');
    if (param && param.toLowerCase() === GATE_HASH) {
      try {
        localStorage.setItem(STORAGE_KEY, GATE_HASH);
      } catch {
        /* private mode — unlocked for this load only */
      }
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function isUnlocked(): boolean {
  if (urlGrantsAccess()) return true;
  try {
    return localStorage.getItem(STORAGE_KEY) === GATE_HASH;
  } catch {
    return false;
  }
}

/** Hash the entered display code; on a match, remember it and return true. */
export async function unlock(code: string): Promise<boolean> {
  const hash = await sha256Hex(code);
  if (hash !== GATE_HASH) return false;
  try {
    localStorage.setItem(STORAGE_KEY, hash);
  } catch {
    /* private mode — still unlocked for this load */
  }
  return true;
}
