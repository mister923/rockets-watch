/**
 * Uploads a file to the relay's object store (R2 on Cloudflare, local fs in
 * dev) and returns its key + URL. Returns null on failure so callers can fall
 * back to inlining the data. Same-origin by default; override with ?api=.
 */
function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export async function putFile(
  data: Blob | ArrayBuffer | Uint8Array,
  name: string,
  kind: 'ork' | 'image' | 'misc' = 'misc',
): Promise<{ key: string; url: string } | null> {
  try {
    const body = data instanceof Blob ? data : new Blob([data as BlobPart]);
    const res = await fetch(`${apiBase()}/api/files?name=${encodeURIComponent(name)}&kind=${kind}`, { method: 'POST', body });
    if (!res.ok) return null;
    const j = (await res.json()) as { ok?: boolean; key?: string; url?: string };
    return j.ok && j.key && j.url ? { key: j.key, url: j.url } : null;
  } catch {
    return null;
  }
}

export const fileUrl = (key: string): string => `${apiBase()}/api/files/${key}`;
