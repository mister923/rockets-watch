/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';

/**
 * D1 implementation of the event database — the Cloudflare counterpart of
 * server/db.mjs. Same per-entity tables (id + promoted columns + JSON `doc`)
 * and the same /api/db/* REST contract, so the client is unchanged. Async (D1).
 */

const TABLES: Record<string, { cols: string[]; bools: string[] }> = {
  teams: { cols: ['teamNumber', 'teamName', 'universityName', 'division', 'country'], bools: ['approvedForBroadcast', 'active'] },
  rockets: { cols: ['teamId', 'rocketName', 'expectedAltitudeFt'], bools: ['approvedForBroadcast'] },
  pads: { cols: ['label', 'status', 'currentTeamId'], bools: [] },
  assignments: { cols: ['teamId', 'padId', 'status', 'queuePosition'], bools: [] },
  flights: { cols: ['teamId', 'status', 'officialAltitudeFt', 'actualAltitudeFt'], bools: [] },
  media: { cols: ['ownerType', 'ownerId', 'type'], bools: ['approvedForBroadcast'] },
  submissions: { cols: ['status', 'targetTeamId'], bools: [] },
  audit: { cols: ['at', 'actor', 'action'], bools: [] },
};
const ENTITY_NAMES = Object.keys(TABLES);
type Row = Record<string, unknown>;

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

async function docs(env: Env, name: string): Promise<Row[]> {
  const r = await env.DB.prepare(`SELECT doc FROM ${name}`).all<{ doc: string }>();
  return (r.results ?? []).map((x) => JSON.parse(x.doc) as Row);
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

export async function loadState(env: Env): Promise<Record<string, unknown> | null> {
  const teamCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM teams').first<{ n: number }>();
  const hasMeta = await env.DB.prepare('SELECT 1 FROM kv WHERE key=?').bind('meta').first();
  if ((teamCount?.n ?? 0) === 0 && !hasMeta) return null;
  const [teams, rockets, pads, assignments, flights, media, submissions, audit] = await Promise.all(
    ENTITY_NAMES.map((n) => docs(env, n)),
  );
  return {
    version: await kvGet(env, 'version', 1),
    meta: await kvGet(env, 'meta', {}),
    range: await kvGet(env, 'range', { status: 'range_open', updatedAt: new Date().toISOString() }),
    lowerThirds: await kvGet(env, 'lowerThirds', { people: [], onAir: false, updatedAt: new Date().toISOString() }),
    teams,
    rockets,
    pads,
    assignments,
    flights,
    media,
    submissions,
    audit,
  };
}

export async function persistState(env: Env, state: Record<string, unknown>): Promise<void> {
  const preserved: Record<string, Row[]> = {
    submissions: await docs(env, 'submissions'),
    audit: await docs(env, 'audit'),
  };
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').bind('version', JSON.stringify(state.version ?? 1)),
    env.DB.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').bind('meta', JSON.stringify(state.meta ?? {})),
    env.DB.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').bind('range', JSON.stringify(state.range ?? {})),
    env.DB.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').bind('lowerThirds', JSON.stringify(state.lowerThirds ?? { people: [], onAir: false })),
  ];
  for (const name of ENTITY_NAMES) {
    stmts.push(env.DB.prepare(`DELETE FROM ${name}`));
    const items =
      name === 'submissions' || name === 'audit'
        ? mergeRowsById((state[name] as Row[]) ?? [], preserved[name] ?? [])
        : ((state[name] as Row[]) ?? []);
    for (const item of items) stmts.push(insertStmt(env, name, item));
  }
  await env.DB.batch(stmts);
}

// ---- generic per-entity REST -----------------------------------------------

async function getEntity(env: Env, name: string, id: string): Promise<Row | null> {
  const r = await env.DB.prepare(`SELECT doc FROM ${name} WHERE id=?`).bind(id).first<{ doc: string }>();
  return r ? (JSON.parse(r.doc) as Row) : null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}

export async function handleDbHttp(req: Request, env: Env, url: URL): Promise<Response> {
  const rest = url.pathname.slice('/api/db/'.length);
  const [entity, id] = rest.split('/');

  if (entity === 'state') {
    if (req.method === 'GET') return json((await loadState(env)) ?? { empty: true });
    if (req.method === 'PUT') {
      await persistState(env, await req.json());
      return json({ ok: true });
    }
    return json({ ok: false, error: 'method' }, 405);
  }

  if (!ENTITY_NAMES.includes(entity)) return json({ ok: false, error: 'unknown entity' }, 404);

  if (req.method === 'GET') {
    if (id) {
      const row = await getEntity(env, entity, id);
      return json(row ?? { error: 'not found' }, row ? 200 : 404);
    }
    return json(await docs(env, entity));
  }
  if (req.method === 'POST') {
    const obj = (await req.json()) as Row;
    if (!obj.id) obj.id = `${entity.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    await insertStmt(env, entity, obj).run();
    return json({ ok: true, row: obj });
  }
  if (req.method === 'PATCH' && id) {
    const cur = await getEntity(env, entity, id);
    if (!cur) return json({ ok: false, error: 'not found' }, 404);
    const next = { ...cur, ...((await req.json()) as Row), id };
    await insertStmt(env, entity, next).run();
    return json({ ok: true, row: next });
  }
  if (req.method === 'DELETE' && id) {
    const r = await env.DB.prepare(`DELETE FROM ${entity} WHERE id=?`).bind(id).run();
    return json({ ok: (r.meta.changes ?? 0) > 0 });
  }
  return json({ ok: false, error: 'method' }, 405);
}
