/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { hasPublicRows, rowsToLoad, scopeFor, scopeKey, viewEvent, viewOps, viewRow, viewState, type LoggedOp, type Writer } from '../src/eventData/sync/access';
import { COLLECTIONS as SCOPED, canonicalOrder, type Op, type Row } from '../src/eventData/sync/ops';
import {
  KEEP_BATCH_DAYS, KEEP_VERSIONS, MAX_LOG_VERSIONS, PRUNE_EVERY, REDACTED_ERROR,
  applyBatches, eventView, fillTeams, isRedacted, packLog, planSnapshot, readBatches, readLog, rowKey, snapshotLog, teamTokens, touchedRows,
  type BatchResult, type LogRow,
} from '../src/eventData/sync/server';

/**
 * D1 implementation of the event database — the Cloudflare counterpart of
 * server/db.mjs. Same per-entity tables (id + promoted columns + JSON `doc`),
 * the same MULTI-EVENT model (every scoped row carries an eventId; the `events`
 * registry row holds that event's meta/range/lowerThirds/version), and the same
 * /api/db/* REST contract, so the client is unchanged. Async (D1).
 *
 * Every write to an event goes through commitChange, which bumps the event
 * version and logs what changed, so a polling client can never miss one. The
 * rules themselves live in src/eventData/sync, shared with server/db.mjs.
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
  const scoped = SCOPED.includes(name);
  // Updating in place keeps a row's position in its list; the WHERE stops one event taking another's row.
  const sql = scoped || name === 'events'
    ? `INSERT INTO ${name} (${allCols.join(', ')}) VALUES (${allCols.map(() => '?').join(', ')}) ON CONFLICT(id) DO UPDATE SET ${allCols.slice(1).map((c) => `${c}=excluded.${c}`).join(', ')}${scoped ? ` WHERE ${name}.eventId IS excluded.eventId` : ''}`
    : `INSERT OR REPLACE INTO ${name} (${allCols.join(', ')}) VALUES (${allCols.map(() => '?').join(', ')})`;
  return env.DB.prepare(sql).bind(...values);
}

async function docs(env: Env, name: string, eventId?: string): Promise<Row[]> {
  const scoped = eventId != null && SCOPED.includes(name);
  const stmt = scoped
    ? env.DB.prepare(`SELECT doc FROM ${name} WHERE eventId=?`).bind(eventId)
    : env.DB.prepare(`SELECT doc FROM ${name}`);
  const r = await stmt.all<{ doc: string }>();
  return canonicalOrder(name, (r.results ?? []).map((x) => JSON.parse(x.doc) as Row));
}

/** Rows by id, whichever event they belong to. D1 allows 100 bound values per query. */
async function rowsById(env: Env, name: string, ids: string[]): Promise<Row[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 90) chunks.push(ids.slice(i, i + 90));
  const found = await Promise.all(chunks.map((chunk) =>
    env.DB.prepare(`SELECT doc FROM ${name} WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ doc: string }>()));
  return found.flatMap((r) => (r.results ?? []).map((x) => JSON.parse(x.doc) as Row));
}

async function eventRow(env: Env, id: string): Promise<Row | null> {
  const r = await env.DB.prepare('SELECT doc FROM events WHERE id=?').bind(id).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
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

interface EventWrite {
  /** The event row, when the change touches it. */
  event?: Row;
  statements: D1PreparedStatement[];
  /** What to tell polling clients; null sends them back to the full state. */
  log: LoggedOp[] | null;
  /** Defaults to the next version. */
  version?: number;
  batchIds?: string[];
}

const MAX_ATTEMPTS = 12;
const isRace = (error: unknown) => /event_revision_match|CHECK constraint|event_batches\.id/i.test(String((error as Error)?.message ?? error));

/**
 * The one way to change an event. `plan` reads what it needs and says what to
 * write; the write commits only if the event is still at the version the plan
 * saw, and otherwise the plan runs again against the newer state.
 */
async function commitChange<T>(env: Env, eventId: string, plan: (event: Row, version: number) => Promise<{ value: T; write?: EventWrite }>): Promise<{ value: T; version: number; prev?: number }> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const at = new Date().toISOString();
    const event: Row = (await eventRow(env, eventId)) ?? { id: eventId, slug: eventId, status: 'live', name: 'Untitled Event', createdAt: at };
    event.range ??= defaultRange();
    event.lowerThirds ??= defaultLowerThirds();
    const version = Number(event.version ?? 1);
    const { value, write } = await plan(event, version);
    if (!write) return { value, version };
    const next = write.version ?? version + 1;
    const remember = (write.batchIds ?? []).map((id) => env.DB.prepare('INSERT INTO event_batches(id,eventId,version,at) VALUES(?,?,?,?)').bind(id, eventId, next, at));
    const statements = [
      env.DB.prepare("INSERT INTO event_write_guards(eventId,expectedVersion,actualVersion) VALUES(?,?,COALESCE((SELECT json_extract(doc,'$.version') FROM events WHERE id=?),1))").bind(eventId, version, eventId),
      insertStmt(env, 'events', { ...(write.event ?? event), id: eventId, version: next, updatedAt: at }),
      ...write.statements,
      env.DB.prepare('DELETE FROM event_changes WHERE eventId=? AND version>=?').bind(eventId, next),
      ...packLog(next, version, write.log).map((row) =>
        env.DB.prepare('INSERT INTO event_changes(eventId,version,part,parts,prev,ops,at) VALUES(?,?,?,?,?,?,?)').bind(eventId, row.version, row.part, row.parts, row.prev, row.ops, at)),
      ...remember,
      env.DB.prepare('DELETE FROM event_write_guards WHERE eventId=?').bind(eventId),
    ];
    if (Math.floor(next / PRUNE_EVERY) !== Math.floor(version / PRUNE_EVERY)) {
      statements.push(
        env.DB.prepare('DELETE FROM event_changes WHERE eventId=? AND version<?').bind(eventId, next - KEEP_VERSIONS),
        env.DB.prepare('DELETE FROM event_batches WHERE at<?').bind(new Date(Date.now() - KEEP_BATCH_DAYS * 86_400_000).toISOString()),
      );
    }
    try {
      await env.DB.batch(statements);
      return { value, version: next, prev: version };
    } catch (error) {
      if (!isRace(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * (attempt + 1)));
    }
  }
  throw new Error('The event is too busy to save right now');
}

/** Apply field-level changes (PATCH /api/db/state). Each batch is accepted or refused on its own. */
export async function patchState(env: Env, eventId: string, body: unknown, writer: Writer | null): Promise<{ status: number; body: Row }> {
  const read = readBatches(body);
  if (typeof read === 'string') return { status: 422, body: { ok: false, error: read } };
  const { batches, single } = read;
  const { value: results, version, prev } = await commitChange<BatchResult[]>(env, eventId, async (event) => {
    const rows = new Map<string, Row>();
    await Promise.all([...touchedRows(batches)].map(async ([e, ids]) => {
      for (const row of await rowsById(env, e, [...ids])) rows.set(rowKey(e, String(row.id)), row);
    }));
    const ids = batches.flatMap((b) => b.id ?? []);
    const seen = new Set<string>();
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const known = await env.DB.prepare(`SELECT id FROM event_batches WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ id: string }>();
      for (const { id } of known.results ?? []) seen.add(id);
    }
    const out = applyBatches({ eventId, event, rows, batches, seen, writer });
    if (out.log.length === 0) {
      // Nothing to write, but a repeat must still be recognised once somebody changes these values.
      const at = new Date().toISOString();
      if (out.accepted.length > 0) await env.DB.batch(out.accepted.map((id) => env.DB.prepare('INSERT OR IGNORE INTO event_batches(id,eventId,version,at) VALUES(?,?,?,?)').bind(id, eventId, Number(event.version ?? 1), at)));
      return { value: out.results };
    }
    return {
      value: out.results,
      write: {
        event: out.event,
        statements: out.changed.map(({ e, id, row }) => (row ? insertStmt(env, e, row) : env.DB.prepare(`DELETE FROM ${e} WHERE id=? AND eventId=?`).bind(id, eventId))),
        log: out.log,
        batchIds: out.accepted,
      },
    };
  });
  const tokens = [...new Set(results.flatMap((r) => (r.error ? teamTokens(r.error) : [])))];
  if (tokens.length > 0) {
    const teams = new Map((await rowsById(env, 'teams', tokens)).map((t) => [String(t.id), t]));
    for (const r of results) if (r.error) r.error = fillTeams(r.error, (id) => teams.get(id));
  }
  if (single && !results[0].ok) return { status: results[0].status ?? 422, body: { ok: false, error: results[0].error, version } };
  return { status: 200, body: { ok: results.every((r) => r.ok), version, prev, ...(single ? {} : { results }) } };
}

/** Changes since a version (GET /api/db/changes). Costs one row read when nothing has happened. */
async function changesSince(env: Env, eventId: string, since: number, access: () => Promise<DbAccess>): Promise<Row> {
  const row = await env.DB.prepare("SELECT json_extract(doc,'$.version') AS version FROM events WHERE id=?").bind(eventId).first<{ version: number | null }>();
  const version = row?.version ?? 1;
  if (since === version) return { version, ops: [] };
  if (!Number.isSafeInteger(since) || since > version) return { version, reset: true };
  const logged = await env.DB.prepare('SELECT version,prev,part,parts,ops FROM event_changes WHERE eventId=? AND version>? AND version<=? ORDER BY version,part LIMIT ?')
    .bind(eventId, since, version, MAX_LOG_VERSIONS + 1).all<LogRow>();
  const rows = logged.results ?? [];
  const ops = rows.length > MAX_LOG_VERSIONS ? null : readLog(rows, since, version);
  if (!ops) return { version, reset: true };
  const scope = scopeFor((await access()).memberships, eventId);
  const load = rowsToLoad(ops, scope);
  if (!load) return { version, reset: true };
  const current = new Map<string, Row>();
  await Promise.all([...load].map(async ([e, ids]) => {
    for (const row of await rowsById(env, e, [...ids])) if (row.eventId === eventId) current.set(rowKey(e, String(row.id)), row);
  }));
  const event = await eventRow(env, eventId);
  if (event) current.set(rowKey('event', eventId), eventView(event));
  const visible: Op[] = await viewOps(ops, scope, (e, id) => current.get(rowKey(e, id)));
  return { version, scope: scopeKey(scope), ops: visible };
}

/** Replace an event with a whole snapshot (PUT, for scripts and older clients). Writes only the rows that differ. */
export async function persistState(env: Env, eventId: string | undefined, state: Record<string, unknown>, allowWipe = false, expectedVersion?: number): Promise<number> {
  const id = await resolveEventId(env, eventId ?? (state.eventId as string | undefined));
  const wanted = Number(state.version);
  if (expectedVersion !== undefined && (!Number.isSafeInteger(wanted) || wanted <= expectedVersion)) throw new Error('New revision must exceed base revision');
  const { version } = await commitChange(env, id, async (event, current) => {
    if (expectedVersion !== undefined && current !== expectedVersion) throw new Error(`event_revision_match: the event is at version ${current}, not ${expectedVersion}`);
    const stored: Record<string, Row[]> = {};
    await Promise.all(SCOPED.map(async (name) => { stored[name] = await docs(env, name, id); }));
    // Refuse to replace a populated event with an empty snapshot: this once wiped irec-2026. Deliberate clears pass ?wipe=1.
    if (!allowWipe && stored.teams.length > 0 && !(Array.isArray(state.teams) && state.teams.length > 0)) {
      throw new Error(`refusing to overwrite populated event "${id}" (${stored.teams.length} teams) with an empty state — pass ?wipe=1 to force`);
    }
    const plan = planSnapshot(id, event, stored, state);
    for (const e of new Set(plan.upserts.filter((u) => u.isNew).map((u) => u.e))) {
      const taken = await rowsById(env, e, plan.upserts.filter((u) => u.isNew && u.e === e).map((u) => String(u.row.id)));
      if (taken.length > 0) throw new Error(`Cross-event or invalid ${e} row`);
    }
    return {
      value: undefined,
      write: {
        event: plan.event,
        version: Number.isSafeInteger(wanted) && (wanted > current || event.version === undefined) ? wanted : current + 1,
        statements: [
          ...plan.deletes.map((d) => env.DB.prepare(`DELETE FROM ${d.e} WHERE id=? AND eventId=?`).bind(d.id, id)),
          ...plan.upserts.map((u) => insertStmt(env, u.e, u.row)),
        ],
        log: snapshotLog(id, plan),
      },
    };
  });
  return version;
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
  await commitChange(env, args.eventId, async () => {
    const existing = await env.DB.prepare('SELECT doc FROM payments WHERE eventId=? AND teamId=? AND feeKey=?')
      .bind(args.eventId, args.teamId, args.feeKey)
      .first<{ doc: string }>();
    const now = new Date().toISOString();
    const row: Row = existing
      ? { ...(JSON.parse(existing.doc) as Row), status: 'paid', paidAt: now, provider: 'stripe', providerRef: args.providerRef, updatedAt: now }
      : { id: `pay-${Date.now().toString(36)}`, eventId: args.eventId, teamId: args.teamId, feeKey: args.feeKey, amount: args.amount, status: 'paid', paidAt: now, provider: 'stripe', providerRef: args.providerRef, createdAt: now, updatedAt: now };
    return { value: undefined, write: { statements: [insertStmt(env, 'payments', row)], log: [{ e: 'payments', id: String(row.id), ref: 1 }] } };
  });
}

// ---- generic per-entity REST -----------------------------------------------

export async function getEntity(env: Env, name: string, id: string): Promise<Row | null> {
  const r = await env.DB.prepare(`SELECT doc FROM ${name} WHERE id=?`).bind(id).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
  });
}

/** Who is asking. Resolved only when an answer depends on it. */
export interface DbAccess { enforce: boolean; memberships: Writer['memberships']; userId?: string }
const anonymous = async (): Promise<DbAccess> => ({ enforce: true, memberships: [] });

export async function handleDbHttp(req: Request, env: Env, url: URL, access: () => Promise<DbAccess> = anonymous): Promise<Response> {
  const rest = url.pathname.slice('/api/db/'.length);
  const [entity, id] = rest.split('/');
  const eventId = await resolveEventId(env, url.searchParams.get('event'));
  const scope = async () => scopeFor((await access()).memberships, eventId);

  if (entity === 'changes') {
    if (req.method !== 'GET') return json({ ok: false, error: 'method' }, 405);
    return json(await changesSince(env, eventId, Number(url.searchParams.get('since') ?? NaN), access));
  }

  if (entity === 'state') {
    if (req.method === 'GET') {
      const state = await loadState(env, eventId);
      return json(state ? viewState(state, await scope()) : { empty: true });
    }
    if (req.method === 'PATCH') {
      let body: unknown;
      try { body = await req.json(); } catch { return json({ ok: false, error: 'Invalid JSON' }, 400); }
      const { enforce, memberships, userId } = await access();
      const result = await patchState(env, eventId, body, enforce ? { memberships, userId } : null);
      return json(result.body, result.status);
    }
    if (req.method === 'PUT') {
      const base = req.headers.get('If-Match');
      if (base === null || !/^\d+$/.test(base)) return json({ error: 'Refresh this page: a base event revision is required' }, 428);
      try {
        const body = (await req.json()) as Row;
        if (isRedacted(body)) return json({ ok: false, error: REDACTED_ERROR }, 428);
        return json({ ok: true, version: await persistState(env, eventId, body, url.searchParams.get('wipe') === '1', Number(base)) });
      } catch (e) {
        return json({ ok: false, error: String((e as Error)?.message ?? e) }, 409);
      }
    }
    return json({ ok: false, error: 'method' }, 405);
  }

  if (!Object.keys(TABLES).includes(entity)) return json({ ok: false, error: 'unknown entity' }, 404);
  const scoped = SCOPED.includes(entity);

  if (req.method === 'GET') {
    const reader = scoped || entity === 'events' ? await scope() : null;
    const view = (row: Row) => (scoped ? viewRow(entity, row, reader!) : entity === 'events' ? viewEvent(row, reader!) : row);
    if (scoped && reader!.kind === 'public' && !hasPublicRows(entity)) return json({ error: 'Sign in required' }, 401);
    if (id) {
      const row = await getEntity(env, entity, id);
      const visible = row && (!scoped || row.eventId === eventId) ? view(row) : null;
      return json(visible ?? { error: 'not found' }, visible ? 200 : 404);
    }
    return json((await docs(env, entity, scoped ? eventId : undefined)).map(view).filter((row) => row !== null));
  }

  if (entity === 'events' && id && (req.method === 'PATCH' || req.method === 'DELETE')) {
    const current = await eventRow(env, id);
    if (!current) return json({ ok: false, error: 'not found' }, 404);
    if (req.method === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM events WHERE id=?').bind(id), env.DB.prepare('DELETE FROM event_changes WHERE eventId=?').bind(id)]);
      return json({ ok: true });
    }
    const patch = (await req.json()) as Row;
    const { value, version } = await commitChange(env, id, async (event) => {
      const next: Row = { ...event, ...patch, id };
      return { value: next, write: { event: next, statements: [], log: [{ e: 'event', id, ref: 1 }] } };
    });
    return json({ ok: true, row: { ...value, version } });
  }

  if (!scoped) {
    if (req.method === 'POST') {
      const obj = (await req.json()) as Row;
      if (!obj.id) obj.id = newRowId(entity);
      await insertStmt(env, entity, obj).run();
      return json({ ok: true, row: obj });
    }
    if (req.method === 'PATCH' && id) {
      const cur = await getEntity(env, entity, id);
      if (!cur) return json({ ok: false, error: 'not found' }, 404);
      const next: Row = { ...cur, ...((await req.json()) as Row), id };
      await insertStmt(env, entity, next).run();
      return json({ ok: true, row: next });
    }
    if (req.method === 'DELETE' && id) {
      const r = await env.DB.prepare(`DELETE FROM ${entity} WHERE id=?`).bind(id).run();
      return json({ ok: (r.meta.changes ?? 0) > 0 });
    }
    return json({ ok: false, error: 'method' }, 405);
  }

  // Event rows: read, merge and log inside commitChange, so a concurrent edit to the same row is not lost.
  const refused = (status: number, error: string) => ({ value: json({ ok: false, error }, status) });
  if ((req.method === 'POST' && !id) || (req.method === 'PATCH' && id)) {
    const input = (await req.json()) as Row;
    if (input.redacted) return json({ ok: false, error: REDACTED_ERROR }, 422);
    if (input.eventId != null && input.eventId !== eventId) return json({ error: 'Event mismatch' }, 403);
    const rowId = id ?? (input.id ? String(input.id) : newRowId(entity));
    const { value } = await commitChange<Response>(env, eventId, async () => {
      const current = await getEntity(env, entity, rowId);
      if (current && current.eventId !== eventId) return id ? refused(404, 'Not found in this event') : refused(403, 'Event mismatch');
      if (id && !current) return refused(404, 'not found');
      const row: Row = { ...(id ? current : {}), ...input, id: rowId, eventId };
      return { value: json({ ok: true, row }), write: { statements: [insertStmt(env, entity, row)], log: [{ e: entity, id: rowId, ref: 1 }] } };
    });
    return value;
  }
  if (req.method === 'DELETE' && id) {
    const { value } = await commitChange<Response>(env, eventId, async () => {
      const current = await getEntity(env, entity, id);
      if (current && current.eventId !== eventId) return refused(404, 'Not found in this event');
      if (!current) return { value: json({ ok: false }) };
      return { value: json({ ok: true }), write: { statements: [env.DB.prepare(`DELETE FROM ${entity} WHERE id=? AND eventId=?`).bind(id, eventId)], log: [{ e: entity, id, p: [] }] } };
    });
    return value;
  }
  return json({ ok: false, error: 'method' }, 405);
}

const newRowId = (entity: string) => `${entity.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
