/**
 * The server half of sync: deciding what a set of changes does to the stored
 * rows, and keeping the change log. No I/O, so the Worker (D1) and the Node dev
 * server (SQLite) run the same rules. Erasable TypeScript only.
 */
import { authorizeOps, isRef, type LoggedOp, type Writer } from './access.ts';
import {
  COLLECTIONS, EVENT_KEYS, META_KEYS, PRESERVE, applyToRow, deepEqual, invalidOp, isClaim, isObject, targetExists, type Op, type Row,
} from './ops.ts';

/** One user action. It is accepted or refused as a whole. `id` makes a repeated send harmless. */
export interface Batch { id?: string; ops: Op[] }
export interface BatchResult { id?: string; ok: boolean; duplicate?: boolean; status?: number; error?: string }

const MAX_BATCHES = 500;
const MAX_OPS = 20_000;
/** D1 refuses a row over 2,000,000 bytes. */
const MAX_ROW_BYTES = 1_950_000;
const byteLength = (text: string) => (text.length * 3 < MAX_ROW_BYTES ? text.length : new TextEncoder().encode(text).length);

export const rowKey = (e: string, id: string): string => `${e}/${id}`;

/** The part of an event registry row that ops address, shaped like the client state. */
export function eventView(event: Row): Row {
  const meta: Row = {};
  for (const key of META_KEYS) if (event[key] !== undefined) meta[key] = event[key];
  return { id: event.id, meta, range: event.range, lowerThirds: event.lowerThirds, salvoPlan: event.salvoPlan };
}

function withEventView(event: Row, view: Row): Row {
  const next: Row = { ...event };
  for (const key of META_KEYS) next[key] = (view.meta as Row | undefined)?.[key];
  for (const key of EVENT_KEYS) if (key !== 'meta') next[key] = view[key];
  return next;
}

/** Body of PATCH /api/db/state: { ops, id? } for one action, or { batches: [{ id, ops }] }. */
export function readBatches(body: unknown): { batches: Batch[]; single: boolean } | string {
  if (!isObject(body)) return 'Expected { ops } or { batches }';
  const single = !Array.isArray(body.batches);
  const batches = (single ? [{ id: body.id, ops: body.ops }] : body.batches) as Batch[];
  if (batches.length === 0 || batches.length > MAX_BATCHES) return `Send between 1 and ${MAX_BATCHES} batches`;
  let count = 0;
  const ids = new Set<string>();
  for (const batch of batches) {
    if (!isObject(batch) || !Array.isArray(batch.ops)) return 'Each batch needs an ops list';
    if (batch.id !== undefined) {
      if (typeof batch.id !== 'string' || !batch.id || batch.id.length > 80 || ids.has(batch.id)) return 'Invalid batch id';
      ids.add(batch.id);
    }
    count += batch.ops.length;
  }
  return count > MAX_OPS ? `Too many changes at once (limit ${MAX_OPS})` : { batches, single };
}

/** The rows the batches touch: what the caller must load before calling applyBatches. */
export function touchedRows(batches: Batch[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const { ops } of batches) {
    for (const op of ops) {
      if (!isObject(op) || typeof op.id !== 'string' || !COLLECTIONS.includes(String(op.e))) continue;
      const ids = out.get(op.e) ?? new Set<string>();
      ids.add(op.id);
      out.set(op.e, ids);
      // Whose rocket a new photo shows decides who may add it.
      const owner = op.e === 'media' && isObject(op.v) && op.v.ownerType === 'rocket' ? op.v.ownerId : undefined;
      if (typeof owner === 'string') out.set('rockets', (out.get('rockets') ?? new Set<string>()).add(owner));
    }
  }
  return out;
}

const NOUN: Record<string, string> = { teams: 'team', rockets: 'rocket', pads: 'pad', assignments: 'queue entry', flights: 'flight', media: 'image' };

/** Messages name a team as {team:<id>}; the caller, which can look teams up, fills that in. */
const teamToken = (id: unknown) => `{team:${String(id)}}`;
export const teamTokens = (text: string): string[] => [...text.matchAll(/\{team:([^}]*)\}/g)].map((m) => m[1]);
export function fillTeams(text: string, team: (id: string) => Row | undefined): string {
  return text.replace(/\{team:([^}]*)\}/g, (_, id: string) => {
    const row = team(id);
    return row ? `team ${row.teamNumber || row.teamName}` : 'another team';
  });
}

function nameOf(e: string, row: Row | undefined): string {
  if (!row) return '';
  if (e === 'pads') return `Pad ${row.label}`;
  if (e === 'teams') return teamToken(row.id);
  return row.teamId ? teamToken(row.teamId) : '';
}

function refusedClaim(op: Op, pad: Row | undefined): string | null {
  if (!isClaim(op) || !pad) return null;
  const now = pad.currentTeamId ?? null;
  if (now === (op.v ?? null) || now === (op.was ?? null)) return null;
  return now === null ? `Pad ${pad.label} was just cleared by someone else` : `Pad ${pad.label} was just taken by ${teamToken(now)}`;
}

interface ApplyInput {
  eventId: string;
  event: Row;
  /** Current rows by rowKey(). Rows of other events must be present too, so they can be refused. */
  rows: Map<string, Row>;
  batches: Batch[];
  /** Batch ids already applied. */
  seen: Set<string>;
  /** Null when authorization is not enforced (local development). */
  writer: Writer | null;
}

interface ApplyOutput {
  results: BatchResult[];
  event: Row;
  /** New row contents, or null for a deleted row. */
  changed: { e: string; id: string; row: Row | null }[];
  log: Op[];
  /** Ids to remember: every batch accepted now. */
  accepted: string[];
}

export function applyBatches({ eventId, event, rows, batches, seen, writer }: ApplyInput): ApplyOutput {
  let current = rows;
  let view = eventView(event);
  const log: Op[] = [];
  const accepted: string[] = [];
  const touched = new Map<string, { e: string; id: string }>();

  const tryBatch = ({ id, ops }: Batch): BatchResult => {
    if (id && seen.has(id)) return { id, ok: true, duplicate: true };
    const refuse = (status: number, error: string): BatchResult => ({ id, ok: false, status, error });
    const rowOf = (e: string, row: string) => current.get(rowKey(e, row));
    for (const op of ops) {
      const problem = invalidOp(op, eventId);
      if (problem) return refuse(422, problem);
      const stored = rowOf(op.e, op.id);
      if (stored && stored.eventId != null && stored.eventId !== eventId) return refuse(422, 'That row belongs to another event');
      if (op.p.length > 0) continue;
      if (op.v === undefined && PRESERVE.includes(op.e)) return refuse(422, `A ${op.e} row cannot be deleted this way`);
      if (isObject(op.v) && op.v.redacted) return refuse(422, 'This copy was read without signing in, so saving it would erase private details');
    }
    if (writer) {
      const denied = authorizeOps(writer, eventId, ops, rowOf);
      if (denied) {
        const culprit = ops.find((op) => rowOf(op.e, op.id) && authorizeOps(writer, eventId, [op], rowOf));
        const name = culprit ? nameOf(culprit.e, rowOf(culprit.e, culprit.id)) : '';
        return refuse(403, name ? `${denied} (${name})` : denied);
      }
    }
    const next = new Map(current);
    let nextView = view;
    const changes: Op[] = [];
    for (const op of ops) {
      if (op.e === 'event') {
        const after = applyToRow(nextView, op) as Row;
        if (after !== nextView) changes.push(op);
        nextView = after;
        continue;
      }
      const key = rowKey(op.e, op.id);
      const row = next.get(key);
      const noun = NOUN[op.e] ?? 'item';
      if (!row && op.p.length > 0) return refuse(422, `That ${noun} was deleted by someone else`);
      const claim = refusedClaim(op, row);
      if (claim) return refuse(409, claim);
      if (!targetExists(row, op)) return refuse(422, `Part of ${nameOf(op.e, row) || `that ${noun}`} was deleted by someone else`);
      const stamped = op.p.length === 0 && isObject(op.v) ? { ...op, v: { ...op.v, eventId } } : op;
      const after = applyToRow(row, stamped);
      if (after === row) continue;
      if (after) next.set(key, after);
      else next.delete(key);
      changes.push(stamped);
    }
    for (const key of new Set(changes.map((op) => rowKey(op.e, op.id)))) {
      const row = next.get(key);
      if (row && byteLength(JSON.stringify(row)) > MAX_ROW_BYTES) return refuse(422, 'That is too large to save (the limit is about 2 MB for one item). Use a smaller file');
    }
    current = next;
    view = nextView;
    for (const { was: _was, ...op } of changes) {
      log.push(op);
      if (op.e !== 'event') touched.set(rowKey(op.e, op.id), { e: op.e, id: op.id });
    }
    if (id) accepted.push(id);
    return { id, ok: true };
  };

  const results = batches.map(tryBatch);
  const changed = [...touched]
    .map(([key, where]) => ({ ...where, row: current.get(key) ?? null }))
    .filter(({ e, id, row }) => row || rows.has(rowKey(e, id)));
  return { results, event: log.some((op) => op.e === 'event') ? withEventView(event, view) : event, changed, log, accepted };
}

// ---- whole snapshots (PUT) -------------------------------------------------

export interface SnapshotPlan { event: Row; upserts: { e: string; row: Row; isNew: boolean }[]; deletes: { e: string; id: string }[] }

/** True for a state that was read without full access, or that holds any such row. */
export function isRedacted(state: Row): boolean {
  return !!state.redacted || COLLECTIONS.some((e) => Array.isArray(state[e]) && (state[e] as Row[]).some((row) => isObject(row) && row.redacted));
}
export const REDACTED_ERROR = 'This copy was read without signing in, so saving it would erase private details. Refresh the page and sign in';

/** What changes when `incoming` replaces the stored event. Only rows that differ are written. */
export function planSnapshot(eventId: string, event: Row, stored: Record<string, Row[]>, incoming: Row): SnapshotPlan {
  if (incoming.eventId && incoming.eventId !== eventId) throw new Error('Snapshot event does not match requested event');
  const upserts: SnapshotPlan['upserts'] = [];
  const deletes: SnapshotPlan['deletes'] = [];
  for (const e of COLLECTIONS) {
    const items = incoming[e];
    if (items === undefined) continue;
    if (!Array.isArray(items)) throw new Error(`Invalid ${e} collection`);
    const before = new Map((stored[e] ?? []).map((row) => [String(row.id), row]));
    const kept = new Set<string>();
    for (const item of items as Row[]) {
      if (!item?.id || (item.eventId != null && item.eventId !== eventId)) throw new Error(`Cross-event or invalid ${e} row`);
      const id = String(item.id);
      const row = { ...item, eventId };
      const old = before.get(id);
      kept.add(id);
      if (!old || !deepEqual(old, row)) upserts.push({ e, row, isNew: !old });
    }
    if (!PRESERVE.includes(e)) for (const id of before.keys()) if (!kept.has(id)) deletes.push({ e, id });
  }
  const meta = (incoming.meta ?? {}) as Row;
  const next: Row = { ...event };
  for (const key of META_KEYS) next[key] = meta[key] ?? event[key];
  next.name ??= 'Untitled Event';
  for (const key of EVENT_KEYS) if (key !== 'meta') next[key] = incoming[key] ?? event[key];
  return { event: next, upserts, deletes };
}

/** How a snapshot appears in the log: by reference, or null (start over) when most of the event changed. */
export function snapshotLog(eventId: string, plan: SnapshotPlan): LoggedOp[] | null {
  if (plan.upserts.length + plan.deletes.length > 300) return null;
  return [
    ...plan.upserts.map(({ e, row }) => ({ e, id: String(row.id), ref: 1 as const })),
    ...plan.deletes.map(({ e, id }) => ({ e, id, p: [] })),
    { e: 'event', id: eventId, ref: 1 as const },
  ];
}

// ---- change log ------------------------------------------------------------

/** Rows above this size are logged by reference and read when a client asks. */
const INLINE_CHARS = 8_000;
const PART_CHARS = 500_000;
const MAX_LOG_CHARS = 4_000_000;
/** Further behind than this, a client is better off downloading the state again. */
export const MAX_LOG_VERSIONS = 1000;
/** Versions kept per event, and how often to prune. */
export const KEEP_VERSIONS = 2000;
export const PRUNE_EVERY = 100;
/** How long a batch id is remembered: a device may stay shut this long and still not repeat an edit. */
export const KEEP_BATCH_DAYS = 60;

export interface LogRow { version: number; prev: number; part: number; parts: number; ops: string }

/** Log rows for one version. `null` records a change too wide to list, which sends every client back to the full state. */
export function packLog(version: number, prev: number, ops: LoggedOp[] | null): LogRow[] {
  if (!ops) return [{ version, prev, part: 0, parts: 1, ops: 'null' }];
  const chunks: string[][] = [[]];
  let size = 0;
  for (const op of ops) {
    let text = JSON.stringify(op);
    if (!isRef(op) && op.e !== 'event' && text.length > INLINE_CHARS) text = JSON.stringify({ e: op.e, id: op.id, ref: 1 });
    if (size > 0 && size + text.length > PART_CHARS) { chunks.push([]); size = 0; }
    chunks[chunks.length - 1].push(text);
    size += text.length;
  }
  return chunks.map((chunk, part) => ({ version, prev, part, parts: chunks.length, ops: `[${chunk.join(',')}]` }));
}

/**
 * The changes that lead from `since` to `current`, or null when the log cannot
 * prove it holds them all. Each version names the one it replaced, so anything
 * that wrote to the event without logging shows up as a broken chain.
 */
export function readLog(rows: LogRow[], since: number, current: number): LoggedOp[] | null {
  let at = since;
  let size = 0;
  const out: LoggedOp[] = [];
  for (let i = 0; i < rows.length;) {
    const { version, prev, parts } = rows[i];
    if (prev !== at) return null;
    for (let part = 0; part < parts; part++, i++) {
      const row = rows[i];
      if (!row || row.version !== version || row.part !== part || row.parts !== parts) return null;
      size += row.ops.length;
      const ops = size > MAX_LOG_CHARS ? null : (JSON.parse(row.ops) as LoggedOp[] | null);
      if (!ops) return null;
      for (const op of ops) out.push(op);
    }
    at = version;
  }
  return at === current ? out : null;
}
