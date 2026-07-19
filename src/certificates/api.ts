import type { CertificateKind, IssueAuth, IssuedCertificate, VerifyResult } from './types';

/** Optional `?api=https://host` override so a static preview can target a live worker. */
function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export function certificatePdfUrl(serial: string): string {
  return `${apiBase()}/api/certificates/${encodeURIComponent(serial)}/pdf`;
}

/** Base64-encode bytes in chunks (btoa chokes on very large strings). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Hex SHA-256 of bytes (matches the worker's stored pdfSha256). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await r.json().catch(() => ({ ok: false, error: 'bad response' }))) as T;
}

export interface IssueRequest {
  name: string;
  email: string;
  eventId: string;
  kind: CertificateKind;
  batchId: string;
  serialPrefix: string;
  verifyBase: string;
  meta: Record<string, unknown>;
}

export function issueCertificate(req: IssueRequest): Promise<IssueAuth & { ok: boolean; error?: unknown }> {
  return postJson('/api/certificates/issue', req);
}

export function finalizeCertificate(serial: string, pdfBase64: string): Promise<{ ok: boolean; pdfSha256?: string; error?: unknown }> {
  return postJson(`/api/certificates/${encodeURIComponent(serial)}/finalize`, { pdfBase64 });
}

export interface SendRequest {
  /** Omit to re-send to the recipient on record (history re-send). */
  to?: string;
  subject?: string;
  html?: string;
  text?: string;
  filename?: string;
  pdfBase64?: string;
}

export function sendCertificate(serial: string, req: SendRequest): Promise<{ ok: boolean; id?: string; error?: unknown }> {
  return postJson(`/api/certificates/${encodeURIComponent(serial)}/send`, req);
}

export function revokeCertificate(serial: string): Promise<{ ok: boolean; revokedAt?: string; error?: unknown }> {
  return postJson(`/api/certificates/${encodeURIComponent(serial)}/revoke`, {});
}

export async function listCertificates(params: { eventId?: string; batchId?: string; limit?: number } = {}): Promise<IssuedCertificate[]> {
  const qs = new URLSearchParams();
  if (params.eventId) qs.set('eventId', params.eventId);
  if (params.batchId) qs.set('batchId', params.batchId);
  if (params.limit) qs.set('limit', String(params.limit));
  const r = await fetch(`${apiBase()}/api/certificates?${qs.toString()}`);
  const j = (await r.json().catch(() => ({ certificates: [] }))) as { certificates?: IssuedCertificate[] };
  return j.certificates ?? [];
}

export async function verifyCertificate(serial: string): Promise<VerifyResult> {
  const r = await fetch(`${apiBase()}/api/certificates/verify?s=${encodeURIComponent(serial)}`);
  return (await r.json().catch(() => ({ ok: false, found: false }))) as VerifyResult;
}
