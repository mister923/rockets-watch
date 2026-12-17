/** This machine or a private network, where a separate local relay is normal. */
function isLocalHost(host: string): boolean {
  return /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|\[::1\])$/.test(host) || host.endsWith('.local');
}

/**
 * Where API calls go: this site, or for local development the server named in
 * ?api=. The public site ignores ?api=, because otherwise a crafted link would
 * send the visitor's password and session to somebody else's server.
 */
export function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    if (!p || !/^https?:\/\//.test(p) || !isLocalHost(window.location.hostname) || !isLocalHost(new URL(p).hostname)) return '';
    return p.replace(/\/$/, '');
  } catch {
    return '';
  }
}
