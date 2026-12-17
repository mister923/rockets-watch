/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import type { Membership } from '../src/eventData/types';
import { can } from '../src/eventData/roles';
import { authenticate } from './auth';
import { DEFAULT_EVENT_ID, getEntity, listMembershipsForUser } from './db';

/**
 * Who may send graphics cues: an account holding graphics.control (Livestream,
 * or an administrator). People present their sign-in token. A Stream Deck or
 * Companion cannot sign in, so it presents a button key, which stands for the
 * account that made it and is worth nothing once that account loses the role.
 */

const KEY = /^rwk_[A-Za-z0-9_-]{43}$/;
const MAX_KEYS = 20;

export type CueAccess = 'ok' | 'signed_out' | 'forbidden';

async function digest(key: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The relay is shared by every event, so the role may be held for any of them. */
async function mayControl(env: Env, userId: string): Promise<boolean> {
  const memberships = (await listMembershipsForUser(env, userId)) as unknown as Membership[];
  return memberships.some((m) => can([m], m.eventId ?? DEFAULT_EVENT_ID, 'graphics.control'));
}

/** `credential` is a sign-in token or a button key. */
export async function cueAccess(env: Env, credential: string | null | undefined): Promise<CueAccess> {
  if (!credential) return 'signed_out';
  let userId: string | undefined;
  if (KEY.test(credential)) {
    const row = await env.DB.prepare('SELECT id, userId, lastUsedAt FROM device_keys WHERE digest=? AND revokedAt IS NULL').bind(await digest(credential)).first<{ id: string; userId: string; lastUsedAt: string | null }>();
    const user = row ? await getEntity(env, 'users', row.userId) : null;
    if (!row || !user || user.active === false) return 'signed_out';
    userId = row.userId;
    if (!row.lastUsedAt || Date.now() - Date.parse(row.lastUsedAt) > 60_000) {
      await env.DB.prepare('UPDATE device_keys SET lastUsedAt=? WHERE id=?').bind(new Date().toISOString(), row.id).run();
    }
  } else {
    userId = (await authenticate(env, new Request('https://relay/', { headers: { Authorization: `Bearer ${credential}` } })))?.userId;
    if (!userId) return 'signed_out';
  }
  return (await mayControl(env, userId)) ? 'ok' : 'forbidden';
}

/** From a header where the device can set one, otherwise ?key= in the address. */
export function cueCredential(req: Request, url: URL): string | null {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  // A browser cannot set headers on a WebSocket; it offers its token as a second protocol name.
  const offered = req.headers.get('sec-websocket-protocol')?.split(',').map((p) => p.trim());
  return bearer ?? (offered?.[0] === 'rw-cues' ? offered[1] : undefined) ?? url.searchParams.get('key');
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** /api/device-keys: each person makes, sees and turns off their own keys. Only a signed-in person, never a key, may. */
export async function handleDeviceKeys(req: Request, env: Env, url: URL): Promise<Response> {
  const principal = await authenticate(env, req);
  if (!principal) return json({ ok: false, error: 'Please sign in.' }, 401);
  const id = url.pathname.split('/')[3];
  if (req.method === 'GET') {
    const rows = await env.DB.prepare('SELECT id, label, createdAt, lastUsedAt FROM device_keys WHERE userId=? AND revokedAt IS NULL ORDER BY createdAt DESC').bind(principal.userId).all();
    return json({ ok: true, keys: rows.results });
  }
  if (req.method === 'DELETE' && id) {
    const done = await env.DB.prepare('UPDATE device_keys SET revokedAt=? WHERE id=? AND userId=? AND revokedAt IS NULL RETURNING id').bind(new Date().toISOString(), id, principal.userId).first();
    return done ? json({ ok: true }) : json({ ok: false, error: 'That key is already turned off.' }, 404);
  }
  if (req.method !== 'POST' || id) return json({ ok: false, error: 'Unknown request.' }, 405);
  if (!(await mayControl(env, principal.userId))) return json({ ok: false, error: 'You need the Livestream role to make a button key.' }, 403);
  const body = (await req.json().catch(() => null)) as { label?: unknown } | null;
  const label = typeof body?.label === 'string' ? body.label.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (!label) return json({ ok: false, error: 'Give the key a name, such as the desk it is for.' }, 400);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM device_keys WHERE userId=? AND revokedAt IS NULL').bind(principal.userId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_KEYS) return json({ ok: false, error: 'You have too many keys. Turn off one you no longer use.' }, 409);
  const key = `rwk_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  const row = { id: crypto.randomUUID(), label, createdAt: new Date().toISOString(), lastUsedAt: null };
  await env.DB.prepare('INSERT INTO device_keys(id,userId,label,digest,createdAt) VALUES(?,?,?,?,?)').bind(row.id, principal.userId, label, await digest(key), row.createdAt).run();
  return json({ ok: true, key, row });
}
