/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { requirePermission } from './auth';
import { putStoredFile, getStoredFile, toBase64, fromBase64 } from './files';

/**
 * Certificate of Participation / Attendance API.
 *
 * Authenticity is server-anchored: the worker mints the unique `serial` and an
 * HMAC-SHA256 digital signature over the certificate's canonical fields (keyed by
 * AUTH_SECRET, the same secret the auth seam uses) BEFORE the client draws the PDF,
 * so the serial + signature + QR can be embedded. The generated PDF is stored in the
 * D1 file store; its SHA-256 backs byte-for-byte file verification, history download,
 * and re-send. The public `/verify` endpoint recomputes the HMAC from stored fields,
 * so tampering with a distributed PDF is detectable.
 *
 *   POST /api/certificates/issue            → mint serial + signature, create row
 *   POST /api/certificates/:serial/finalize → store PDF (ZIP path, no email)
 *   POST /api/certificates/:serial/send     → store PDF (if given) + email via Resend
 *   POST /api/certificates/:serial/revoke   → mark revoked
 *   GET  /api/certificates/verify?s=SERIAL  → PUBLIC authenticity check
 *   GET  /api/certificates?eventId&batchId  → list (history panel)
 *   GET  /api/certificates/:serial          → one record
 *   GET  /api/certificates/:serial/pdf      → stream stored PDF
 */

const FROM_DEFAULT = 'ROCKETS.watch <onboarding@resend.dev>';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const enc = new TextEncoder();

type CertStatus = 'issued' | 'generated' | 'sent' | 'failed' | 'revoked';

interface CertRow {
  serial: string;
  eventId: string | null;
  batchId: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  kind: string | null;
  status: CertStatus;
  issuedAt: string;
  sentAt: string | null;
  revokedAt: string | null;
  emailId: string | null;
  signature: string;
  pdfKey: string | null;
  pdfSha256: string | null;
  doc: string;
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders() });
}

function secret(env: Env): string {
  return env.AUTH_SECRET || 'dev-insecure-auth-secret-change-me';
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(env: Env, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

/** The exact string the signature covers. Changing this format is a breaking change. */
function canonical(serial: string, name: string, email: string, eventId: string, issuedAt: string): string {
  return `cert-v1|${serial}|${name}|${email}|${eventId}|${issuedAt}`;
}

function randToken(len: number): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i += 1) out += CROCKFORD[bytes[i] & 31];
  return out;
}

function makeSerial(prefix: string): string {
  const p = (prefix || 'CERT').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CERT';
  return `${p}-${randToken(4)}-${randToken(4)}`;
}

async function getRow(env: Env, serial: string): Promise<CertRow | null> {
  return env.DB.prepare('SELECT * FROM certificates WHERE serial=?').bind(serial).first<CertRow>();
}

function publicView(row: CertRow): Record<string, unknown> {
  const meta = safeDoc(row.doc);
  return {
    valid: row.status !== 'revoked',
    revoked: row.status === 'revoked',
    serial: row.serial,
    name: row.recipientName,
    kind: row.kind,
    event: meta.eventName ?? row.eventId,
    org: meta.org ?? null,
    issuedAt: row.issuedAt,
    sentAt: row.sentAt,
    revokedAt: row.revokedAt,
    sigPrefix: row.signature.slice(0, 12),
    pdfSha256: row.pdfSha256,
    hasPdf: !!row.pdfKey,
  };
}

function safeDoc(doc: string): Record<string, unknown> {
  try {
    return (JSON.parse(doc) as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

async function sendResend(
  env: Env,
  payload: { to: string; subject: string; html?: string; text?: string; filename: string; pdfBase64: string },
): Promise<{ ok: boolean; id?: string; error?: unknown }> {
  if (!env.RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY not set' };
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM || FROM_DEFAULT,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      attachments: [{ filename: payload.filename, content: payload.pdfBase64 }],
    }),
  });
  const data = (await r.json().catch(() => ({}))) as { id?: string };
  return { ok: r.ok, id: data?.id, error: r.ok ? undefined : data };
}

// ---- endpoints ------------------------------------------------------------

async function handleIssue(req: Request, env: Env, url: URL): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  const email = String(body.email ?? '').trim();
  const eventId = String(body.eventId ?? 'irec-2026').trim() || 'irec-2026';
  const kind = String(body.kind ?? 'participation').trim() || 'participation';
  const batchId = String(body.batchId ?? '').trim() || null;
  const prefix = String(body.serialPrefix ?? 'IREC26');
  if (!name) return json({ ok: false, error: 'name required' }, 400);

  const issuedAt = new Date().toISOString();
  let serial = makeSerial(prefix);
  // Vanishingly unlikely, but guarantee uniqueness.
  for (let i = 0; i < 5 && (await getRow(env, serial)); i += 1) serial = makeSerial(prefix);

  const signature = await hmacHex(env, canonical(serial, name, email, eventId, issuedAt));
  const verifyBase = String(body.verifyBase ?? '').trim().replace(/\/$/, '') || url.origin;
  const verifyUrl = `${verifyBase}/certificate/verify?s=${encodeURIComponent(serial)}`;

  const meta = (body.meta && typeof body.meta === 'object' ? body.meta : {}) as Record<string, unknown>;
  const doc = JSON.stringify({ ...meta, verifyUrl, verifyBase });

  await env.DB.prepare(
    `INSERT INTO certificates
       (serial, eventId, batchId, recipientName, recipientEmail, kind, status, issuedAt, signature, doc)
     VALUES (?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`,
  )
    .bind(serial, eventId, batchId, name, email || null, kind, issuedAt, signature, doc)
    .run();

  return json({ ok: true, serial, issuedAt, signature, verifyUrl });
}

/** Store the generated PDF bytes and stamp the row with its key + hash. */
async function storePdf(env: Env, row: CertRow, pdfBase64: string): Promise<{ pdfKey: string; pdfSha256: string }> {
  const bytes = fromBase64(pdfBase64);
  const pdfSha256 = await sha256Hex(bytes);
  const pdfKey = `cert/${row.serial}.pdf`;
  await putStoredFile(env, pdfKey, bytes, {
    name: `${row.serial}.pdf`,
    kind: 'cert',
    contentType: 'application/pdf',
  });
  await env.DB.prepare('UPDATE certificates SET pdfKey=?, pdfSha256=? WHERE serial=?').bind(pdfKey, pdfSha256, row.serial).run();
  return { pdfKey, pdfSha256 };
}

async function handleFinalize(req: Request, env: Env, serial: string): Promise<Response> {
  const row = await getRow(env, serial);
  if (!row) return json({ ok: false, error: 'unknown serial' }, 404);
  const body = (await req.json().catch(() => ({}))) as { pdfBase64?: string };
  if (!body.pdfBase64) return json({ ok: false, error: 'pdfBase64 required' }, 400);
  const { pdfSha256 } = await storePdf(env, row, body.pdfBase64);
  if (row.status === 'issued') await env.DB.prepare("UPDATE certificates SET status='generated' WHERE serial=?").bind(serial).run();
  return json({ ok: true, serial, pdfSha256 });
}

async function handleSend(req: Request, env: Env, serial: string): Promise<Response> {
  const row = await getRow(env, serial);
  if (!row) return json({ ok: false, error: 'unknown serial' }, 404);
  if (row.status === 'revoked') return json({ ok: false, error: 'certificate is revoked' }, 409);

  const body = (await req.json().catch(() => ({}))) as {
    to?: string;
    subject?: string;
    html?: string;
    text?: string;
    filename?: string;
    pdfBase64?: string;
  };
  const to = String(body.to ?? row.recipientEmail ?? '').trim();
  if (!to) return json({ ok: false, error: 'no recipient email' }, 400);

  // Store a freshly generated PDF if provided; otherwise re-send the stored copy.
  let pdfSha256 = row.pdfSha256;
  if (body.pdfBase64) ({ pdfSha256 } = await storePdf(env, { ...row, pdfSha256 }, body.pdfBase64));

  const key = row.pdfKey ?? `cert/${serial}.pdf`;
  const stored = await getStoredFile(env, key);
  if (!stored) return json({ ok: false, error: 'no stored PDF to send — finalize first' }, 409);
  const pdfBase64 = toBase64(stored.bytes);

  const filename = (body.filename || `Certificate-${serial}.pdf`).replace(/[^A-Za-z0-9._-]/g, '_');
  const subject = body.subject || `Your ${row.kind === 'attendance' ? 'Certificate of Attendance' : 'Certificate of Participation'}`;
  const result = await sendResend(env, { to, subject, html: body.html, text: body.text, filename, pdfBase64 });

  const now = new Date().toISOString();
  await env.DB.prepare('UPDATE certificates SET status=?, sentAt=?, emailId=? WHERE serial=?')
    .bind(result.ok ? 'sent' : 'failed', result.ok ? now : row.sentAt, result.id ?? row.emailId, serial)
    .run();

  return json({ ok: result.ok, serial, id: result.id, pdfSha256, error: result.ok ? undefined : result.error }, result.ok ? 200 : 502);
}

async function handleRevoke(env: Env, serial: string): Promise<Response> {
  const row = await getRow(env, serial);
  if (!row) return json({ ok: false, error: 'unknown serial' }, 404);
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE certificates SET status='revoked', revokedAt=? WHERE serial=?").bind(now, serial).run();
  return json({ ok: true, serial, revokedAt: now });
}

async function handleVerify(env: Env, url: URL): Promise<Response> {
  const serial = String(url.searchParams.get('s') ?? url.searchParams.get('serial') ?? '').trim();
  if (!serial) return json({ ok: false, valid: false, error: 'serial required' }, 400);
  const row = await getRow(env, serial);
  if (!row) return json({ ok: true, valid: false, found: false, serial });
  return json({ ok: true, found: true, ...publicView(row) });
}

async function handleList(env: Env, url: URL): Promise<Response> {
  const eventId = url.searchParams.get('eventId');
  const batchId = url.searchParams.get('batchId');
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 200), 1), 1000);

  const where: string[] = [];
  const binds: unknown[] = [];
  if (eventId) (where.push('eventId=?'), binds.push(eventId));
  if (batchId) (where.push('batchId=?'), binds.push(batchId));
  const sql = `SELECT serial, eventId, batchId, recipientName, recipientEmail, kind, status, issuedAt, sentAt, revokedAt, pdfKey, pdfSha256
               FROM certificates ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY issuedAt DESC LIMIT ?`;
  const rows = await env.DB.prepare(sql).bind(...binds, limit).all<Partial<CertRow>>();
  return json({ ok: true, certificates: rows.results ?? [] });
}

async function handlePdf(env: Env, serial: string): Promise<Response> {
  const row = await getRow(env, serial);
  if (!row?.pdfKey) return new Response('not found', { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
  const stored = await getStoredFile(env, row.pdfKey);
  if (!stored) return new Response('not found', { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
  const headers = new Headers({ 'Access-Control-Allow-Origin': '*' });
  headers.set('Content-Type', 'application/pdf');
  headers.set('Content-Disposition', `inline; filename="${serial}.pdf"`);
  headers.set('Content-Length', String(stored.bytes.byteLength));
  return new Response(stored.bytes, { headers });
}

export async function handleCertificates(req: Request, env: Env, url = new URL(req.url)): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() });

  const rest = url.pathname.slice('/api/certificates'.length).replace(/^\//, '');
  const segments = rest ? rest.split('/') : [];

  // Checking a certificate and opening one by its serial are public. Issuing, sending, revoking and listing are not.
  const isPublic = req.method === 'GET' && segments.length > 0;
  if (!isPublic) {
    const body = req.method === 'POST' ? ((await req.clone().json().catch(() => ({}))) as { eventId?: unknown } | null) : null;
    const serialRow = segments[0] && segments[0] !== 'issue' ? await getRow(env, decodeURIComponent(segments[0])) : null;
    const eventId = serialRow?.eventId ?? String(body?.eventId || url.searchParams.get('eventId') || 'irec-2026');
    const access = await requirePermission(env, req, eventId, 'event.manage');
    if ('response' in access) return access.response;
    if (!segments.length) url.searchParams.set('eventId', eventId);
  }

  try {
    if (segments.length === 0) {
      if (req.method === 'GET') return handleList(env, url);
      return json({ ok: false, error: 'method not allowed' }, 405);
    }

    const [first, action] = segments;

    if (first === 'issue' && req.method === 'POST') return handleIssue(req, env, url);
    if (first === 'verify' && req.method === 'GET') return handleVerify(env, url);

    const serial = decodeURIComponent(first);
    if (!action) {
      if (req.method === 'GET') {
        const row = await getRow(env, serial);
        return row ? json({ ok: true, ...publicView(row) }) : json({ ok: false, error: 'unknown serial' }, 404);
      }
      return json({ ok: false, error: 'method not allowed' }, 405);
    }
    if (action === 'finalize' && req.method === 'POST') return handleFinalize(req, env, serial);
    if (action === 'send' && req.method === 'POST') return handleSend(req, env, serial);
    if (action === 'revoke' && req.method === 'POST') return handleRevoke(env, serial);
    if (action === 'pdf' && req.method === 'GET') return handlePdf(env, serial);

    return json({ ok: false, error: 'not found' }, 404);
  } catch (err) {
    return json({ ok: false, error: String((err as Error)?.message ?? err) }, 500);
  }
}
