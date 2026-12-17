/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';

/**
 * D1 implementation of the event database — the Cloudflare counterpart of
 * server/db.mjs. Same per-entity tables (id + promoted columns + JSON `doc`),
 * the same MULTI-EVENT model (every scoped row carries an eventId; the `events`
 * registry row holds that event's meta/range/lowerThirds/version), and the same
 * /api/db/* REST contract, so the client is unchanged. Async (D1).
 *
 * Keep this in lockstep with server/db.mjs — any drift is a dev/prod divergence
 * on the most destructive path (the event-scoped replace-all in persistState).
 */

export const DEFAULT_EVENT_ID = 'irec-2026';

const TABLES: Record<string, { cols: string[]; bools: string[] }> = {
  events: { cols: ['slug', 'status'], bools: [] },
  teams: { cols: ['eventId', 'teamNumber', 'teamName', 'universityName', 'division', 'country'], bools: ['approvedForBroadcast', 'active'] },
  rockets: { cols: ['eventId', 'teamId', 'rocketName', 'expectedAltitudeFt'], bools: ['approvedForBroadcast'] },
  pads: { cols: ['eventId', 'label', 'status', 'currentTeamId'], bools: [] },
  assignments: { cols: ['eventId', 'teamId', 'padId', 'status', 'queuePosition'], bools: [] },
  flights: { cols: ['eventId', 'teamId', 'status', 'officialAltitudeFt', 'actualAltitudeFt'], bools: [] },
  media: { cols: ['eventId', 'ownerType', 'ownerId', 'type'], bools: ['approvedForBroadcast'] },
  submissions: { cols: ['eventId', 'status', 'targetTeamId'], bools: [] },
  audit: { cols: ['eventId', 'at', 'actor', 'action'], bools: [] },
  fees: { cols: ['eventId', 'key'], bools: [] },
  payments: { cols: ['eventId', 'teamId', 'feeKey', 'status'], bools: [] },
  checkpoints: { cols: ['eventId', 'key'], bools: [] },
  checkpointSubmissions: { cols: ['eventId', 'checkpointId', 'teamId', 'status'], bools: [] },
  rubrics: { cols: ['eventId', 'schemeId', 'component'], bools: [] },
  scoreSheets: { cols: ['eventId', 'teamId', 'judgeId', 'component', 'status'], bools: [] },
  judgeAssignments: { cols: ['eventId', 'judgeId', 'teamId', 'component', 'status'], bools: [] },
  ledgerEntries: { cols: ['eventId', 'teamId', 'kind'], bools: [] },
  teamScores: { cols: ['eventId', 'teamId', 'category'], bools: [] },
  sessions: { cols: ['eventId', 'kind'], bools: [] },
  sessionSlots: { cols: ['eventId', 'sessionId', 'teamId'], bools: [] },
  awards: { cols: ['eventId', 'kind', 'categoryId'], bools: [] },
  opsPipelines: { cols: ['eventId'], bools: [] },
  users: { cols: ['email', 'kind'], bools: ['active'] },
  memberships: { cols: ['userId', 'eventId', 'teamId', 'role'], bools: [] },
  // Global (NOT event-scoped, NOT preserved) — team invitations. Kept off the
  // SCOPED list so the destructive state PUT never touches it; client filters by teamId.
  invites: { cols: ['eventId', 'teamId', 'email', 'role', 'status', 'token'], bools: [] },
};
const SCOPED = [
  'teams', 'rockets', 'pads', 'assignments', 'flights', 'media', 'submissions', 'audit',
  'fees', 'payments', 'checkpoints', 'checkpointSubmissions',
  'rubrics', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'teamScores',
  'sessions', 'sessionSlots', 'awards', 'opsPipelines',
];
const PRESERVE = ['submissions', 'audit', 'checkpointSubmissions', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'payments'];
type Row = Record<string, unknown>;

const defaultRange = () => ({ status: 'range_open', updatedAt: new Date().toISOString() });
const defaultLowerThirds = () => ({ people: [], onAir: false, updatedAt: new Date().toISOString() });

function insertStmt(env: Env, name: string, obj: Row) {
  const { cols, bools } = TABLES[name];
  const allCols = ['id', ...cols, ...bools, 'doc'];
  const values: unknown[] = [
    String(obj.id),
    ...cols.map((c) => (obj[c] ?? null) as unknown),
    ...bools.map((b) => (obj[b] ? 1 : 0)),
    JSON.stringify(obj),
  ];
  const sql = `INSERT OR REPLACE INTO ${name} (${allCols.join(', ')}) VALUES (${allCols.map(() => '?').join(', ')})`;
  return env.DB.prepare(sql).bind(...values);
}

async function docs(env: Env, name: string, eventId?: string): Promise<Row[]> {
  const scoped = eventId != null && SCOPED.includes(name);
  const stmt = scoped
    ? env.DB.prepare(`SELECT doc FROM ${name} WHERE eventId=?`).bind(eventId)
    : env.DB.prepare(`SELECT doc FROM ${name}`);
  const r = await stmt.all<{ doc: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.doc) as Row);
}

async function eventRow(env: Env, id: string): Promise<Row | null> {
  const r = await env.DB.prepare('SELECT doc FROM events WHERE id=?').bind(id).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}

function mergeRowsById(incoming: Row[] = [], existing: Row[] = []): Row[] {
  const rows = new Map<string, Row>();
  for (const item of existing) if (item?.id) rows.set(String(item.id), item);
  for (const item of incoming) if (item?.id) rows.set(String(item.id), item);
  return Array.from(rows.values());
}
async function kvGet<T>(env: Env, key: string, fallback: T): Promise<T> {
  const r = await env.DB.prepare('SELECT value FROM kv WHERE key=?').bind(key).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as T) : fallback;
}

async function resolveEventId(env: Env, explicit?: string | null): Promise<string> {
  if (explicit) return explicit;
  return kvGet(env, 'activeEventId', DEFAULT_EVENT_ID);
}

export async function loadState(env: Env, eventId?: string): Promise<Record<string, unknown> | null> {
  const id = await resolveEventId(env, eventId);
  const evt = await eventRow(env, id);
  const teamCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM teams WHERE eventId=?').bind(id).first<{ n: number }>();
  if (!evt && (teamCount?.n ?? 0) === 0) return null;
  const arrays = await Promise.all(SCOPED.map((n) => docs(env, n, id)));
  const state: Record<string, unknown> = {
    eventId: id,
    version: (evt?.version as number) ?? 1,
    meta: evt
      ? { name: evt.name, edition: evt.edition, location: evt.location, eventRecordFt: evt.eventRecordFt, eventRecordHolder: evt.eventRecordHolder }
      : {},
    range: evt?.range ?? defaultRange(),
    lowerThirds: evt?.lowerThirds ?? defaultLowerThirds(),
    salvoPlan: evt?.salvoPlan,
  };
  SCOPED.forEach((n, i) => {
    state[n] = arrays[i];
  });
  return state;
}

export async function persistState(env: Env, eventId: string | undefined, state: Record<string, unknown>, allowWipe = false, expectedVersion?: number): Promise<void> {
  const id = await resolveEventId(env, eventId ?? (state.eventId as string | undefined));

  // Guard: refuse to replace a POPULATED event's scoped data with an empty
  // snapshot (an empty/garbage PUT would otherwise DELETE every team/pad/flight).
  // Legitimate clears pass ?wipe=1. This is the safety net for the class of
  // accident that once wiped irec-2026.
  const incomingTeams = Array.isArray(state.teams) ? (state.teams as unknown[]).length : 0;
  if (incomingTeams === 0 && !allowWipe) {
    const existing = await docs(env, 'teams', id);
    if (existing.length > 0) {
      throw new Error(`refusing to overwrite populated event "${id}" (${existing.length} teams) with an empty state — pass ?wipe=1 to force`);
    }
  }
  const cur = (await eventRow(env, id)) ?? { id, slug: id, status: 'live', createdAt: new Date().toISOString() };
  if (state.eventId && state.eventId !== id) throw new Error('Snapshot event does not match requested event');
  for (const name of SCOPED) {
    const items = state[name];
    if (items !== undefined && !Array.isArray(items)) throw new Error(`Invalid ${name} collection`);
    const foreign = await env.DB.prepare(`SELECT id FROM ${name} WHERE eventId<>?`).bind(id).all<{ id: string }>();
    const foreignIds = new Set(foreign.results.map((r) => r.id));
    if ((items as Row[] | undefined)?.some((r) => !r?.id || foreignIds.has(String(r.id)) || (r.eventId != null && r.eventId !== id))) throw new Error(`Cross-event or invalid ${name} row`);
  }
  const m = (state.meta ?? {}) as Row;
  const nextEvent: Row = {
    ...cur,
    id,
    name: m.name ?? cur.name ?? 'Untitled Event',
    edition: m.edition ?? cur.edition,
    location: m.location ?? cur.location,
    eventRecordFt: m.eventRecordFt ?? cur.eventRecordFt,
    eventRecordHolder: m.eventRecordHolder ?? cur.eventRecordHolder,
    range: state.range ?? cur.range ?? defaultRange(),
    lowerThirds: state.lowerThirds ?? cur.lowerThirds ?? defaultLowerThirds(),
    salvoPlan: state.salvoPlan ?? cur.salvoPlan,
    version: state.version ?? cur.version ?? 1,
    updatedAt: new Date().toISOString(),
  };

  const preserved: Record<string, Row[]> = {};
  for (const n of PRESERVE) preserved[n] = await docs(env, n, id);

  const stmts: D1PreparedStatement[] = [];
  if (expectedVersion !== undefined) {
    if (!Number.isSafeInteger(state.version) || Number(state.version) <= expectedVersion) throw new Error('New revision must exceed base revision');
    stmts.push(env.DB.prepare("INSERT INTO event_write_guards(eventId,expectedVersion,actualVersion) VALUES(?,?,COALESCE((SELECT json_extract(doc,'$.version') FROM events WHERE id=?),1))").bind(id, expectedVersion, id));
  }
  stmts.push(insertStmt(env, 'events', nextEvent));
  for (const name of SCOPED) {
    stmts.push(env.DB.prepare(`DELETE FROM ${name} WHERE eventId=?`).bind(id));
    const items = PRESERVE.includes(name)
      ? mergeRowsById((state[name] as Row[]) ?? [], preserved[name] ?? [])
      : ((state[name] as Row[]) ?? []);
    for (const item of items) stmts.push(insertStmt(env, name, { ...item, eventId: id }));
  }
  if (expectedVersion !== undefined) stmts.push(env.DB.prepare('DELETE FROM event_write_guards WHERE eventId=?').bind(id));
  await env.DB.batch(stmts);
}

// ---- accounts (used by the auth seam) --------------------------------------

export async function getUserByEmail(env: Env, email: string): Promise<Row | null> {
  const r = await env.DB.prepare('SELECT doc FROM users WHERE email=?').bind(String(email).toLowerCase()).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}
export async function upsertUser(env: Env, user: Row): Promise<Row> {
  if (!user.id) user.id = `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  user.email = String(user.email).toLowerCase();
  await insertStmt(env, 'users', user).run();
  return user;
}
export async function listMembershipsForUser(env: Env, userId: string): Promise<Row[]> {
  const r = await env.DB.prepare('SELECT doc FROM memberships WHERE userId=?').bind(userId).all<{ doc: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.doc) as Row);
}

// ---- team invites & join codes (used by the auth seam) ---------------------

export async function getInviteByToken(env: Env, token: string): Promise<Row | null> {
  const r = await env.DB.prepare('SELECT doc FROM invites WHERE token=?').bind(String(token)).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}
export async function listInvitesForTeam(env: Env, teamId: string): Promise<Row[]> {
  const r = await env.DB.prepare('SELECT doc FROM invites WHERE teamId=?').bind(teamId).all<{ doc: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.doc) as Row);
}
export async function listInvitesForEmail(env: Env, email: string): Promise<Row[]> {
  const r = await env.DB.prepare('SELECT doc FROM invites WHERE email=?').bind(String(email).toLowerCase()).all<{ doc: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.doc) as Row);
}
export async function upsertInvite(env: Env, invite: Row): Promise<Row> {
  await insertStmt(env, 'invites', invite).run();
  return invite;
}
/** Resolve a team by its captain-shared join code (scan; joinCode is not a promoted column). */
export async function getTeamByJoinCode(env: Env, eventId: string, joinCode: string): Promise<Row | null> {
  const code = String(joinCode).trim().toLowerCase();
  if (!code) return null;
  const r = await env.DB.prepare('SELECT doc FROM teams WHERE eventId=?').bind(eventId).all<{ doc: string }>();
  for (const x of r.results ?? []) {
    const t = JSON.parse(x.doc) as Row;
    if (String(t.joinCode ?? '').trim().toLowerCase() === code) return t;
  }
  return null;
}
export async function upsertMembership(env: Env, row: Row): Promise<Row> {
  await insertStmt(env, 'memberships', row).run();
  return row;
}

/** Mark a team's fee payment as paid (called from the Stripe webhook). */
export async function recordPaymentPaid(env: Env, args: { eventId: string; teamId: string; feeKey: string; amount: number; providerRef?: string }): Promise<void> {
  const existing = await env.DB.prepare('SELECT doc FROM payments WHERE eventId=? AND teamId=? AND feeKey=?')
    .bind(args.eventId, args.teamId, args.feeKey)
    .first<{ doc: string }>();
  const now = new Date().toISOString();
  const row: Row = existing
    ? { ...(JSON.parse(existing.doc) as Row), status: 'paid', paidAt: now, provider: 'stripe', providerRef: args.providerRef, updatedAt: now }
    : { id: `pay-${Date.now().toString(36)}`, eventId: args.eventId, teamId: args.teamId, feeKey: args.feeKey, amount: args.amount, status: 'paid', paidAt: now, provider: 'stripe', providerRef: args.providerRef, createdAt: now, updatedAt: now };
  await insertStmt(env, 'payments', row).run();
}

// ---- generic per-entity REST -----------------------------------------------

export async function getEntity(env: Env, name: string, id: string): Promise<Row | null> {
  const r = await env.DB.prepare(`SELECT doc FROM ${name} WHERE id=?`).bind(id).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
  });
}

export async function handleDbHttp(req: Request, env: Env, url: URL): Promise<Response> {
  const rest = url.pathname.slice('/api/db/'.length);
  const [entity, id] = rest.split('/');
  const eventId = await resolveEventId(env, url.searchParams.get('event'));
  const writeRow = async (statement: D1PreparedStatement) => {
    if (!SCOPED.includes(entity)) return statement.run();
    const results = await env.DB.batch([statement, env.DB.prepare("UPDATE events SET doc=json_set(doc,'$.version',COALESCE(json_extract(doc,'$.version'),1)+1) WHERE id=?").bind(eventId)]);
    return results[0];
  };

  if (entity === 'state') {
    if (req.method === 'GET') return json((await loadState(env, eventId)) ?? { empty: true });
    if (req.method === 'PUT') {
      const base = req.headers.get('If-Match');
      if (base === null || !/^\d+$/.test(base)) return json({ error: 'Refresh this page: a base event revision is required' }, 428);
      try {
        await persistState(env, eventId, (await req.json()) as Record<string, unknown>, url.searchParams.get('wipe') === '1', Number(base));
      } catch (e) {
        return json({ ok: false, error: String((e as Error)?.message ?? e) }, 409);
      }
      return json({ ok: true });
    }
    return json({ ok: false, error: 'method' }, 405);
  }

  if (!Object.keys(TABLES).includes(entity)) return json({ ok: false, error: 'unknown entity' }, 404);
  if (id && SCOPED.includes(entity)) {
    const existing = await getEntity(env, entity, id);
    if (existing && existing.eventId !== eventId) return json({ error: 'Not found in this event' }, 404);
  }

  if (req.method === 'GET') {
    if (id) {
      const row = await getEntity(env, entity, id);
      return json(row ?? { error: 'not found' }, row ? 200 : 404);
    }
    return json(await docs(env, entity, entity === 'events' ? undefined : eventId));
  }
  if (req.method === 'POST') {
    const obj = (await req.json()) as Row;
    if (SCOPED.includes(entity)) {
      if (obj.eventId != null && obj.eventId !== eventId) return json({ error: 'Event mismatch' }, 403);
      const existing = obj.id ? await getEntity(env, entity, String(obj.id)) : null;
      if (existing && existing.eventId !== eventId) return json({ error: 'Event mismatch' }, 403);
    }
    if (!obj.id) obj.id = `${entity.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    if (SCOPED.includes(entity) && obj.eventId == null) obj.eventId = eventId;
    await writeRow(insertStmt(env, entity, obj));
    return json({ ok: true, row: obj });
  }
  if (req.method === 'PATCH' && id) {
    const cur = await getEntity(env, entity, id);
    if (!cur) return json({ ok: false, error: 'not found' }, 404);
    const next: Row = { ...cur, ...((await req.json()) as Row), id };
    if (SCOPED.includes(entity) && next.eventId !== eventId) return json({ error: 'Event mismatch' }, 403);
    await writeRow(insertStmt(env, entity, next));
    return json({ ok: true, row: next });
  }
  if (req.method === 'DELETE' && id) {
    const r = await writeRow(env.DB.prepare(`DELETE FROM ${entity} WHERE id=?`).bind(id));
    return json({ ok: (r.meta.changes ?? 0) > 0 });
  }
  return json({ ok: false, error: 'method' }, 405);
}
