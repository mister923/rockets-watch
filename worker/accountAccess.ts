import type { Env } from './types';
import type { Membership } from '../src/eventData/types';
import { can, ROLE_CAPS } from '../src/eventData/roles';
import { authenticate, endSessions } from './auth';
import { getEntity, getUserByEmail, listMembershipsForUser, handleDbHttp } from './db';
import { handleTeamWrite } from './teamAccess';

const accounts = new Set(['users', 'memberships', 'invites']);
const TEAM_ROLES = ['teamMember', 'teamCaptain'];
/** What a platform administrator may change on an account. The email is its identity and stays fixed. */
const EDITABLE_USER_FIELDS = ['displayName', 'active', 'kind'];
type Row = Record<string, unknown>;

function member(row: Row): Membership {
  if (typeof row.id !== 'string' || typeof row.userId !== 'string' || typeof row.role !== 'string' || !(row.role in ROLE_CAPS)) throw new Error('Invalid membership');
  return { id: row.id, userId: row.userId, role: row.role as Membership['role'], eventId: typeof row.eventId === 'string' ? row.eventId : null,
    teamId: typeof row.teamId === 'string' ? row.teamId : undefined, status: row.status === 'pending' ? 'pending' : 'active', createdAt: String(row.createdAt ?? '') };
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

const LAST_ADMIN = 'This is the last platform administrator. Make somebody else a platform administrator first.';
/** True while an active account other than the bound user id is a platform administrator. Evaluated
 *  inside the write itself, so two administrators removing each other cannot both succeed. */
const ANOTHER_ADMIN = `EXISTS (SELECT 1 FROM memberships am JOIN users au ON au.id=am.userId
  WHERE am.role='superAdmin' AND am.eventId IS NULL AND COALESCE(json_extract(am.doc,'$.status'),'active')='active'
    AND COALESCE(json_extract(au.doc,'$.active'),1)<>0 AND au.id<>?)`;

/** Account rows are global storage, but event administrators are not global administrators. */
export async function handleAccounts(req: Request, env: Env, url: URL): Promise<Response | null> {
  const [entity, id] = url.pathname.slice('/api/db/'.length).split('/');
  if (!accounts.has(entity)) return handleTeamWrite(req, env, url, entity);
  const principal = await authenticate(env, req);
  if (!principal) return json({ error: 'Sign in required' }, 401);
  const memberships = (await listMembershipsForUser(env, principal.userId)).map(member);
  const globalAdmin = memberships.some((m) => m.role === 'superAdmin' && m.eventId == null && (!m.status || m.status === 'active'));
  const eventId = url.searchParams.get('event') ?? 'irec-2026';
  const admin = can(memberships, eventId, 'user.manage');
  // Approving a team's registration also sets up its captain, so whoever may approve teams may link team accounts.
  const approver = can(memberships, eventId, 'team.approve');
  const captain = (row: Row) => typeof row.teamId === 'string' && typeof row.eventId === 'string' && can(memberships, row.eventId, 'team.editOwn', { teamId: row.teamId });
  const scoped = (row: Row) => row.eventId === eventId && admin;
  const teamLink = (row: Row) => approver && row.eventId === eventId && typeof row.teamId === 'string' && TEAM_ROLES.includes(String(row.role));
  const allMems = (await env.DB.prepare('SELECT doc FROM memberships').all<{ doc: string }>()).results.map((r) => JSON.parse(r.doc) as Membership);
  const visibleMember = (m: Membership) => globalAdmin || m.userId === principal.userId || (admin && (m.eventId === eventId || (m.eventId == null && m.role === 'superAdmin')))
    || teamLink(m as unknown as Row) || memberships.some((own) => own.teamId && own.teamId === m.teamId && own.eventId === m.eventId && own.status !== 'pending');
  if (req.method === 'GET') {
    const visibleUserIds = new Set(allMems.filter(visibleMember).map((m) => m.userId));
    visibleUserIds.add(principal.userId);
    const rows = id ? [await getEntity(env, entity, id)].filter((r): r is Row => !!r)
      : (await env.DB.prepare(`SELECT doc FROM ${entity}`).all<{ doc: string }>()).results.map((r) => JSON.parse(r.doc) as Row);
    const visible = rows.filter((r) => globalAdmin || (entity === 'users' ? visibleUserIds.has(String(r.id)) : entity === 'memberships' ? visibleMember(member(r)) : scoped(r) || captain(r) || r.email === principal.email));
    return id ? json(visible[0] ?? { error: 'Not found' }, visible.length ? 200 : 404) : json(visible);
  }
  let input: Row = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    try { input = await req.clone().json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'Invalid JSON' }, 400);
  }
  const targetId = id ?? (typeof input.id === 'string' ? input.id : undefined);
  const existing = targetId ? await getEntity(env, entity, targetId) : null;
  if (id && !existing) return json({ error: 'Not found' }, 404);
  const next = { ...existing, ...input };
  if (entity === 'users') {
    if (req.method === 'POST') {
      if (!globalAdmin && !((admin || approver) && !existing)) return json({ error: 'Only an administrator can add accounts' }, 403);
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a full email address, like name@school.edu.' }, 400);
      const known = await getUserByEmail(env, email);
      if (known) return json({ ok: true, row: known }); // preserve identity and existing memberships
      input = { displayName: input.displayName, kind: input.kind === 'team' ? 'team' : 'org', email, id: `usr-${crypto.randomUUID()}`, authProvider: 'local', active: true, createdAt: new Date().toISOString() };
    } else {
      if (!globalAdmin) return json({ error: 'Only a platform administrator can change an existing account' }, 403);
      if (targetId === principal.userId && (req.method === 'DELETE' || input.active === false)) return json({ error: 'You cannot turn off your own account. Ask another platform administrator.' }, 409);
      if (req.method === 'PATCH') {
        input = Object.fromEntries(Object.entries(input).filter(([key]) => EDITABLE_USER_FIELDS.includes(key)));
        if (input.active === false && existing?.active !== false) {
          const isAdmin = allMems.some((m) => m.userId === targetId && m.role === 'superAdmin' && m.eventId == null);
          const done = await env.DB.prepare(`UPDATE users SET active=0, doc=json_set(doc,'$.active',json('false')) WHERE id=?${isAdmin ? ` AND ${ANOTHER_ADMIN}` : ''} RETURNING id`)
            .bind(...(isAdmin ? [targetId, targetId] : [targetId])).first();
          if (!done) return json({ error: LAST_ADMIN }, 409);
          // Turning the account back on later must not bring old sessions back.
          await endSessions(env, String(targetId));
        }
      } else if (req.method === 'DELETE') {
        const isAdmin = allMems.some((m) => m.userId === targetId && m.role === 'superAdmin' && m.eventId == null);
        const done = await env.DB.prepare(`DELETE FROM users WHERE id=?${isAdmin ? ` AND ${ANOTHER_ADMIN}` : ''} RETURNING id`).bind(...(isAdmin ? [targetId, targetId] : [targetId])).first();
        if (!done) return json({ error: LAST_ADMIN }, 409);
        await env.DB.batch([env.DB.prepare('DELETE FROM memberships WHERE userId=?').bind(targetId), env.DB.prepare('DELETE FROM account_credentials WHERE userId=?').bind(targetId)]);
        return json({ ok: true });
      }
    }
  } else {
    // Each person signs their own waiver, and nobody else's.
    const onlyWaiver = req.method === 'PATCH' && Object.keys(input).every((key) => key === 'waiverSignedAt');
    const ownWaiver = entity === 'memberships' && onlyWaiver && existing?.userId === principal.userId;
    if ('waiverSignedAt' in input && !ownWaiver && input.waiverSignedAt !== existing?.waiverSignedAt) return json({ error: 'Each person must sign their own waiver' }, 403);
    const byCaptain = (r: Row) => captain(r) && TEAM_ROLES.includes(String(r.role))
      // A captain confirms, promotes or removes people who asked to join; adding someone takes an invite they accept.
      && (entity === 'invites' || (req.method !== 'POST' && Object.keys(input).every((key) => ['status', 'role'].includes(key))));
    const mayChange = (r: Row) => globalAdmin || (scoped(r) && r.role !== 'superAdmin') || (entity === 'memberships' && teamLink(r)) || byCaptain(r);
    if (!ownWaiver && (!mayChange(next) || (existing && !mayChange(existing)))) return json({ error: 'Role grant is outside your event or team scope' }, 403);
    if (existing && input.userId !== undefined && input.userId !== existing.userId) return json({ error: 'A role cannot be moved to another person' }, 400);
    if (req.method !== 'DELETE' && !(String(next.role) in ROLE_CAPS)) return json({ error: 'Unknown role' }, 400);
    if (entity === 'memberships' && next.status !== undefined && !['active', 'pending'].includes(String(next.status))) return json({ error: 'Membership status must be active or pending' }, 400);
    if (entity === 'memberships' && req.method !== 'DELETE' && (typeof next.userId !== 'string' || !await getEntity(env, 'users', next.userId))) return json({ error: 'Existing user required' }, 400);
    if (entity === 'invites' && req.method !== 'DELETE' && !TEAM_ROLES.includes(String(next.role))) return json({ error: 'Invitations are for team membership only' }, 400);
    if (next.role === 'superAdmin' && next.eventId != null) return json({ error: 'Super Admin is a platform role' }, 400);
    if (!ownWaiver && existing?.userId === principal.userId && ['superAdmin', 'eventAdmin'].includes(String(existing.role))) return json({ error: 'Another administrator must change your administrator membership' }, 409);
    if (entity === 'memberships' && existing?.role === 'superAdmin' && existing.eventId == null) {
      if (req.method === 'DELETE') {
        const done = await env.DB.prepare(`DELETE FROM memberships WHERE id=? AND ${ANOTHER_ADMIN} RETURNING id`).bind(targetId, existing.userId).first();
        return done ? json({ ok: true }) : json({ error: LAST_ADMIN }, 409);
      }
      if (next.role !== 'superAdmin' || next.eventId != null || next.status === 'pending') return json({ error: 'Remove this administrator role, then add the new one' }, 409);
    }
    if (entity === 'memberships' && req.method === 'POST') {
      const duplicate = allMems.find((m) => m.userId === input.userId && m.role === input.role && (m.eventId ?? null) === (input.eventId ?? null) && (m.teamId ?? null) === (input.teamId ?? null));
      if (duplicate) {
        // Granting a role somebody already asked for approves their request.
        if (duplicate.status === 'pending' && input.status !== 'pending') {
          await env.DB.prepare("UPDATE memberships SET doc=json_set(doc,'$.status','active') WHERE id=?").bind(duplicate.id).run();
          duplicate.status = 'active';
        }
        return json({ ok: true, row: duplicate });
      }
    }
    if (entity === 'invites' && req.method === 'POST') {
      input.token = crypto.randomUUID().replaceAll('-', '');
      input.expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    }
  }
  const forwarded = ['POST', 'PATCH'].includes(req.method) ? new Request(req, { body: JSON.stringify(input) }) : req;
  return handleDbHttp(forwarded, env, url);
}
