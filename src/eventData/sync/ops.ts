/**
 * Field-level changes to the event state, shared by the client, the Worker and
 * the Node dev server. Pure and dependency-free. Erasable TypeScript only, so
 * Node can import this file directly.
 *
 * An op is { e: collection | 'event', id, p: path, v? }. A path element is an
 * object key, or { id } for an element of an array whose items have ids. A
 * missing `v` deletes. An empty path addresses the whole row.
 */

export type PathKey = string | { id: string };

export interface Op {
  e: string;
  id: string;
  p: PathKey[];
  v?: unknown;
  /** pads.currentTeamId only: the value being replaced (null when empty), so the server can refuse a stale claim. */
  was?: unknown;
}

export type Row = Record<string, unknown>;
export type StateLike = Record<string, unknown>;

export const COLLECTIONS = [
  'teams', 'rockets', 'pads', 'assignments', 'flights', 'media', 'submissions', 'audit',
  'fees', 'payments', 'checkpoints', 'checkpointSubmissions',
  'rubrics', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'teamScores',
  'sessions', 'sessionSlots', 'awards', 'opsPipelines',
];
/** Rows other people write directly (portal, judges, payments). A missing row is never read as a deletion. */
export const PRESERVE = ['submissions', 'audit', 'checkpointSubmissions', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'payments'];
/** The parts of the event row an op with e: 'event' may address. */
export const EVENT_KEYS = ['meta', 'range', 'lowerThirds', 'salvoPlan'];
export const META_KEYS = ['name', 'edition', 'location', 'eventRecordFt', 'eventRecordHolder'];

/** Collections shown newest first; a new row goes to the front. */
const NEWEST_FIRST: Record<string, string> = { audit: 'at', flights: 'createdAt', submissions: 'submittedAt' };
/** Large generated values that are always replaced as a whole. */
const ATOMIC = new Set(['ork', 'trajectory', 'computed']);
/** Cloned only when a mutator touches it: `ork` is 90% of the objects in the state. */
const LAZY_KEY = 'ork';
/** Past this many ops under one key of a row, replace that key instead. */
const COLLAPSE = 60;

export function isObject(v: unknown): v is Row {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---- clone and compare -----------------------------------------------------

/** JSON-shaped deep copy that shares strings and drops undefined. */
export function clone<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    const out: unknown[] = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = value[i] === undefined ? null : clone(value[i]);
    return out as T;
  }
  const out: Row = {};
  for (const key of Object.keys(value)) {
    const v = (value as Row)[key];
    if (v !== undefined) out[key] = clone(v);
  }
  return out as T;
}

function lazyCopy(out: Row, key: string, source: unknown): void {
  const settle = (value: unknown) => Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(out, key, {
    enumerable: true,
    configurable: true,
    get() { const copy = clone(source); settle(copy); return copy; },
    set: settle,
  });
}

function isUntouchedLazy(row: Row, key: string): boolean {
  return key === LAZY_KEY && !!Object.getOwnPropertyDescriptor(row, key)?.get;
}

/** A working copy a mutator may edit freely. */
export function draftOf<T extends object>(state: T): T {
  const out: StateLike = {};
  for (const key of Object.keys(state)) {
    const value = (state as StateLike)[key];
    if (!COLLECTIONS.includes(key) || !Array.isArray(value)) { out[key] = clone(value); continue; }
    out[key] = value.map((row: Row) => {
      const copy: Row = {};
      for (const k of Object.keys(row)) {
        if (k === LAZY_KEY && isObject(row[k])) lazyCopy(copy, k, row[k]);
        else if (row[k] !== undefined) copy[k] = clone(row[k]);
      }
      return copy;
    });
  }
  return out as T;
}

/** Equality as JSON sees it: a key holding undefined is the same as no key. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a !== a && b !== b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  for (const key of Object.keys(a)) if (!deepEqual((a as Row)[key], (b as Row)[key])) return false;
  for (const key of Object.keys(b)) if ((b as Row)[key] !== undefined && (a as Row)[key] === undefined) return false;
  return true;
}

// ---- diff ------------------------------------------------------------------

type Emit = (p: PathKey[], v?: unknown) => void;

/** The ids of an array whose items are all objects with distinct ids, else null. */
function idsOf(items: unknown[]): string[] | null {
  const ids: string[] = [];
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string') return null;
    ids.push(item.id);
  }
  return new Set(ids).size === ids.length ? ids : null;
}

function diffArray(base: unknown[] | undefined, next: unknown[], path: PathKey[], emit: Emit): void {
  const before = idsOf(base ?? []);
  const after = idsOf(next);
  if (before && after && (after.length > 0 || before.length > 0)) {
    const had = new Set(before);
    const has = new Set(after);
    const merged = [...before.filter((id) => has.has(id)), ...after.filter((id) => !had.has(id))];
    if (merged.every((id, i) => id === after[i])) {
      before.forEach((id, i) => {
        if (!has.has(id)) emit([...path, { id }]);
        else diffValue((base as unknown[])[i], next[after.indexOf(id)], [...path, { id }], emit);
      });
      next.forEach((item, i) => { if (!had.has(after[i])) emit([...path, { id: after[i] }], item); });
      return;
    }
  }
  if (!base || !deepEqual(base, next)) emit(path, next);
}

function diffValue(base: unknown, next: unknown, path: PathKey[], emit: Emit): void {
  if (base === next) return;
  if (next === undefined) { emit(path); return; }
  const key = path[path.length - 1];
  if (!(typeof key === 'string' && ATOMIC.has(key))) {
    if (Array.isArray(next) && (base === undefined || Array.isArray(base))) { diffArray(base, next, path, emit); return; }
    // Two people filling in different parts of a new object must both succeed, so a missing object diffs as {}.
    if (isObject(next) && (isObject(base) || (base === undefined && Object.keys(next).some((k) => next[k] !== undefined)))) {
      const from = (base ?? {}) as Row;
      for (const k of Object.keys(from)) if (from[k] !== undefined && next[k] === undefined) emit([...path, k]);
      for (const k of Object.keys(next)) if (next[k] !== undefined) diffValue(from[k], next[k], [...path, k], emit);
      return;
    }
  }
  if (!deepEqual(base, next)) emit(path, next);
}

function diffFields(e: string, id: string, base: Row, next: Row, ops: Op[], keys: Iterable<string>): void {
  for (const key of keys) {
    if (base[key] === undefined && next[key] === undefined) continue;
    const found: Op[] = [];
    diffValue(base[key], next[key], [key], (p, v) => found.push(v === undefined ? { e, id, p } : { e, id, p, v: clone(v) }));
    if (found.length > COLLAPSE) ops.push({ e, id, p: [key], v: clone(next[key]) });
    else ops.push(...found);
  }
}

function diffRow(e: string, id: string, base: Row, next: Row, ops: Op[]): void {
  if (base === next) return;
  const keys = new Set<string>();
  for (const key of Object.keys(base)) keys.add(key);
  for (const key of Object.keys(next)) if (!isUntouchedLazy(next, key)) keys.add(key); else keys.delete(key);
  keys.delete('id');
  const start = ops.length;
  diffFields(e, id, base, next, ops, keys);
  if (e === 'pads') for (let i = start; i < ops.length; i++) if (isClaim(ops[i])) ops[i].was = base.currentTeamId ?? null;
}

export function isClaim(op: Op): boolean {
  return op.e === 'pads' && op.p.length === 1 && op.p[0] === 'currentTeamId';
}

export interface DiffOptions {
  /** Also emit deletions of PRESERVE rows (never audit). For mirroring a row already deleted on the server. */
  preservedDeletes?: boolean;
}

/** The ops that turn `base` into `next`. Collections absent from `next` are left alone. */
export function diffState(base: object, next: object, options: DiffOptions = {}): Op[] {
  const from = base as StateLike;
  const to = next as StateLike;
  const ops: Op[] = [];
  for (const e of COLLECTIONS) {
    if (to[e] === from[e] || !Array.isArray(to[e])) continue;
    const before = new Map<string, Row>();
    for (const row of (from[e] as Row[] | undefined) ?? []) before.set(String(row.id), row);
    const after = new Map<string, Row>();
    for (const row of to[e] as Row[]) {
      if (!isObject(row) || row.id == null || row.id === '') throw new Error(`A ${e} row has no id`);
      after.set(String(row.id), row);
    }
    if (e !== 'audit' && (options.preservedDeletes || !PRESERVE.includes(e))) {
      for (const id of before.keys()) if (!after.has(id)) ops.push({ e, id, p: [] });
    }
    const added: Op[] = [];
    for (const [id, row] of after) {
      const old = before.get(id);
      if (old) diffRow(e, id, old, row, ops);
      else added.push({ e, id, p: [], v: clone(row) });
    }
    ops.push(...(NEWEST_FIRST[e] ? added.reverse() : added));
  }
  diffFields('event', String(from.eventId ?? to.eventId ?? ''), from, to, ops, EVENT_KEYS.filter((k) => from[k] !== to[k]));
  return ops;
}

// ---- apply -----------------------------------------------------------------

function setIn(current: unknown, op: Op, at: number): unknown {
  const remove = op.v === undefined;
  if (at === op.p.length) return remove ? undefined : deepEqual(current, op.v) ? current : op.v;
  const key = op.p[at];
  if (typeof key === 'string') {
    if (Array.isArray(current) || (remove && !isObject(current))) return current;
    const object = isObject(current) ? current : {};
    const child = Object.hasOwn(object, key) ? object[key] : undefined;
    const nextChild = setIn(child, op, at + 1);
    if (nextChild === child) return current;
    const copy = { ...object };
    if (nextChild === undefined) delete copy[key];
    else copy[key] = nextChild;
    return copy;
  }
  const last = at === op.p.length - 1;
  if (current !== undefined && !Array.isArray(current)) return current;
  const items = current ?? [];
  const index = items.findIndex((item) => isObject(item) && item.id === key.id);
  if (index < 0) return last && !remove ? [...items, op.v] : current;
  if (last && remove) return items.filter((_, i) => i !== index);
  const nextItem = setIn(items[index], op, at + 1);
  if (nextItem === items[index]) return current;
  const copy = [...items];
  copy[index] = nextItem;
  return copy;
}

/** Apply one op to one row. Returns the same reference when nothing changes, undefined when the row goes away. */
export function applyToRow(row: Row | undefined, op: Op): Row | undefined {
  // A field edit to a row somebody deleted must not bring back a fragment of it.
  if (!row && op.p.length > 0) return undefined;
  return setIn(row, op, 0) as Row | undefined;
}

/** False when the op edits something inside a list item that is no longer there. */
export function targetExists(row: Row | undefined, op: Op): boolean {
  if (op.p.length === 0) return true;
  let value: unknown = row;
  if (!value) return false;
  for (let i = 0; i < op.p.length - 1; i++) {
    const key = op.p[i];
    if (typeof key === 'string') value = isObject(value) ? value[key] : undefined;
    else {
      value = Array.isArray(value) ? value.find((item) => isObject(item) && item.id === key.id) : undefined;
      if (value === undefined) return false;
    }
  }
  return true;
}

export function valueAt(state: object, op: Op): unknown {
  let value: unknown = op.e === 'event' ? state : ((state as StateLike)[op.e] as Row[] | undefined)?.find((r) => r.id === op.id);
  for (const key of op.p) {
    if (typeof key === 'string') value = isObject(value) ? value[key] : undefined;
    else value = Array.isArray(value) ? value.find((item) => isObject(item) && item.id === key.id) : undefined;
  }
  return value;
}

/** A new state with the ops applied. Rows the ops do not touch keep their identity. */
export function applyOps<T extends object>(state: T, ops: Op[]): T {
  if (ops.length === 0) return state;
  const next = { ...(state as StateLike) };
  const work = new Map<string, { rows: Map<string, Row>; front: Map<string, Row>; changed: boolean }>();
  for (const op of ops) {
    if (op.e === 'event') {
      const key = op.p[0];
      if (typeof key !== 'string' || !EVENT_KEYS.includes(key)) continue;
      const value = setIn(next[key], op, 1);
      if (value === undefined) delete next[key];
      else next[key] = value;
      continue;
    }
    if (!COLLECTIONS.includes(op.e)) continue;
    let w = work.get(op.e);
    if (!w) {
      w = { rows: new Map(((next[op.e] as Row[] | undefined) ?? []).map((r) => [String(r.id), r])), front: new Map(), changed: false };
      work.set(op.e, w);
    }
    const home = w.front.has(op.id) ? w.front : w.rows;
    const row = home.get(op.id);
    const after = applyToRow(row, op);
    if (after === row) continue;
    w.changed = true;
    if (!after) home.delete(op.id);
    else if (row) home.set(op.id, after);
    else (NEWEST_FIRST[op.e] ? w.front : w.rows).set(op.id, after);
  }
  for (const [e, w] of work) if (w.changed) next[e] = [...[...w.front.values()].reverse(), ...w.rows.values()];
  return next as T;
}

/** Rows in the order every client shows them, whatever order the database returns. */
export function canonicalOrder(e: string, rows: Row[]): Row[] {
  const key = NEWEST_FIRST[e];
  if (!key) return rows;
  const at = (r: Row) => String(r[key] ?? '');
  return [...rows].sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0));
}

// ---- undo ------------------------------------------------------------------

export interface HistoryStep { undo: Op[]; redo: Op[] }

/** What it takes to undo and redo one action. The audit trail is never undone. */
export function historyStep(before: object, after: object): HistoryStep {
  const own = (ops: Op[]) => ops.filter((op) => op.e !== 'audit');
  return { undo: own(diffState(after, before)), redo: own(diffState(before, after)) };
}

const isStamp = (op: Op) => op.p.length > 0 && op.p[op.p.length - 1] === 'updatedAt';

/**
 * The first op whose result has since been overwritten by somebody else, if any.
 * Undoing past that would discard their work, or leave a pad half cleared.
 */
export function overwritten(state: object, applied: Op[]): Op | undefined {
  return applied.find((op) => {
    if (isStamp(op)) return false;
    const now = valueAt(state, op);
    if (op.p.length === 0 && isObject(now) && isObject(op.v)) {
      return !deepEqual({ ...now, updatedAt: 0, eventId: 0 }, { ...op.v, updatedAt: 0, eventId: 0 });
    }
    return !deepEqual(now, op.v);
  });
}

// ---- validation ------------------------------------------------------------

const UNSAFE = new Set(['__proto__', 'prototype', 'constructor']);

/** Null when the op is well formed, else what is wrong with it. Does not look at permissions. */
export function invalidOp(op: unknown, eventId: string): string | null {
  if (!isObject(op)) return 'A change must be an object';
  const { e, id, p, v } = op as unknown as Op;
  if (typeof e !== 'string' || (e !== 'event' && !COLLECTIONS.includes(e))) return `Unknown collection ${String(e)}`;
  if (typeof id !== 'string' || !id || id.length > 200) return 'A change needs a row id';
  if (!Array.isArray(p) || p.length > 16) return 'A change needs a path';
  for (const key of p) {
    if (typeof key === 'string') { if (!key || key.length > 200 || UNSAFE.has(key)) return 'Invalid path'; }
    else if (!isObject(key) || typeof key.id !== 'string' || Object.keys(key).length !== 1) return 'Invalid path';
  }
  if (e === 'event') {
    if (id !== eventId) return 'That change belongs to another event';
    if (typeof p[0] !== 'string' || !EVENT_KEYS.includes(p[0])) return `The event has no editable field ${String(p[0])}`;
    if (p[0] === 'meta' && (p.length !== 2 || !META_KEYS.includes(String(p[1])))) return 'Unknown event detail';
    if (p.length === 1 && v !== undefined && !isObject(v)) return `${p[0]} must be an object`;
    return null;
  }
  if (p.length === 0) {
    if (v === undefined) return null;
    if (!isObject(v) || v.id !== id) return 'A new row must carry its own id';
    if (v.eventId != null && v.eventId !== eventId) return 'That row belongs to another event';
    return null;
  }
  if (typeof p[0] !== 'string') return 'Invalid path';
  if (p[0] === 'id') return 'A row id cannot change';
  if (p[0] === 'eventId' && v !== eventId) return 'A row cannot move to another event';
  return null;
}
