/**
 * certificatesHttp.mjs — dev/standalone equivalent of worker/certificates.ts.
 *
 * Same endpoints, same HMAC signing (keyed by AUTH_SECRET, identical canonical
 * string), backed by better-sqlite3 (its own `certificates` table in the event DB,
 * outside the snapshot replace-all) and the on-disk file store used by filesHttp.
 * Keeping the two in lockstep means a certificate issued locally verifies in prod
 * and vice-versa.
 */
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from './loadEnv.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.EVENT_DB_PATH || resolve(here, 'data', 'event.db');
const FILES_DIR = process.env.FILES_DIR || resolve(here, 'data', 'files');
const FROM_DEFAULT = 'ROCKETS.watch <onboarding@resend.dev>';
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

let db = null;
function open() {
  if (db) return db;
  mkdirSync(dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS certificates (
    serial TEXT PRIMARY KEY,
    eventId TEXT, batchId TEXT,
    recipientName TEXT, recipientEmail TEXT, kind TEXT,
    status TEXT NOT NULL,
    issuedAt TEXT NOT NULL, sentAt TEXT, revokedAt TEXT,
    emailId TEXT, signature TEXT NOT NULL,
    pdfKey TEXT, pdfSha256 TEXT,
    doc TEXT NOT NULL
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_certificates_batch ON certificates (batchId, issuedAt)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_certificates_event ON certificates (eventId, issuedAt)');
  return db;
}

function secret() {
  return getEnv('AUTH_SECRET') || 'dev-insecure-auth-secret-change-me';
}
function hmacHex(data) {
  return crypto.createHmac('sha256', secret()).update(data).digest('hex');
}
function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}
function canonical(serial, name, email, eventId, issuedAt) {
  return `cert-v1|${serial}|${name}|${email}|${eventId}|${issuedAt}`;
}
function randToken(len) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) out += CROCKFORD[bytes[i] & 31];
  return out;
}
function makeSerial(prefix) {
  const p = (prefix || 'CERT').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CERT';
  return `${p}-${randToken(4)}-${randToken(4)}`;
}

function getRow(serial) {
  return open().prepare('SELECT * FROM certificates WHERE serial=?').get(serial) || null;
}
function safeDoc(doc) {
  try {
    return JSON.parse(doc) || {};
  } catch {
    return {};
  }
}
function publicView(row) {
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
    sigPrefix: (row.signature || '').slice(0, 12),
    pdfSha256: row.pdfSha256,
    hasPdf: !!row.pdfKey,
  };
}

function pdfPath(serial) {
  return resolve(FILES_DIR, 'cert', `${serial}.pdf`);
}
function storePdf(row, pdfBase64) {
  const bytes = Buffer.from(pdfBase64, 'base64');
  const pdfSha256 = sha256Hex(bytes);
  const full = pdfPath(row.serial);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  const pdfKey = `cert/${row.serial}.pdf`;
  open().prepare('UPDATE certificates SET pdfKey=?, pdfSha256=? WHERE serial=?').run(pdfKey, pdfSha256, row.serial);
  return { pdfKey, pdfSha256, bytes };
}

async function sendResend(payload) {
  const key = getEnv('RESEND_API_KEY');
  if (!key) return { ok: false, error: 'RESEND_API_KEY not set' };
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: getEnv('EMAIL_FROM') || FROM_DEFAULT,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      attachments: [{ filename: payload.filename, content: payload.pdfBase64 }],
    }),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, id: data?.id, error: r.ok ? undefined : data };
}

// ---- http plumbing --------------------------------------------------------

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}
function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((ok) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => ok(d));
    req.on('error', () => ok(''));
  });
}
async function readJson(req) {
  try {
    return JSON.parse((await readBody(req)) || '{}');
  } catch {
    return {};
  }
}

/** Returns true if it handled an /api/certificates request. */
export async function handleCertificatesHttp(req, res, url) {
  if (url.pathname !== '/api/certificates' && !url.pathname.startsWith('/api/certificates/')) return false;
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  const rest = url.pathname.slice('/api/certificates'.length).replace(/^\//, '');
  const segments = rest ? rest.split('/') : [];

  try {
    // GET /api/certificates → list
    if (segments.length === 0) {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false }), true;
      const eventId = url.searchParams.get('eventId');
      const batchId = url.searchParams.get('batchId');
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 200), 1), 1000);
      const where = [];
      const args = [];
      if (eventId) (where.push('eventId=?'), args.push(eventId));
      if (batchId) (where.push('batchId=?'), args.push(batchId));
      const sql = `SELECT serial, eventId, batchId, recipientName, recipientEmail, kind, status, issuedAt, sentAt, revokedAt, pdfKey, pdfSha256
                   FROM certificates ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                   ORDER BY issuedAt DESC LIMIT ?`;
      const rows = open().prepare(sql).all(...args, limit);
      return sendJson(res, 200, { ok: true, certificates: rows }), true;
    }

    const [first, action] = segments;

    // POST /api/certificates/issue
    if (first === 'issue') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false }), true;
      const body = await readJson(req);
      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim();
      const eventId = String(body.eventId ?? 'irec-2026').trim() || 'irec-2026';
      const kind = String(body.kind ?? 'participation').trim() || 'participation';
      const batchId = String(body.batchId ?? '').trim() || null;
      const prefix = String(body.serialPrefix ?? 'IREC26');
      if (!name) return sendJson(res, 400, { ok: false, error: 'name required' }), true;

      const issuedAt = new Date().toISOString();
      let serial = makeSerial(prefix);
      for (let i = 0; i < 5 && getRow(serial); i += 1) serial = makeSerial(prefix);
      const signature = hmacHex(canonical(serial, name, email, eventId, issuedAt));
      const verifyBase = (String(body.verifyBase ?? '').trim().replace(/\/$/, '')) || url.origin;
      const verifyUrl = `${verifyBase}/certificate/verify?s=${encodeURIComponent(serial)}`;
      const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
      const doc = JSON.stringify({ ...meta, verifyUrl, verifyBase });

      open()
        .prepare(
          `INSERT INTO certificates (serial, eventId, batchId, recipientName, recipientEmail, kind, status, issuedAt, signature, doc)
           VALUES (?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`,
        )
        .run(serial, eventId, batchId, name, email || null, kind, issuedAt, signature, doc);
      return sendJson(res, 200, { ok: true, serial, issuedAt, signature, verifyUrl }), true;
    }

    // GET /api/certificates/verify?s=SERIAL
    if (first === 'verify') {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false }), true;
      const serial = String(url.searchParams.get('s') ?? url.searchParams.get('serial') ?? '').trim();
      if (!serial) return sendJson(res, 400, { ok: false, valid: false, error: 'serial required' }), true;
      const row = getRow(serial);
      if (!row) return sendJson(res, 200, { ok: true, valid: false, found: false, serial }), true;
      return sendJson(res, 200, { ok: true, found: true, ...publicView(row) }), true;
    }

    const serial = decodeURIComponent(first);
    const row = getRow(serial);

    // GET /api/certificates/:serial
    if (!action) {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false }), true;
      if (!row) return sendJson(res, 404, { ok: false, error: 'unknown serial' }), true;
      return sendJson(res, 200, { ok: true, ...publicView(row) }), true;
    }

    if (!row) return sendJson(res, 404, { ok: false, error: 'unknown serial' }), true;

    // POST /api/certificates/:serial/finalize
    if (action === 'finalize' && req.method === 'POST') {
      const body = await readJson(req);
      if (!body.pdfBase64) return sendJson(res, 400, { ok: false, error: 'pdfBase64 required' }), true;
      const { pdfSha256 } = storePdf(row, body.pdfBase64);
      if (row.status === 'issued') open().prepare("UPDATE certificates SET status='generated' WHERE serial=?").run(serial);
      return sendJson(res, 200, { ok: true, serial, pdfSha256 }), true;
    }

    // POST /api/certificates/:serial/send
    if (action === 'send' && req.method === 'POST') {
      if (row.status === 'revoked') return sendJson(res, 409, { ok: false, error: 'certificate is revoked' }), true;
      const body = await readJson(req);
      const to = String(body.to ?? row.recipientEmail ?? '').trim();
      if (!to) return sendJson(res, 400, { ok: false, error: 'no recipient email' }), true;

      let pdfSha256 = row.pdfSha256;
      if (body.pdfBase64) ({ pdfSha256 } = storePdf(row, body.pdfBase64));
      const full = pdfPath(serial);
      if (!existsSync(full)) return sendJson(res, 409, { ok: false, error: 'no stored PDF to send — finalize first' }), true;
      const pdfBase64 = readFileSync(full).toString('base64');

      const filename = (body.filename || `Certificate-${serial}.pdf`).replace(/[^A-Za-z0-9._-]/g, '_');
      const subject = body.subject || `Your ${row.kind === 'attendance' ? 'Certificate of Attendance' : 'Certificate of Participation'}`;
      const result = await sendResend({ to, subject, html: body.html, text: body.text, filename, pdfBase64 });

      const now = new Date().toISOString();
      open()
        .prepare('UPDATE certificates SET status=?, sentAt=?, emailId=? WHERE serial=?')
        .run(result.ok ? 'sent' : 'failed', result.ok ? now : row.sentAt, result.id ?? row.emailId, serial);
      return sendJson(res, result.ok ? 200 : 502, { ok: result.ok, serial, id: result.id, pdfSha256, error: result.ok ? undefined : result.error }), true;
    }

    // POST /api/certificates/:serial/revoke
    if (action === 'revoke' && req.method === 'POST') {
      const now = new Date().toISOString();
      open().prepare("UPDATE certificates SET status='revoked', revokedAt=? WHERE serial=?").run(now, serial);
      return sendJson(res, 200, { ok: true, serial, revokedAt: now }), true;
    }

    // GET /api/certificates/:serial/pdf
    if (action === 'pdf' && req.method === 'GET') {
      const full = pdfPath(serial);
      if (!row.pdfKey || !existsSync(full)) {
        res.statusCode = 404;
        res.end('not found');
        return true;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${serial}.pdf"`);
      res.end(readFileSync(full));
      return true;
    }

    return sendJson(res, 404, { ok: false, error: 'not found' }), true;
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: String(err?.message ?? err) }), true;
  }
}
