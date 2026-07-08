/**
 * Auth seam (dev / Node) — the ONE place identity is verified.
 *
 * "Lightweight now": passwordless email one-time code + an HMAC-signed bearer
 * token. The code is derived statelessly (HMAC of email + 10-minute window), so
 * there's no code store to manage. "Clerk later": swap `verifyToken` (and the
 * request-code/verify endpoints) for Clerk JWKS verification — nothing else in
 * the app changes, because every caller goes through this module + the client
 * auth seam (src/lib/auth.tsx).
 *
 * Mirror of worker/auth.ts. Keep the token format + code derivation identical.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { getEnv } from './loadEnv.mjs'
import { getUserByEmail, upsertUser, listMembershipsForUser } from './db.mjs'

const SECRET = getEnv('AUTH_SECRET') || 'dev-insecure-auth-secret-change-me'
const TOKEN_TTL_SEC = 30 * 24 * 60 * 60 // 30 days
const CODE_WINDOW_MS = 10 * 60 * 1000 // 10-minute code validity window

if (!getEnv('AUTH_SECRET')) {
  console.warn('[auth] AUTH_SECRET not set — using an insecure dev default. Set AUTH_SECRET in .env / wrangler secret for real deployments.')
}

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const hmac = (data) => createHmac('sha256', SECRET).update(data).digest()

// ---- tokens ---------------------------------------------------------------

export function signToken(user) {
  const payload = { sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }
  const body = b64url(JSON.stringify(payload))
  const sig = b64url(hmac(body))
  return `${body}.${sig}`
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  try {
    const expected = b64url(hmac(body))
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null
    return { userId: payload.sub, email: payload.email }
  } catch {
    return null
  }
}

// ---- one-time login codes (stateless) -------------------------------------

function deriveCode(email, windowIndex) {
  const h = hmac(`code:${String(email).toLowerCase()}:${windowIndex}`)
  return String(h.readUInt32BE(0) % 1000000).padStart(6, '0')
}
function currentWindow() {
  return Math.floor(Date.now() / CODE_WINDOW_MS)
}
export function requestCode(email) {
  return deriveCode(email, currentWindow())
}
export function verifyCode(email, code) {
  const w = currentWindow()
  return code === deriveCode(email, w) || code === deriveCode(email, w - 1)
}

// ---- principal from a request ---------------------------------------------

export function authenticate(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || ''
  const m = /^Bearer\s+(.+)$/i.exec(String(header))
  return m ? verifyToken(m[1]) : null
}

// ---- HTTP -----------------------------------------------------------------

function readBody(req) {
  return new Promise((res) => {
    let d = ''
    req.on('data', (c) => (d += c))
    req.on('end', () => res(d))
    req.on('error', () => res(''))
  })
}
function send(res, status, obj) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.end(JSON.stringify(obj))
}

async function sendCodeEmail(email, code) {
  // Dev: always log the code so local login works without a mail provider.
  console.log(`[auth] login code for ${email}: ${code}`)
  const key = getEnv('RESEND_API_KEY')
  if (!key) return
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: getEnv('EMAIL_FROM') || 'ROCKETS.watch <onboarding@resend.dev>',
        to: email,
        subject: `Your sign-in code: ${code}`,
        text: `Your ROCKETS.watch sign-in code is ${code}. It expires in 10 minutes.`,
      }),
    })
  } catch {
    /* email best-effort in dev */
  }
}

/** Returns true if it handled an /api/auth/* request. */
export async function handleAuthHttp(req, res, url) {
  if (!url.pathname.startsWith('/api/auth/')) return false
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.end()
    return true
  }
  const route = url.pathname.slice('/api/auth/'.length)
  try {
    if (route === 'request-code' && req.method === 'POST') {
      const { email } = JSON.parse((await readBody(req)) || '{}')
      if (!email) return send(res, 400, { ok: false, error: 'email required' }), true
      await sendCodeEmail(String(email).toLowerCase(), requestCode(email))
      return send(res, 200, { ok: true }), true
    }
    if (route === 'verify' && req.method === 'POST') {
      const { email, code, displayName } = JSON.parse((await readBody(req)) || '{}')
      if (!email || !code) return send(res, 400, { ok: false, error: 'email and code required' }), true
      if (!verifyCode(email, String(code))) return send(res, 401, { ok: false, error: 'invalid code' }), true
      let user = getUserByEmail(email)
      if (!user) {
        user = upsertUser({ email, displayName, kind: 'org', authProvider: 'local', active: true, createdAt: new Date().toISOString() })
      } else {
        user.lastLoginAt = new Date().toISOString()
        upsertUser(user)
      }
      return send(res, 200, { ok: true, token: signToken(user), user }), true
    }
    if (route === 'me' && req.method === 'GET') {
      const principal = authenticate(req)
      if (!principal) return send(res, 401, { ok: false, error: 'unauthenticated' }), true
      const user = getUserByEmail(principal.email)
      if (!user) return send(res, 401, { ok: false, error: 'unknown user' }), true
      return send(res, 200, { ok: true, user, memberships: listMembershipsForUser(user.id) }), true
    }
    return send(res, 404, { ok: false, error: 'unknown auth route' }), true
  } catch (err) {
    return send(res, 500, { ok: false, error: String(err?.message ?? err) }), true
  }
}
