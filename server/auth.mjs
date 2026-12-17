/**
 * Accounts and sign-in for the dev server (Node + SQLite).
 *
 * /api/auth/* runs the real worker/auth.ts, bundled on first use, over the dev
 * database, so passwords, codes, limits and messages cannot drift from
 * production. The one difference: emails are printed to this console (and only
 * really sent when RESEND_API_KEY is set).
 *
 * `authenticate` is a small synchronous version of the same check, because the
 * dev server's /api/db middleware calls it inline.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { getEnv } from './loadEnv.mjs'
import { getUserByEmail, upsertUser } from './db.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SECRET = getEnv('AUTH_SECRET') || 'dev-insecure-auth-secret-change-me'
const TOKEN_TTL_SEC = 30 * 24 * 60 * 60 // 30 days

if (!getEnv('AUTH_SECRET')) {
  console.warn('[auth] AUTH_SECRET not set — using an insecure dev default. Set AUTH_SECRET in .env / wrangler secret for real deployments.')
}

// ---- database ---------------------------------------------------------------

let db = null
function open() {
  if (db) return db
  getUserByEmail('') // server/db.mjs creates the file and its tables on first use
  db = new Database(process.env.EVENT_DB_PATH || resolve(here, 'data', 'event.db'))
  db.pragma('busy_timeout = 5000')
  db.exec(`CREATE TABLE IF NOT EXISTS auth_challenges (
    email TEXT PRIMARY KEY, digest TEXT NOT NULL, expiresAt INTEGER NOT NULL, requestedAt INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0)`)
  db.exec(readFileSync(resolve(here, '..', 'migrations', '0017_account_passwords.sql'), 'utf8'))
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users (email)')
  } catch {
    console.warn('[auth] this dev database has two accounts with the same email; sign-in uses the first.')
  }
  return db
}

/** The part of the D1 interface the Worker uses, over better-sqlite3. */
const D1 = {
  prepare(sql) {
    let values = []
    const statement = {
      bind(...args) { values = args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)); return statement },
      execute: () => ({ results: [], meta: { changes: open().prepare(sql).run(...values).changes } }),
      first: async () => open().prepare(sql).get(...values) ?? null,
      all: async () => ({ results: open().prepare(sql).all(...values) }),
      run: async () => statement.execute(),
    }
    return statement
  },
  batch: async (statements) => open().transaction(() => statements.map((s) => s.execute()))(),
}

// ---- tokens -------------------------------------------------------------------

const b64url = (buf) => Buffer.from(buf).toString('base64url')
const hmac = (data) => createHmac('sha256', SECRET).update(data).digest()

export function signToken(user, sessionVersion = 0) {
  const body = b64url(JSON.stringify({ sub: user.id, email: user.email, sv: sessionVersion, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }))
  return `${body}.${b64url(hmac(body))}`
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || token.split('.').length !== 2) return null
  const [body, sig] = token.split('.')
  try {
    const a = Buffer.from(sig)
    const b = Buffer.from(b64url(hmac(body)))
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null
    return { userId: payload.sub, email: payload.email, sessionVersion: payload.sv ?? 0 }
  } catch {
    return null
  }
}

export function authenticate(req) {
  const m = /^Bearer\s+(.+)$/i.exec(String(req.headers?.authorization || req.headers?.Authorization || ''))
  const principal = m ? verifyToken(m[1]) : null
  if (!principal) return null
  const user = getUserByEmail(principal.email)
  if (!user || user.id !== principal.userId || user.active === false) return null
  const current = open().prepare('SELECT sessionVersion FROM account_credentials WHERE userId=?').get(principal.userId)?.sessionVersion ?? 0
  return current === principal.sessionVersion ? principal : null
}

/** For local scripts only: a session for `email` in this machine's dev database, creating the account if needed. */
export function devSession(email) {
  const address = String(email).trim().toLowerCase()
  const user = getUserByEmail(address) ?? upsertUser({ email: address, kind: 'org', authProvider: 'local', active: true, createdAt: new Date().toISOString() })
  return signToken(user, open().prepare('SELECT sessionVersion FROM account_credentials WHERE userId=?').get(user.id)?.sessionVersion ?? 0)
}

// ---- the Worker's handlers --------------------------------------------------------

async function deliverEmail(message) {
  const code = /code is (\d{6})/.exec(message.text)?.[1]
  console.log(code ? `[auth] login code for ${message.to}: ${code}` : `[auth] email to ${message.to}: ${message.subject}\n${message.text}`)
  const key = getEnv('RESEND_API_KEY')
  if (!key) return
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: getEnv('EMAIL_FROM') || 'ROCKETS.watch <onboarding@resend.dev>', ...message }),
  }).catch((err) => ({ ok: false, status: String(err) }))
  if (!res.ok) console.warn(`[auth] the email was not sent (${res.status}); use the text above.`)
}

let worker = null
function loadWorker() {
  worker ??= (async () => {
    const { build } = await import('esbuild')
    const out = await build({
      stdin: { contents: "export { handleAuth } from './worker/auth.ts'; export { handleAccounts } from './worker/accountAccess.ts';", resolveDir: resolve(here, '..') },
      bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
    })
    return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
  })()
  return worker
}

async function toRequest(req, url) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  const authorization = req.headers?.authorization
  if (authorization) headers.set('Authorization', authorization)
  headers.set('cf-connecting-ip', req.socket?.remoteAddress ?? 'local')
  const origin = new URL(url.pathname + url.search, `http://${req.headers?.host ?? 'localhost'}`)
  return { request: new Request(origin, { method: req.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }), url: origin }
}

async function respond(res, response) {
  res.statusCode = response.status
  response.headers.forEach((value, key) => res.setHeader(key, value))
  res.end(await response.text())
  return true
}

const env = { DB: D1, AUTH_SECRET: SECRET, DELIVER_EMAIL: deliverEmail }

/** Returns true if it handled an /api/auth/* request. */
export async function handleAuthHttp(req, res, url) {
  if (!url.pathname.startsWith('/api/auth/')) return false
  try {
    const { handleAuth } = await loadWorker()
    const { request, url: full } = await toRequest(req, url)
    return await respond(res, await handleAuth(request, env, full))
  } catch (err) {
    console.error('[auth]', err)
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ok: false, code: 'server_error', error: 'Something went wrong. Please try again in a moment.' }))
    return true
  }
}

/** The Worker's rules for /api/db/{users,memberships,invites}. Returns false for any other path. */
export async function handleAccountsHttp(req, res, url) {
  if (!/^\/api\/db\/(users|memberships|invites)(\/|$)/.test(url.pathname) || req.method === 'OPTIONS') return false
  const { handleAccounts } = await loadWorker()
  const { request, url: full } = await toRequest(req, url)
  return respond(res, await handleAccounts(request, env, full))
}
