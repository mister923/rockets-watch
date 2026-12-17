/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import type { Membership, Role } from '../src/eventData/types';
import { can, roleLabel, type Permission } from '../src/eventData/roles';
import { MAX_PASSWORD_LENGTH, passwordProblem } from '../src/lib/passwordRules';
import {
  getEntity,
  getUserByEmail,
  listMembershipsForUser,
  getInviteByToken,
  getTeamByJoinCode,
  upsertInvite,
  upsertMembership,
} from './db';

/**
 * Accounts and sign-in: the ONE place identity is verified.
 *
 * People sign in with an email address and a password. A single-use code sent
 * by email proves the address the first time and whenever the password is
 * forgotten; setting a password needs that code and nothing else does.
 *
 * Sessions are HMAC-signed bearer tokens that carry the account's session
 * version. Changing a password, disabling an account or "sign out everywhere"
 * raises the version, which ends every older session.
 *
 * server/auth.mjs runs this same file over SQLite for the dev server.
 */

const TOKEN_TTL_SEC = 30 * 24 * 60 * 60;
const CODE_WINDOW_MS = 10 * 60 * 1000;
const CODE_COOLDOWN_MS = 60 * 1000;
const CODE_ATTEMPTS = 5;

const ALGORITHM = 'PBKDF2-SHA-256';
/** The most Workers allows. Stored with every hash, so raising it later upgrades people as they sign in. */
const PBKDF2_ITERATIONS = 100_000;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Wrong passwords allowed per window. One person mistyping is stopped by the
 *  first; the others stop guessing spread over many networks or many accounts.
 *  The IP limit is high because a whole launch site can share one address. */
const LOGIN_LIMITS = { pair: 10, email: 40, ip: 150, windowMs: 15 * MINUTE };
/** Emailed codes per hour. With five tries per code this also caps code guessing. */
const CODE_LIMITS = { email: 6, ip: 150, windowMs: HOUR };

const DEFAULT_EVENT_ID = 'irec-2026';

/**
 * Emails that get platform roles auto-granted (global, eventId:null) on sign-in,
 * so they can never be locked out (even with AUTHZ_ENFORCE on) and need no seed
 * step. Only the repository owner's existing bootstrap accounts belong here.
 */
const BOOTSTRAP_ADMINS: Record<string, Role[]> = {
  'matt@advancedpropulsion.org': ['superAdmin'],
  'matthewryan923@gmail.com': ['superAdmin'],
};

type Row = Record<string, unknown>;
type UserRow = Row & { id: string; email: string };

export interface Principal {
  userId: string;
  email: string;
  sessionVersion: number;
}

// ---- small helpers ----------------------------------------------------------

const enc = new TextEncoder();

function newRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad), (c) => c.charCodeAt(0));
}

/** Compare two strings without revealing where they differ. */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function secret(env: Env): string {
  if (!env.AUTH_SECRET) throw new Error('Authentication is not configured');
  return env.AUTH_SECRET;
}

async function hmac(env: Env, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

const cleanEmail = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const isEmail = (value: string): boolean => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const cleanName = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

// ---- tokens -----------------------------------------------------------------

export async function signToken(env: Env, user: { id: string; email: string }, sessionVersion = 0): Promise<string> {
  const payload = { sub: user.id, email: user.email, sv: sessionVersion, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64url(await hmac(env, body))}`;
}

/** Signature and expiry only. `authenticate` also checks the account and its session version. */
export async function verifyToken(env: Env, token: string | null): Promise<Principal | null> {
  if (!token || token.split('.').length !== 2) return null;
  const [body, sig] = token.split('.');
  try {
    if (!sameString(sig, b64url(await hmac(env, body)))) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(body))) as { sub: string; email: string; exp: number; sv?: number };
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    // Tokens issued before passwords existed have no version and count as 0.
    return { userId: payload.sub, email: payload.email, sessionVersion: payload.sv ?? 0 };
  } catch {
    return null;
  }
}

export async function authenticate(env: Env, req: Request): Promise<Principal | null> {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  const principal = m ? await verifyToken(env, m[1]) : null;
  if (!principal) return null;
  const user = await getUserByEmail(env, principal.email);
  if (!user || user.id !== principal.userId || user.active === false) return null;
  return (await getCredential(env, principal.userId)).sessionVersion === principal.sessionVersion ? principal : null;
}

/**
 * For any API handler: who is calling, if they hold one of `perms` for the event.
 * Returns a ready-made 401/403 response otherwise.
 */
export async function requirePermission(env: Env, req: Request, eventId: string, perms: Permission | Permission[]): Promise<{ principal: Principal } | { response: Response }> {
  const principal = await authenticate(env, req);
  if (!principal) return { response: fail(401, 'signed_out', 'Please sign in.') };
  const memberships = await membershipsOf(env, principal.userId);
  const allowed = (Array.isArray(perms) ? perms : [perms]).some((p) => can(memberships, eventId, p));
  return allowed ? { principal } : { response: fail(403, 'forbidden', 'Your account does not have access to this.') };
}

// ---- credentials --------------------------------------------------------------

interface Credential {
  passwordHash: string | null;
  salt: string | null;
  iterations: number | null;
  sessionVersion: number;
}
const NO_CREDENTIAL: Credential = { passwordHash: null, salt: null, iterations: null, sessionVersion: 0 };

async function getCredential(env: Env, userId: string): Promise<Credential> {
  try {
    const row = await env.DB.prepare('SELECT passwordHash, salt, iterations, sessionVersion FROM account_credentials WHERE userId=?').bind(userId).first<Credential>();
    return row ?? NO_CREDENTIAL;
  } catch (err) {
    // Deployed before migration 0017 ran: nobody has a password or a raised
    // session version yet, so existing sessions stay valid instead of failing.
    if (/no such table/i.test(String(err))) return NO_CREDENTIAL;
    throw err;
  }
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return b64url(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256)));
}

/** Always does the full hashing work, so an unknown address takes as long as a wrong password. */
async function passwordMatches(password: string, cred: Credential): Promise<boolean> {
  const salt = cred.salt ? fromB64url(cred.salt) : new Uint8Array(16);
  const hash = await derive(password.slice(0, MAX_PASSWORD_LENGTH + 1), salt, cred.iterations ?? PBKDF2_ITERATIONS);
  return sameString(hash, cred.passwordHash ?? 'x'.repeat(hash.length)) && !!cred.passwordHash;
}

/** Store a password and end every existing session. Returns the new session version. */
async function storePassword(env: Env, userId: string, password: string): Promise<number> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  const now = new Date().toISOString();
  const row = await env.DB.prepare(`INSERT INTO account_credentials(userId,passwordHash,salt,algorithm,iterations,passwordSetAt,sessionVersion,updatedAt) VALUES(?,?,?,?,?,?,1,?)
    ON CONFLICT(userId) DO UPDATE SET passwordHash=excluded.passwordHash, salt=excluded.salt, algorithm=excluded.algorithm, iterations=excluded.iterations,
      passwordSetAt=excluded.passwordSetAt, updatedAt=excluded.updatedAt, sessionVersion=account_credentials.sessionVersion+1
    RETURNING sessionVersion`).bind(userId, hash, b64url(salt), ALGORITHM, PBKDF2_ITERATIONS, now, now).first<{ sessionVersion: number }>();
  return row!.sessionVersion;
}

/** Re-hash with today's parameters after a correct sign-in. Sessions are unaffected. */
async function upgradeHash(env: Env, userId: string, password: string, cred: Credential): Promise<void> {
  if ((cred.iterations ?? 0) >= PBKDF2_ITERATIONS) return;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  await env.DB.prepare('UPDATE account_credentials SET passwordHash=?, salt=?, algorithm=?, iterations=?, updatedAt=? WHERE userId=? AND passwordHash=?')
    .bind(await derive(password, salt, PBKDF2_ITERATIONS), b64url(salt), ALGORITHM, PBKDF2_ITERATIONS, new Date().toISOString(), userId, cred.passwordHash).run();
}

/** End every session this account has, on every device. */
export async function endSessions(env: Env, userId: string): Promise<void> {
  await env.DB.prepare(`INSERT INTO account_credentials(userId,sessionVersion,updatedAt) VALUES(?,1,?)
    ON CONFLICT(userId) DO UPDATE SET sessionVersion=account_credentials.sessionVersion+1, updatedAt=excluded.updatedAt`).bind(userId, new Date().toISOString()).run();
}

// ---- attempt limits -------------------------------------------------------------

/** Cloudflare sets this header itself; a caller cannot forge it. */
const clientIp = (req: Request): string => req.headers.get('cf-connecting-ip') ?? '';

async function bucketKey(env: Env, name: string): Promise<string> {
  return b64url(await hmac(env, `limit:${name}`)).slice(0, 32);
}

/** Count one attempt. Returns the seconds to wait when the limit is already used up, else 0. */
export async function countAttempt(env: Env, name: string, limit: number, windowMs: number): Promise<number> {
  const now = Date.now();
  const row = await env.DB.prepare(`INSERT INTO auth_rate_limits(bucket,count,resetAt) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET
      count=CASE WHEN auth_rate_limits.resetAt<=? THEN 1 ELSE auth_rate_limits.count+1 END,
      resetAt=CASE WHEN auth_rate_limits.resetAt<=? THEN excluded.resetAt ELSE auth_rate_limits.resetAt END
    RETURNING count, resetAt`).bind(await bucketKey(env, name), now + windowMs, now, now).first<{ count: number; resetAt: number }>();
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM auth_rate_limits WHERE resetAt<?').bind(now).run();
  return row && row.count > limit ? Math.max(1, Math.ceil((row.resetAt - now) / 1000)) : 0;
}

async function forgetAttempts(env: Env, name: string): Promise<void> {
  await env.DB.prepare('DELETE FROM auth_rate_limits WHERE bucket=?').bind(await bucketKey(env, name)).run();
}
async function refundAttempt(env: Env, name: string): Promise<void> {
  await env.DB.prepare('UPDATE auth_rate_limits SET count=MAX(count-1,0) WHERE bucket=?').bind(await bucketKey(env, name)).run();
}

/** Counted before the password is checked, so parallel guesses cannot slip through. */
async function countPasswordAttempt(env: Env, email: string, ip: string): Promise<number> {
  const { pair, email: perEmail, ip: perIp, windowMs } = LOGIN_LIMITS;
  return Math.max(
    await countAttempt(env, `login:pair:${email}:${ip}`, pair, windowMs),
    await countAttempt(env, `login:email:${email}`, perEmail, windowMs),
    ip ? await countAttempt(env, `login:ip:${ip}`, perIp, windowMs) : 0,
  );
}
async function clearPasswordAttempts(env: Env, email: string, ip: string): Promise<void> {
  await forgetAttempts(env, `login:pair:${email}:${ip}`);
  await forgetAttempts(env, `login:email:${email}`);
  if (ip) await refundAttempt(env, `login:ip:${ip}`);
}

// ---- emailed codes --------------------------------------------------------------

/** Check a code and use it up. Five wrong tries also use it up. */
async function consumeCode(env: Env, email: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const digest = b64url(await hmac(env, `otp:${email}:${code}`));
  const attempt = await env.DB.prepare(`UPDATE auth_challenges SET attempts=attempts+1 WHERE email=? AND consumed=0 AND expiresAt>? AND attempts<${CODE_ATTEMPTS} RETURNING digest`)
    .bind(email, Date.now()).first<{ digest: string }>();
  if (!attempt || !sameString(attempt.digest, digest)) return false;
  return !!(await env.DB.prepare('UPDATE auth_challenges SET consumed=1 WHERE email=? AND digest=? AND consumed=0 AND expiresAt>? RETURNING email')
    .bind(email, digest, Date.now()).first());
}

// ---- email ------------------------------------------------------------------------

interface OutgoingEmail { to: string; subject: string; text: string; html: string }

async function sendEmail(env: Env, message: OutgoingEmail): Promise<void> {
  // The dev server supplies DELIVER_EMAIL (it prints to the console), and local
  // tests point RESEND_API_URL at a stand-in. Production sets neither.
  const local = env as Env & { DELIVER_EMAIL?: (m: OutgoingEmail) => Promise<void>; RESEND_API_URL?: string };
  if (typeof local.DELIVER_EMAIL === 'function') return local.DELIVER_EMAIL(message);
  if (!env.RESEND_API_KEY && !local.RESEND_API_URL) throw new Error('Email delivery is not configured');
  const response = await fetch(local.RESEND_API_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY ?? 'local'}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || 'ROCKETS.watch <onboarding@resend.dev>', ...message }),
  });
  if (!response.ok) throw new Error(`Email provider answered ${response.status}`);
}

const escapeHtml = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function emailShell(title: string, body: string, footer: string): string {
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:460px;margin:0 auto;padding:24px;color:#1a1a1a">
  <p style="font-size:12px;letter-spacing:2px;color:#8a6d1a;font-weight:700;margin:0 0 4px">ROCKETS.WATCH</p>
  <h1 style="font-size:20px;margin:0 0 12px">${title}</h1>
  ${body}
  <p style="margin:20px 0 0;color:#666;font-size:13px">${footer}</p>
</div>`;
}

function codeEmail(to: string, code: string): OutgoingEmail {
  const ignore = 'If you did not ask for this, ignore this email. Nobody can get into your account without the code.';
  return {
    to,
    subject: `${code} is your ROCKETS.watch code`,
    text: `Your ROCKETS.watch code is ${code}. Enter it to choose your password. It works once and lasts 10 minutes. ${ignore}`,
    html: emailShell('Choose your password', `<p style="margin:0 0 16px;color:#444">Enter this code on the sign-in page, then choose your password. It works once and lasts 10 minutes.</p>
  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:8px;background:#f4f2ec;border:1px solid #e2ddcf;border-radius:8px;padding:16px;text-align:center">${code}</div>`, ignore),
  };
}

function invitationEmail(to: string, opts: { eventName: string; roles: string; link: string; invitedBy: string }): OutgoingEmail {
  const what = `${opts.invitedBy} added you to ${opts.eventName} on ROCKETS.watch as ${opts.roles}.`;
  const how = `Sign in with ${to}. The first time, we email you a code and you choose a password.`;
  return {
    to,
    subject: `You have been added to ${opts.eventName}`,
    text: `${what}\n\n${how}\n\nGet started: ${opts.link}`,
    html: emailShell(`You have been added to ${escapeHtml(opts.eventName)}`, `<p style="margin:0 0 12px;color:#444">${escapeHtml(what)}</p>
  <p style="margin:0 0 20px;color:#444">${escapeHtml(how)}</p>
  <a href="${escapeHtml(opts.link)}" style="display:inline-block;background:#8d6e1f;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:4px">Get started</a>`,
    'If you were not expecting this, you can ignore it.'),
  };
}

// ---- accounts -----------------------------------------------------------------------

async function membershipsOf(env: Env, userId: string): Promise<Membership[]> {
  return (await listMembershipsForUser(env, userId)) as unknown as Membership[];
}

/** Owner accounts keep their platform role; everyone else can at least view the event. */
async function ensureStartingRoles(env: Env, user: UserRow): Promise<void> {
  const mems = await membershipsOf(env, user.id);
  const createdAt = new Date().toISOString();
  const owner = BOOTSTRAP_ADMINS[user.email.toLowerCase()];
  if (!owner) {
    if (!mems.some((m) => m.role === 'viewer' && m.eventId === DEFAULT_EVENT_ID)) {
      await upsertMembership(env, { id: `viewer-${user.id}-${DEFAULT_EVENT_ID}`, userId: user.id, role: 'viewer', eventId: DEFAULT_EVENT_ID, status: 'active', createdAt });
    }
    return;
  }
  for (const role of owner) {
    if (mems.some((m) => m.role === role && m.eventId == null)) continue;
    await upsertMembership(env, { id: newRowId('mem'), userId: user.id, role, eventId: null, status: 'active', createdAt });
  }
}

/** Find or create. A second request for the same address can never replace the first account. */
async function ensureUser(env: Env, email: string, displayName: string): Promise<UserRow> {
  const known = await getUserByEmail(env, email);
  if (known) return known as UserRow;
  const user = { id: `usr-${crypto.randomUUID()}`, email, displayName: displayName || undefined, kind: 'org', authProvider: 'local', active: true, createdAt: new Date().toISOString() };
  await env.DB.prepare('INSERT INTO users(id,email,kind,active,doc) VALUES(?,?,?,1,?) ON CONFLICT DO NOTHING').bind(user.id, email, user.kind, JSON.stringify(user)).run();
  return (await getUserByEmail(env, email)) as UserRow;
}

/** Change one field without rewriting the row, so it cannot undo someone else's edit (such as disabling it). */
async function setUserField(env: Env, userId: string, field: 'lastLoginAt' | 'displayName' | 'invitedAt', value: string): Promise<void> {
  await env.DB.prepare(`UPDATE users SET doc=json_set(doc,'$.${field}',?) WHERE id=?`).bind(value, userId).run();
}

async function signedIn(env: Env, user: UserRow, sessionVersion: number): Promise<Response> {
  await setUserField(env, user.id, 'lastLoginAt', new Date().toISOString());
  await ensureStartingRoles(env, user);
  const fresh = await getUserByEmail(env, user.email);
  return json({ ok: true, token: await signToken(env, user, sessionVersion), user: fresh, memberships: await membershipsOf(env, user.id) });
}

// ---- HTTP -----------------------------------------------------------------------------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

/** `code` is for the app to act on; `error` is shown to the person as it is. */
function fail(status: number, code: string, error: string, extra: Row = {}): Response {
  return json({ ok: false, code, error, ...extra }, status);
}
const tooMany = (seconds: number, what: string): Response =>
  fail(429, 'rate_limited', `${what} Please wait ${seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`} and try again.`, { retryAfter: seconds });

const BAD_LOGIN = 'That email and password do not match. If you have not chosen a password yet, or forgot it, we can email you a code.';

async function requestCode(env: Env, req: Request, body: Row): Promise<Response> {
  const email = cleanEmail(body.email);
  if (!isEmail(email)) return fail(400, 'bad_email', 'Enter a full email address, like name@school.edu.');
  const now = Date.now();
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
  const digest = b64url(await hmac(env, `otp:${email}:${code}`));

  const previous = await env.DB.prepare('SELECT requestedAt FROM auth_challenges WHERE email=?').bind(email).first<{ requestedAt: number }>();
  const coolDown = previous ? Math.ceil((previous.requestedAt + CODE_COOLDOWN_MS - now) / 1000) : 0;
  if (coolDown > 0) return fail(429, 'code_just_sent', 'We sent a code to this address less than a minute ago. Check your email.', { retryAfter: coolDown });

  const ip = clientIp(req);
  const wait = Math.max(
    await countAttempt(env, `code:email:${email}`, CODE_LIMITS.email, CODE_LIMITS.windowMs),
    ip ? await countAttempt(env, `code:ip:${ip}`, CODE_LIMITS.ip, CODE_LIMITS.windowMs) : 0,
  );
  if (wait) return tooMany(wait, 'Too many codes have been sent.');

  const stored = await env.DB.prepare(`INSERT INTO auth_challenges(email,digest,expiresAt,requestedAt) VALUES(?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET digest=excluded.digest, expiresAt=excluded.expiresAt, requestedAt=excluded.requestedAt, attempts=0, consumed=0
    WHERE auth_challenges.requestedAt <= ? RETURNING email`).bind(email, digest, now + CODE_WINDOW_MS, now, now - CODE_COOLDOWN_MS).first();
  if (!stored) return fail(429, 'code_just_sent', 'We sent a code to this address less than a minute ago. Check your email.', { retryAfter: 60 });
  try {
    await sendEmail(env, codeEmail(email, code));
  } catch (err) {
    console.error('[auth] code email failed:', String((err as Error)?.message ?? err));
    // Nothing was sent, so let them try again straight away.
    await env.DB.prepare('DELETE FROM auth_challenges WHERE email=? AND digest=?').bind(email, digest).run();
    return fail(502, 'email_failed', 'We could not send the email just now. Please try again in a moment.');
  }
  return json({ ok: true, retryAfter: CODE_COOLDOWN_MS / 1000 });
}

async function setPassword(env: Env, req: Request, body: Row): Promise<Response> {
  const email = cleanEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isEmail(email)) return fail(400, 'bad_email', 'Enter a full email address, like name@school.edu.');
  // Checked before the code, so a password we refuse does not use the code up.
  const problem = passwordProblem(password, email);
  if (problem) return fail(400, 'weak_password', problem);
  if (!(await consumeCode(env, email, String(body.code ?? '').replace(/\s/g, '')))) {
    return fail(401, 'bad_code', 'That code is not right, or it has expired. Check the newest email, or send a new code.');
  }
  const name = cleanName(body.displayName);
  const user = await ensureUser(env, email, name);
  if (user.active === false) return fail(403, 'disabled', 'This account has been turned off. Ask your event administrator to turn it back on.');
  if (name && !user.displayName) await setUserField(env, user.id, 'displayName', name);
  const version = await storePassword(env, user.id, password);
  await clearPasswordAttempts(env, email, clientIp(req));
  return signedIn(env, user, version);
}

async function login(env: Env, req: Request, body: Row): Promise<Response> {
  const email = cleanEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isEmail(email) || !password) return fail(400, 'missing', 'Enter your email address and password.');
  const ip = clientIp(req);
  const wait = await countPasswordAttempt(env, email, ip);
  if (wait) return tooMany(wait, 'Too many tries. You can set a new password with an emailed code.');
  const user = (await getUserByEmail(env, email)) as UserRow | null;
  const cred = await getCredential(env, user?.id ?? 'no-such-user');
  if (!(await passwordMatches(password, cred)) || !user) return fail(401, 'bad_login', BAD_LOGIN);
  if (user.active === false) return fail(403, 'disabled', 'This account has been turned off. Ask your event administrator to turn it back on.');
  await upgradeHash(env, user.id, password, cred);
  await clearPasswordAttempts(env, email, ip);
  return signedIn(env, user, cred.sessionVersion);
}

async function changePassword(env: Env, req: Request, principal: Principal, body: Row): Promise<Response> {
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const next = typeof body.newPassword === 'string' ? body.newPassword : '';
  const cred = await getCredential(env, principal.userId);
  if (!cred.passwordHash) return fail(409, 'no_password', 'You have not chosen a password yet. We can email you a code to set one.');
  const problem = passwordProblem(next, principal.email);
  if (problem) return fail(400, 'weak_password', problem);
  const ip = clientIp(req);
  const wait = await countPasswordAttempt(env, principal.email, ip);
  if (wait) return tooMany(wait, 'Too many tries.');
  if (!(await passwordMatches(current, cred))) return fail(401, 'bad_login', 'Your current password is not right.');
  await clearPasswordAttempts(env, principal.email, ip);
  const version = await storePassword(env, principal.userId, next);
  return json({ ok: true, token: await signToken(env, { id: principal.userId, email: principal.email }, version) });
}

/** Volunteers ask for judge access; an event administrator approves it in Staff & roles. */
async function requestJudge(env: Env, principal: Principal, body: Row): Promise<Response> {
  const eventId = String(body.eventId ?? '');
  if (!eventId || !(await getEntity(env, 'events', eventId))) return fail(404, 'no_event', 'That event does not exist.');
  const held = (await membershipsOf(env, principal.userId)).find((m) => m.role === 'judge' && m.eventId === eventId);
  if (!held) await upsertMembership(env, { id: `judge-${principal.userId}-${eventId}`, userId: principal.userId, role: 'judge', eventId, status: 'pending', createdAt: new Date().toISOString() });
  return json({ ok: true, status: held ? held.status ?? 'active' : 'pending' });
}

// ---- staff ------------------------------------------------------------------------------

const TEAM_ROLES = ['teamCaptain', 'teamMember'];

/** Everything the Staff & roles screen shows, limited to what this administrator may see. */
async function staffList(env: Env, principal: Principal, eventId: string): Promise<Response> {
  const mine = await membershipsOf(env, principal.userId);
  if (!can(mine, eventId, 'user.manage')) return fail(403, 'forbidden', 'Only an event administrator can see this list.');
  const globalAdmin = mine.some((m) => m.role === 'superAdmin' && m.eventId == null && m.status !== 'pending');
  const [users, memberships, credentials] = await Promise.all([
    env.DB.prepare('SELECT doc FROM users').all<{ doc: string }>(),
    env.DB.prepare('SELECT doc FROM memberships WHERE eventId=? OR eventId IS NULL').bind(eventId).all<{ doc: string }>(),
    env.DB.prepare('SELECT userId FROM account_credentials WHERE passwordHash IS NOT NULL').all<{ userId: string }>(),
  ]);
  const byUser = new Map<string, Membership[]>();
  for (const m of memberships.results.map((r) => JSON.parse(r.doc) as Membership)) byUser.set(m.userId, [...(byUser.get(m.userId) ?? []), m]);
  const hasPassword = new Set(credentials.results.map((r) => r.userId));
  const people = users.results.map((r) => JSON.parse(r.doc) as Row)
    .filter((u) => globalAdmin || byUser.has(String(u.id)))
    .map((u) => ({
      id: u.id, email: u.email, displayName: u.displayName, active: u.active !== false,
      createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, invitedAt: u.invitedAt,
      hasPassword: hasPassword.has(String(u.id)),
      memberships: byUser.get(String(u.id)) ?? [],
    }));
  return json({ ok: true, globalAdmin, people });
}

async function staffInvite(env: Env, url: URL, principal: Principal, body: Row): Promise<Response> {
  const eventId = String(body.eventId ?? '');
  if (!can(await membershipsOf(env, principal.userId), eventId, 'user.manage')) return fail(403, 'forbidden', 'Only an event administrator can send invitations.');
  const target = (await getEntity(env, 'users', String(body.userId ?? ''))) as UserRow | null;
  const roles = target ? (await membershipsOf(env, target.id)).filter((m) => (m.eventId === eventId || m.eventId == null) && m.status !== 'pending' && !TEAM_ROLES.includes(m.role)) : [];
  if (!target || !roles.length) return fail(404, 'no_role', 'Give this person a role first, then send the invitation.');
  if (target.active === false) return fail(409, 'disabled', 'This account is turned off. Turn it on before sending an invitation.');
  if (await countAttempt(env, `invite:to:${target.id}`, 1, MINUTE)) return fail(429, 'rate_limited', 'An invitation was sent to this person less than a minute ago.');
  const wait = await countAttempt(env, `invite:by:${principal.userId}`, 200, HOUR);
  if (wait) return tooMany(wait, 'Too many invitations have been sent.');
  const event = await getEntity(env, 'events', eventId);
  const sender = await getUserByEmail(env, principal.email);
  // Lead with the jobs; "Viewer" is only worth naming when it is all they have.
  const jobs = roles.filter((m) => m.role !== 'viewer');
  const link = `${url.origin}/login?email=${encodeURIComponent(target.email)}&first=1`;
  try {
    await sendEmail(env, invitationEmail(target.email, {
      eventName: String(event?.name ?? 'the event'),
      roles: [...new Set((jobs.length ? jobs : roles).map((m) => roleLabel(m.role)))].join(' and '),
      link,
      invitedBy: String(sender?.displayName || principal.email),
    }));
  } catch (err) {
    console.error('[auth] invitation email failed:', String((err as Error)?.message ?? err));
    await forgetAttempts(env, `invite:to:${target.id}`);
    return fail(502, 'email_failed', 'The email could not be sent. Copy the link and send it to them yourself.', { link });
  }
  const invitedAt = new Date().toISOString();
  await setUserField(env, target.id, 'invitedAt', invitedAt);
  return json({ ok: true, invitedAt, link });
}

// ---- teams --------------------------------------------------------------------------------

/** Accept a team invite. The invited address must match the signed-in one. */
async function acceptInvite(env: Env, principal: Principal, body: Row): Promise<Response> {
  if (!body.token) return fail(400, 'missing', 'This invite link is incomplete. Ask your captain for a new one.');
  const invite = await getInviteByToken(env, String(body.token));
  if (!invite || invite.status !== 'pending') return fail(404, 'bad_invite', 'This invite has already been used or was withdrawn. Ask your captain for a new one.');
  if (!TEAM_ROLES.includes(String(invite.role)) || (invite.expiresAt && Date.parse(String(invite.expiresAt)) <= Date.now())) {
    return fail(410, 'bad_invite', 'This invite has expired. Ask your captain for a new one.');
  }
  if (cleanEmail(invite.email) !== principal.email.toLowerCase()) {
    return fail(403, 'wrong_email', `This invite was sent to a different email address. You are signed in as ${principal.email}.`);
  }
  const now = new Date().toISOString();
  const existing = (await membershipsOf(env, principal.userId)).find((m) => m.teamId === invite.teamId && m.eventId === invite.eventId && m.role === invite.role);
  await upsertMembership(env, existing
    ? { ...existing, status: 'active' }
    : { id: newRowId('mem'), userId: principal.userId, role: invite.role, eventId: invite.eventId, teamId: invite.teamId, status: 'active', createdAt: now });
  await env.DB.prepare("UPDATE users SET kind='team', doc=json_set(doc,'$.kind','team') WHERE id=?").bind(principal.userId).run();
  await upsertInvite(env, { ...invite, status: 'accepted', acceptedAt: now, acceptedUserId: principal.userId });
  return json({ ok: true, memberships: await membershipsOf(env, principal.userId) });
}

/** Join a team by the code its captain shared. The captain still confirms the request. */
async function joinTeam(env: Env, principal: Principal, body: Row): Promise<Response> {
  const eventId = String(body.eventId ?? '');
  const joinCode = String(body.joinCode ?? '');
  if (!eventId || !joinCode) return fail(400, 'missing', 'Enter the join code your captain shared.');
  const wait = await countAttempt(env, `join:${principal.userId}`, 20, HOUR);
  if (wait) return tooMany(wait, 'Too many tries.');
  const team = await getTeamByJoinCode(env, eventId, joinCode);
  if (!team) return fail(404, 'no_team', 'No team uses that join code. Check it with your captain.');
  const existing = (await membershipsOf(env, principal.userId)).find((m) => m.teamId === team.id && m.eventId === eventId);
  if (!existing) {
    await upsertMembership(env, { id: newRowId('mem'), userId: principal.userId, role: 'teamMember', eventId, teamId: team.id, status: 'pending', createdAt: new Date().toISOString() });
  }
  return json({ ok: true, status: existing ? existing.status ?? 'active' : 'pending', teamId: team.id, teamName: team.teamName });
}

export async function handleAuth(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return json({ ok: true });
  const route = `${req.method} ${url.pathname.slice('/api/auth/'.length)}`;
  try {
    let body: Row = {};
    if (req.method === 'POST') {
      const parsed = await req.json().catch(() => null);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(400, 'bad_request', 'Something went wrong. Reload the page and try again.');
      body = parsed as Row;
    }
    switch (route) {
      case 'POST request-code': return await requestCode(env, req, body);
      case 'POST set-password': return await setPassword(env, req, body);
      case 'POST login': return await login(env, req, body);
      // A page left open from before passwords: its emailed code no longer signs in by itself.
      case 'POST verify': return fail(410, 'outdated', 'Sign-in has changed. Reload this page to choose a password.');
    }

    const principal = await authenticate(env, req);
    if (!principal) return fail(401, 'signed_out', 'Please sign in.');
    switch (route) {
      case 'GET me': {
        const user = (await getUserByEmail(env, principal.email)) as UserRow;
        await ensureStartingRoles(env, user);
        return json({ ok: true, user, memberships: await membershipsOf(env, user.id), hasPassword: !!(await getCredential(env, user.id)).passwordHash });
      }
      case 'POST profile': {
        const name = cleanName(body.displayName);
        if (!name) return fail(400, 'missing', 'Enter your name.');
        await setUserField(env, principal.userId, 'displayName', name);
        return json({ ok: true, user: await getUserByEmail(env, principal.email) });
      }
      case 'POST change-password': return await changePassword(env, req, principal, body);
      case 'POST sign-out-everywhere': await endSessions(env, principal.userId); return json({ ok: true });
      case 'POST request-judge': return await requestJudge(env, principal, body);
      case 'GET staff': return await staffList(env, principal, url.searchParams.get('event') ?? DEFAULT_EVENT_ID);
      case 'POST staff-invite': return await staffInvite(env, url, principal, body);
      case 'POST accept-invite': return await acceptInvite(env, principal, body);
      case 'POST join-team': return await joinTeam(env, principal, body);
    }
    return fail(404, 'unknown', 'Unknown request.');
  } catch (err) {
    console.error('[auth]', route, String((err as Error)?.message ?? err));
    return fail(500, 'server_error', 'Something went wrong on our side. Please try again in a moment.');
  }
}
