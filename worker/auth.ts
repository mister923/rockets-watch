/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import {
  getUserByEmail,
  upsertUser,
  listMembershipsForUser,
  getInviteByToken,
  getTeamByJoinCode,
  upsertInvite,
  upsertMembership,
} from './db';

/**
 * Auth seam (prod / Workers) — the ONE place identity is verified. Mirror of
 * server/auth.mjs shares the token format; production codes are single-use D1 challenges.
 *
 * "Clerk later" is a swap of `verifyToken` + the request-code/verify endpoints
 * for Clerk JWKS verification — no call site changes.
 */

const TOKEN_TTL_SEC = 30 * 24 * 60 * 60;
const CODE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Emails that get platform roles auto-granted (global, eventId:null) on sign-in,
 * so they can never be locked out (even with AUTHZ_ENFORCE on) and need no seed
 * step. Only the repository owner's existing bootstrap accounts belong here.
 */
const BOOTSTRAP_ADMINS: Record<string, string[]> = {
  'matt@advancedpropulsion.org': ['superAdmin'],
  'matthewryan923@gmail.com': ['superAdmin'],
};

/** Ensure the listed global roles exist for a bootstrap owner on sign-in. */
async function ensureBootstrapAdmin(env: Env, user: { id: string; email: string }): Promise<void> {
  const roles = BOOTSTRAP_ADMINS[user.email.toLowerCase()];
  if (!roles) {
    const existing = await listMembershipsForUser(env, user.id);
    if (!existing.some((m) => m.role === 'viewer' && m.eventId === 'irec-2026')) {
      await upsertMembership(env, { id: `viewer-${user.id}-irec-2026`, userId: user.id, role: 'viewer', eventId: 'irec-2026', status: 'active', createdAt: new Date().toISOString() });
    }
    return;
  }
  const mems = await listMembershipsForUser(env, user.id);
  for (const role of roles) {
    if (mems.some((m) => (m as { role?: string }).role === role && (m as { eventId?: unknown }).eventId == null)) continue;
    await upsertMembership(env, {
      id: newRowId('mem'), userId: user.id, role, eventId: null, status: 'active', createdAt: new Date().toISOString(),
    });
  }
}

export interface Principal {
  userId: string;
  email: string;
}

const enc = new TextEncoder();

function newRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlToString(s: string): string {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
}

function secret(env: Env): string {
  if (!env.AUTH_SECRET) throw new Error('Authentication is not configured');
  return env.AUTH_SECRET;
}

async function hmac(env: Env, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return new Uint8Array(sig);
}

// ---- tokens ---------------------------------------------------------------

export async function signToken(env: Env, user: { id: string; email: string }): Promise<string> {
  const payload = { sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = b64url(await hmac(env, body));
  return `${body}.${sig}`;
}

export async function verifyToken(env: Env, token: string | null): Promise<Principal | null> {
  // CLERK SWAP POINT (Phase 11 go-live): when CLERK_JWKS_URL is set, verify the
  // token against Clerk's JWKS and map claims → Principal here. This is the ONLY
  // function that changes to adopt Clerk; every caller is unaffected.
  // if (env.CLERK_JWKS_URL) return verifyClerkJwt(env, token);
  if (!token || token.split('.').length !== 2) return null;
  const [body, sig] = token.split('.');
  try {
    const expected = b64url(await hmac(env, body));
    if (sig.length !== expected.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff !== 0) return null;
    const payload = JSON.parse(b64urlToString(body)) as { sub: string; email: string; exp: number };
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return { userId: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

// ---- single-use, expiring login challenges --------------------------------

async function verifyCode(env: Env, email: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const digest = b64url(await hmac(env, `otp:${email}:${code}`));
  const attempt = await env.DB.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE email=? AND consumed=0 AND expiresAt>? AND attempts<5 RETURNING digest')
    .bind(email, Date.now()).first<{ digest: string }>();
  if (!attempt || attempt.digest !== digest) return false;
  const consumed = await env.DB.prepare('UPDATE auth_challenges SET consumed=1 WHERE email=? AND digest=? AND consumed=0 AND expiresAt>? RETURNING email')
    .bind(email, digest, Date.now()).first();
  return !!consumed;
}

export async function authenticate(env: Env, req: Request): Promise<Principal | null> {
  const header = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  const principal = m ? await verifyToken(env, m[1]) : null;
  if (!principal) return null;
  const user = await getUserByEmail(env, principal.email);
  return user && user.id === principal.userId && user.active !== false ? principal : null;
}

// ---- HTTP -----------------------------------------------------------------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

/** Branded one-time-code email body (shared shape with server/auth.mjs). */
function otpEmailHtml(code: string): string {
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#1a1a1a">
  <p style="font-size:12px;letter-spacing:2px;color:#8a6d1a;font-weight:700;margin:0 0 4px">ROCKETS.WATCH</p>
  <h1 style="font-size:20px;margin:0 0 12px">Your sign-in code</h1>
  <p style="margin:0 0 16px;color:#444">Enter this code to sign in. It expires in 10 minutes.</p>
  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:8px;background:#f4f2ec;border:1px solid #e2ddcf;border-radius:8px;padding:16px;text-align:center">${code}</div>
  <p style="margin:16px 0 0;color:#888;font-size:12px">If you didn't request this, you can safely ignore this email.</p>
</div>`;
}

async function sendCodeEmail(env: Env, email: string, code: string): Promise<void> {
  if (!env.RESEND_API_KEY) throw new Error('Email delivery is not configured');
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM || 'ROCKETS.watch <onboarding@resend.dev>',
        to: email,
        subject: `Your ROCKETS.watch sign-in code: ${code}`,
        text: `Your ROCKETS.watch sign-in code is ${code}. It expires in 10 minutes. If you didn't request this, ignore this email.`,
        html: otpEmailHtml(code),
      }),
    });
    if (!response.ok) throw new Error('Unable to send sign-in email');
  } catch {
    throw new Error('Unable to send sign-in email. Please try again later.');
  }
}

export async function handleAuth(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return json({ ok: true });
  const route = url.pathname.slice('/api/auth/'.length);
  try {
    if (route === 'request-code' && req.method === 'POST') {
      const body = await req.json<{ email?: string }>();
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: 'valid email required' }, 400);
      const bytes = crypto.getRandomValues(new Uint32Array(1));
      const code = String(bytes[0] % 1000000).padStart(6, '0');
      const digest = b64url(await hmac(env, `otp:${email}:${code}`));
      const now = Date.now();
      const challenge = await env.DB.prepare(`INSERT INTO auth_challenges(email,digest,expiresAt,requestedAt) VALUES(?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET digest=excluded.digest, expiresAt=excluded.expiresAt, requestedAt=excluded.requestedAt, attempts=0, consumed=0
        WHERE auth_challenges.requestedAt < ? RETURNING email`).bind(email, digest, now + CODE_WINDOW_MS, now, now - 60000).first();
      if (!challenge) return json({ ok: false, error: 'Please wait a minute before requesting another code' }, 429);
      await sendCodeEmail(env, email, code);
      return json({ ok: true });
    }
    if (route === 'verify' && req.method === 'POST') {
      const { email: rawEmail, code, displayName } = (await req.json()) as { email?: string; code?: string; displayName?: string };
      const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
      if (!email || !code) return json({ ok: false, error: 'email and code required' }, 400);
      if (!(await verifyCode(env, email, String(code)))) return json({ ok: false, error: 'invalid code' }, 401);
      let user = await getUserByEmail(env, email);
      if (user?.active === false) return json({ ok: false, error: 'account disabled' }, 403);
      if (!user) {
        user = await upsertUser(env, { email, displayName, kind: 'org', authProvider: 'local', active: true, createdAt: new Date().toISOString() });
      } else {
        user.lastLoginAt = new Date().toISOString();
        await upsertUser(env, user);
      }
      await ensureBootstrapAdmin(env, user as { id: string; email: string });
      return json({ ok: true, token: await signToken(env, user as { id: string; email: string }), user });
    }
    if (route === 'me' && req.method === 'GET') {
      const principal = await authenticate(env, req);
      if (!principal) return json({ ok: false, error: 'unauthenticated' }, 401);
      const user = await getUserByEmail(env, principal.email);
      if (!user) return json({ ok: false, error: 'unknown user' }, 401);
      await ensureBootstrapAdmin(env, user as { id: string; email: string });
      return json({ ok: true, user, memberships: await listMembershipsForUser(env, user.id as string) });
    }
    // Accept a team invite — the token↔email binding is the security property.
    if (route === 'accept-invite' && req.method === 'POST') {
      const principal = await authenticate(env, req);
      if (!principal) return json({ ok: false, error: 'unauthenticated' }, 401);
      const { token } = (await req.json()) as { token?: string };
      if (!token) return json({ ok: false, error: 'token required' }, 400);
      const invite = await getInviteByToken(env, token);
      if (!invite || invite.status !== 'pending') return json({ ok: false, error: 'invalid or used invite' }, 404);
      if (!['teamMember', 'teamCaptain'].includes(String(invite.role)) || (invite.expiresAt && Date.parse(String(invite.expiresAt)) <= Date.now())) return json({ ok: false, error: 'invalid or expired invite' }, 410);
      if (String(invite.email).toLowerCase() !== principal.email.toLowerCase()) {
        return json({ ok: false, error: 'invite is for a different email' }, 403);
      }
      const user = await getUserByEmail(env, principal.email);
      if (!user) return json({ ok: false, error: 'unknown user' }, 401);
      const userId = user.id as string;
      const now = new Date().toISOString();
      const existing = (await listMembershipsForUser(env, userId)).find(
        (m) => String(m.teamId) === String(invite.teamId) && String(m.eventId) === String(invite.eventId) && String(m.role) === String(invite.role),
      );
      const membership = existing
        ? { ...existing, status: 'active' }
        : { id: newRowId('mem'), userId, role: invite.role, eventId: invite.eventId, teamId: invite.teamId, status: 'active', createdAt: now };
      await upsertMembership(env, membership);
      user.kind = 'team';
      await upsertUser(env, user);
      invite.status = 'accepted';
      invite.acceptedAt = now;
      invite.acceptedUserId = userId;
      await upsertInvite(env, invite);
      return json({ ok: true, memberships: await listMembershipsForUser(env, userId) });
    }
    // Join a team by its captain-shared join code — creates a PENDING membership.
    if (route === 'join-team' && req.method === 'POST') {
      const principal = await authenticate(env, req);
      if (!principal) return json({ ok: false, error: 'unauthenticated' }, 401);
      const { eventId, joinCode } = (await req.json()) as { eventId?: string; joinCode?: string };
      if (!eventId || !joinCode) return json({ ok: false, error: 'eventId and joinCode required' }, 400);
      const team = await getTeamByJoinCode(env, eventId, joinCode);
      if (!team) return json({ ok: false, error: 'no team matches that join code' }, 404);
      const user = await getUserByEmail(env, principal.email);
      if (!user) return json({ ok: false, error: 'unknown user' }, 401);
      const userId = user.id as string;
      const existing = (await listMembershipsForUser(env, userId)).find((m) => String(m.teamId) === String(team.id));
      if (existing) {
        return json({ ok: true, status: existing.status ?? 'active', teamId: team.id, teamName: team.teamName });
      }
      const now = new Date().toISOString();
      await upsertMembership(env, { id: newRowId('mem'), userId, role: 'teamMember', eventId, teamId: team.id, status: 'pending', createdAt: now });
      return json({ ok: true, status: 'pending', teamId: team.id, teamName: team.teamName });
    }
    return json({ ok: false, error: 'unknown auth route' }, 404);
  } catch (err) {
    return json({ ok: false, error: String((err as Error)?.message ?? err) }, 500);
  }
}
