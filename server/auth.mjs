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
import {
  getUserByEmail,
  upsertUser,
  listMembershipsForUser,
  getInviteByToken,
  getTeamByJoinCode,
  upsertInvite,
  upsertMembership,
} from './db.mjs'

const newRowId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

const SECRET = getEnv('AUTH_SECRET') || 'dev-insecure-auth-secret-change-me'

/**
 * Emails that are ALWAYS platform Super Admins — a global superAdmin membership
 * is auto-granted on sign-in so the owners can never be locked out. Keep in sync
 * with worker/auth.ts.
 */
const BOOTSTRAP_ADMINS = {
  'matt@advancedpropulsion.org': ['superAdmin'],
  'matthewryan923@gmail.com': ['superAdmin'],
}

function ensureBootstrapAdmin(user) {
  const roles = BOOTSTRAP_ADMINS[String(user.email).toLowerCase()]
  if (!roles) {
    const mems = listMembershipsForUser(user.id)
    if (!mems.some((m) => m.role === 'viewer' && m.eventId === 'irec-2026')) upsertMembership({ id: `viewer-${user.id}-irec-2026`, userId: user.id, role: 'viewer', eventId: 'irec-2026', status: 'active', createdAt: new Date().toISOString() })
    return
  }
  const mems = listMembershipsForUser(user.id)
  for (const role of roles) {
    if (mems.some((m) => m.role === role && m.eventId == null)) continue
    upsertMembership({ id: newRowId('mem'), userId: user.id, role, eventId: null, status: 'active', createdAt: new Date().toISOString() })
  }
}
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
  if (!token || typeof token !== 'string' || token.split('.').length !== 2) return null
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
  const principal = m ? verifyToken(m[1]) : null
  if (!principal) return null
  const user = getUserByEmail(principal.email)
  return user && user.id === principal.userId && user.active !== false ? principal : null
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
        subject: `Your ROCKETS.watch sign-in code: ${code}`,
        text: `Your ROCKETS.watch sign-in code is ${code}. It expires in 10 minutes. If you didn't request this, ignore this email.`,
        html: `<div style="font-family:system-ui,sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#1a1a1a"><p style="font-size:12px;letter-spacing:2px;color:#8a6d1a;font-weight:700;margin:0 0 4px">ROCKETS.WATCH</p><h1 style="font-size:20px;margin:0 0 12px">Your sign-in code</h1><p style="margin:0 0 16px;color:#444">Enter this code to sign in. It expires in 10 minutes.</p><div style="font-family:monospace;font-size:34px;font-weight:700;letter-spacing:8px;background:#f4f2ec;border:1px solid #e2ddcf;border-radius:8px;padding:16px;text-align:center">${code}</div><p style="margin:16px 0 0;color:#888;font-size:12px">If you didn't request this, ignore this email.</p></div>`,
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
      if (user?.active === false) return send(res, 403, { ok: false, error: 'account disabled' }), true
      if (!user) {
        user = upsertUser({ email, displayName, kind: 'org', authProvider: 'local', active: true, createdAt: new Date().toISOString() })
      } else {
        user.lastLoginAt = new Date().toISOString()
        upsertUser(user)
      }
      ensureBootstrapAdmin(user)
      return send(res, 200, { ok: true, token: signToken(user), user }), true
    }
    if (route === 'me' && req.method === 'GET') {
      const principal = authenticate(req)
      if (!principal) return send(res, 401, { ok: false, error: 'unauthenticated' }), true
      const user = getUserByEmail(principal.email)
      if (!user) return send(res, 401, { ok: false, error: 'unknown user' }), true
      ensureBootstrapAdmin(user)
      return send(res, 200, { ok: true, user, memberships: listMembershipsForUser(user.id) }), true
    }
    // Accept a team invite — the token↔email binding is the security property.
    if (route === 'accept-invite' && req.method === 'POST') {
      const principal = authenticate(req)
      if (!principal) return send(res, 401, { ok: false, error: 'unauthenticated' }), true
      const { token } = JSON.parse((await readBody(req)) || '{}')
      if (!token) return send(res, 400, { ok: false, error: 'token required' }), true
      const invite = getInviteByToken(token)
      if (!invite || invite.status !== 'pending') return send(res, 404, { ok: false, error: 'invalid or used invite' }), true
      if (String(invite.email).toLowerCase() !== String(principal.email).toLowerCase()) {
        return send(res, 403, { ok: false, error: 'invite is for a different email' }), true
      }
      const user = getUserByEmail(principal.email)
      if (!user) return send(res, 401, { ok: false, error: 'unknown user' }), true
      const now = new Date().toISOString()
      const existing = listMembershipsForUser(user.id).find(
        (m) => String(m.teamId) === String(invite.teamId) && String(m.role) === String(invite.role),
      )
      const membership = existing
        ? { ...existing, status: 'active' }
        : { id: newRowId('mem'), userId: user.id, role: invite.role, eventId: invite.eventId, teamId: invite.teamId, status: 'active', createdAt: now }
      upsertMembership(membership)
      user.kind = 'team'
      upsertUser(user)
      invite.status = 'accepted'
      invite.acceptedAt = now
      invite.acceptedUserId = user.id
      upsertInvite(invite)
      return send(res, 200, { ok: true, memberships: listMembershipsForUser(user.id) }), true
    }
    // Join a team by its captain-shared join code — creates a PENDING membership.
    if (route === 'join-team' && req.method === 'POST') {
      const principal = authenticate(req)
      if (!principal) return send(res, 401, { ok: false, error: 'unauthenticated' }), true
      const { eventId, joinCode } = JSON.parse((await readBody(req)) || '{}')
      if (!eventId || !joinCode) return send(res, 400, { ok: false, error: 'eventId and joinCode required' }), true
      const team = getTeamByJoinCode(eventId, joinCode)
      if (!team) return send(res, 404, { ok: false, error: 'no team matches that join code' }), true
      const user = getUserByEmail(principal.email)
      if (!user) return send(res, 401, { ok: false, error: 'unknown user' }), true
      const existing = listMembershipsForUser(user.id).find((m) => String(m.teamId) === String(team.id))
      if (existing) return send(res, 200, { ok: true, status: existing.status ?? 'active', teamId: team.id, teamName: team.teamName }), true
      const now = new Date().toISOString()
      upsertMembership({ id: newRowId('mem'), userId: user.id, role: 'teamMember', eventId, teamId: team.id, status: 'pending', createdAt: now })
      return send(res, 200, { ok: true, status: 'pending', teamId: team.id, teamName: team.teamName }), true
    }
    return send(res, 404, { ok: false, error: 'unknown auth route' }), true
  } catch (err) {
    return send(res, 500, { ok: false, error: String(err?.message ?? err) }), true
  }
}
