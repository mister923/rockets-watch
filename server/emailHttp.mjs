/**
 * Email send via Resend (server-side so the API key is never in the client).
 *   POST /api/email   { to: string[], subject, html?, text? }
 *
 * Key from RESEND_API_KEY (env or .env). From address from EMAIL_FROM (Resend's
 * shared sender works for testing; use a verified domain in production).
 */
import { getEnv } from './loadEnv.mjs';

const RESEND_KEY = getEnv('RESEND_API_KEY');
const FROM = getEnv('EMAIL_FROM') || 'ROCKETS.watch <onboarding@resend.dev>';

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => resolve(d));
    req.on('error', () => resolve(''));
  });
}

/** Returns true if it handled an /api/email request. */
export async function handleEmailHttp(req, res, url) {
  if (url.pathname !== '/api/email') return false;
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false }), true;

  let payload;
  try {
    payload = JSON.parse((await readBody(req)) || '{}');
  } catch {
    return send(res, 400, { ok: false, error: 'bad json' }), true;
  }
  const to = (Array.isArray(payload.to) ? payload.to : [payload.to]).filter(Boolean);
  if (!to.length || !payload.subject) return send(res, 400, { ok: false, error: 'to + subject required' }), true;
  if (!RESEND_KEY) return send(res, 500, { ok: false, error: 'RESEND_API_KEY not configured' }), true;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to, subject: payload.subject, html: payload.html, text: payload.text }),
    });
    const data = await r.json().catch(() => ({}));
    return send(res, r.ok ? 200 : 502, { ok: r.ok, id: data?.id, error: r.ok ? undefined : data }), true;
  } catch (err) {
    return send(res, 502, { ok: false, error: String(err?.message ?? err) }), true;
  }
}
