import type { Env } from './types';
import type { Membership } from '../src/eventData/types';
import { can, ROLE_CAPS } from '../src/eventData/roles';
import { authenticate } from './auth';
import { getEntity, getUserByEmail, listMembershipsForUser, handleDbHttp } from './db';

const accounts = new Set(['users', 'memberships', 'invites']);
function member(row: Record<string, unknown>): Membership {
  if (typeof row.id !== 'string' || typeof row.userId !== 'string' || typeof row.role !== 'string' || !(row.role in ROLE_CAPS)) throw new Error('Invalid membership');
  return { id: row.id, userId: row.userId, role: row.role as Membership['role'], eventId: typeof row.eventId === 'string' ? row.eventId : null,
    teamId: typeof row.teamId === 'string' ? row.teamId : undefined, status: row.status === 'pending' ? 'pending' : 'active', createdAt: String(row.createdAt ?? '') };
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Account rows are global storage, but event administrators are not global administrators. */
export async function handleAccounts(req: Request, env: Env, url: URL): Promise<Response | null> {
  const [entity, id] = url.pathname.slice('/api/db/'.length).split('/');
  if (!accounts.has(entity)) return null;
  const principal = await authenticate(env, req);
  if (!principal) return json({ error: 'Sign in required' }, 401);
  const memberships = (await listMembershipsForUser(env, principal.userId)).map(member);
  const globalAdmin = memberships.some((m) => m.role === 'superAdmin' && m.eventId == null && (!m.status || m.status === 'active'));
  const eventId = url.searchParams.get('event') ?? 'irec-2026';
  const admin = can(memberships, eventId, 'user.manage');
  const captain = (row: Record<string, unknown>) => typeof row.teamId === 'string' && typeof row.eventId === 'string' && can(memberships, row.eventId, 'team.editOwn', { teamId: row.teamId });
  const scoped = (row: Record<string, unknown>) => row.eventId === eventId && admin;
  const allMems = (await env.DB.prepare('SELECT doc FROM memberships').all<{ doc: string }>()).results.map((r) => JSON.parse(r.doc) as Membership);
  const visibleMember = (m: Membership) => globalAdmin || m.userId === principal.userId || (admin && (m.eventId === eventId || (m.eventId == null && m.role === 'superAdmin'))) || memberships.some((own) => own.teamId && own.teamId === m.teamId && own.eventId === m.eventId && own.status !== 'pending');
  const visibleUserIds = new Set(allMems.filter(visibleMember).map((m) => m.userId));
  visibleUserIds.add(principal.userId);
  if (req.method === 'GET') {
    const rows = id ? [await getEntity(env, entity, id)].filter((r): r is Record<string, unknown> => !!r)
      : (await env.DB.prepare(`SELECT doc FROM ${entity}`).all<{ doc: string }>()).results.map((r) => JSON.parse(r.doc) as Record<string, unknown>);
    const visible = rows.filter((r) => globalAdmin || (entity === 'users' ? visibleUserIds.has(String(r.id)) : entity === 'memberships' ? visibleMember(member(r)) : scoped(r) || captain(r) || r.email === principal.email));
    return id ? json(visible[0] ?? { error: 'Not found' }, visible.length ? 200 : 404) : json(visible);
  }
  let input: Record<string, unknown> = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    try { input = await req.clone().json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  }
  const targetId = id ?? (typeof input.id === 'string' ? input.id : undefined);
  const existing = targetId ? await getEntity(env, entity, targetId) : null;
  const next = { ...existing, ...input };
  if (entity === 'users') {
    if (!globalAdmin && !(admin && req.method === 'POST' && !existing)) return json({ error: 'Only a platform administrator can change an existing account' }, 403);
    if (req.method === 'POST') {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Valid email required' }, 400);
      const known = await getUserByEmail(env, email);
      if (known) return json({ ok: true, row: known }); // preserve identity and existing memberships
      input.email = email;
      input.id = `usr-${crypto.randomUUID()}`;
    }
    if (targetId === principal.userId && (req.method === 'DELETE' || input.active === false)) return json({ error: 'You cannot disable your own administrator account' }, 409);
  } else {
    const mayChange = (r: Record<string, unknown>) => globalAdmin || (scoped(r) && r.role !== 'superAdmin') || (captain(r) && ['teamMember', 'teamCaptain'].includes(String(r.role)));
    if (!mayChange(next) || (existing && !mayChange(existing))) return json({ error: 'Role grant is outside your event or team scope' }, 403);
    if (req.method !== 'DELETE' && !(String(next.role) in ROLE_CAPS)) return json({ error: 'Unknown role' }, 400);
    if (entity === 'memberships' && next.status !== undefined && !['active', 'pending'].includes(String(next.status))) return json({ error: 'Membership status must be active or pending' }, 400);
    if (entity === 'memberships' && req.method !== 'DELETE' && (typeof next.userId !== 'string' || !await getEntity(env, 'users', next.userId))) return json({ error: 'Existing user required' }, 400);
    if (entity === 'invites' && req.method !== 'DELETE' && !['teamMember', 'teamCaptain'].includes(String(next.role))) return json({ error: 'Invitations are for team membership only' }, 400);
    if (next.role === 'superAdmin' && next.eventId != null) return json({ error: 'Super Admin is a platform role' }, 400);
    if (existing?.userId === principal.userId && ['superAdmin', 'eventAdmin'].includes(String(existing.role))) return json({ error: 'Another administrator must change your administrator membership' }, 409);
    if (entity === 'memberships' && req.method === 'POST') {
      const duplicate = allMems.find((m) => m.userId === input.userId && m.role === input.role && (m.eventId ?? null) === (input.eventId ?? null) && (m.teamId ?? null) === (input.teamId ?? null));
      if (duplicate) return json({ ok: true, row: duplicate });
    }
    if (entity === 'invites' && req.method === 'POST') {
      input.token = crypto.randomUUID().replaceAll('-', '');
      input.expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    }
  }
  const forwarded = ['POST', 'PATCH'].includes(req.method) ? new Request(req, { body: JSON.stringify(input) }) : req;
  return handleDbHttp(forwarded, env, url);
}
