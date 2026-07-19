/**
 * gate.ts — a lightweight shared-password gate for the non-public pages.
 *
 * Deliberately NOT real auth: it keeps casual visitors out of the private tools.
 * Only the SHA-256 of the password ships in the bundle (never the plaintext),
 * and a matching hash is what's stored to remember an unlock. Anyone determined
 * can still get in — this is a "semi-secure" speed bump, as requested.
 */

/** SHA-256 of the shared access code. Plaintext is never in the source. */
const GATE_HASH = 'a5445a415105c40dfcf90d79ca3d97d769f17df0b333897b7abf32b6bfbc342a';

const STORAGE_KEY = 'rw-gate-v1';

/** The ONLY public routes. Everything else (incl. the landing index) is gated.
 *  /certificate/verify is public so recipients can verify a certificate via its
 *  QR without the access code; the /certificate studio itself stays gated. */
export const PUBLIC_PATHS = ['/spectator', '/team-portal', '/certificate/verify'];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Non-interactive unlock for headless contexts (e.g. the OBS Browser Source on
 * /overlay, which can't type a password). Add `?gate=<hash>` to the URL — the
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

/** Hash the entered password; on a match, remember it and return true. */
export async function unlock(password: string): Promise<boolean> {
  const hash = await sha256Hex(password);
  if (hash !== GATE_HASH) return false;
  try {
    localStorage.setItem(STORAGE_KEY, hash);
  } catch {
    /* private mode — still unlocked for this load */
  }
  return true;
}

export function lock(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
