/// <reference types="vite/client" />
import { apiBase } from '../lib/apiBase';
import type { EventState } from './types';
import { teamsOfScope, touchesWithheld, viewState } from './sync/access';
import { COLLECTIONS, EVENT_KEYS, applyOps, clone, deepEqual, diffState, draftOf, historyStep, isClaim, isObject, overwritten, valueAt, type HistoryStep, type Op, type Row } from './sync/ops';
import type { BatchResult } from './sync/server';
import { EditLog, copies, entryId, readToken, retireOldCopies, userOf, type Entry } from './sync/storage';

/**
 * Reactive store for the whole competition state.
 *
 * state = the last state the server confirmed + this operator's unconfirmed
 * edits. An edit is sent as field-level changes, so people working on different
 * things never overwrite each other. Until the server confirms it, it stays in
 * this browser's outbox, which survives a closed page or a lost connection.
 *
 * The /overlay never imports this: it only renders self-contained payloads the
 * controller sends.
 */

const ACTIVE_EVENT_KEY = 'rocket-active-event';
export const DEFAULT_EVENT_ID = 'irec-2026';

const TICK_MS = 1000;
const POLL_MS = 3000;
/** Long enough to gather a burst of edits into one request. */
const SEND_DELAY_MS = 60;
const MAX_UNDO = 30;
const MAX_SEND_CHARS = 800_000;
/** Browsers allow 64 KB in flight for a closing page. An ordinary send uses at most half, leaving room for the last one. */
const KEEPALIVE_BYTES = 30_000;
const COPY_EVERY_MS = 60_000;
/** How long a local mirror of a row written elsewhere waits for the server to report that row. */
const MIRROR_MS = 60_000;
/** Practice edits kept as a log before they are folded into the saved copy. */
const FOLD_AFTER = 200;

export type StoreListener = (state: EventState) => void;
export type SaveStatus = 'loading' | 'saved' | 'saving' | 'offline' | 'rejected';

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Active event: ?event= (headless/deep-links) → localStorage → default. */
export function resolveActiveEventId(): string {
  try {
    const q = new URLSearchParams(window.location.search).get('event');
    if (q) return q;
    const saved = localStorage.getItem(ACTIVE_EVENT_KEY);
    if (saved) return saved;
  } catch {
    /* no window/storage — fall through to default */
  }
  return DEFAULT_EVENT_ID;
}

function emptyEventState(eventId: string): EventState {
  const now = new Date().toISOString();
  return {
    eventId,
    version: 1,
    meta: { name: eventId },
    range: { status: 'range_open', updatedAt: now },
    teams: [],
    rockets: [],
    pads: [],
    assignments: [],
    flights: [],
    media: [],
    submissions: [],
    audit: [],
    lowerThirds: { people: [], onAir: false, updatedAt: now },
  };
}

const SYNCED_KEYS = new Set(['eventId', 'version', ...COLLECTIONS, ...EVENT_KEYS]);
const changes = (n: number) => (n === 1 ? '1 change' : `${n} changes`);
const byteLength = (text: string) => new Blob([text]).size;
const byAge = (a: Entry, b: Entry) => (a.id < b.id ? -1 : 1);

interface UndoItem extends HistoryStep { entries: string[] }

class EventStore {
  readonly practice = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('practice');
  /** False until real event data has loaded. Edits are not accepted before that. */
  ready = false;
  lastSavedAt?: string;

  private readonly eventId: string;
  private listeners = new Set<StoreListener>();
  /** What the server last confirmed, and whether parts of it were withheld from this reader. */
  private base: EventState;
  private redacted = false;
  private scope?: string;
  private state: EventState;
  /** Keys of the state that live only in this page (voiceClock). */
  private local: Row = {};
  private pending: Entry[] = [];
  /** Changes the server already has but has not reported back yet: until `version` when known, else until it reports those rows. */
  private mirrors: { ops: Op[]; until: number; version?: number }[] = [];
  private log: EditLog;

  private action: { entry: Entry; before: EventState; history?: UndoItem } | null = null;
  private undoStack: UndoItem[] = [];
  private redoStack: UndoItem[] = [];

  private token: string | null = readToken();
  private user: string | null = userOf(this.token);
  /** A token the server no longer accepts. */
  private expiredToken: string | null = null;
  private mustLoad = true;
  private loading = false;
  private polling = false;
  private pollAgain = false;
  private sending = false;
  private oneByOne = false;
  private copied = false;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPoll = 0;
  private failures = 0;
  private retryAt = 0;
  private refusal: { message: string; at: number } | null = null;
  private notice: string | null = null;

  constructor(eventId: string = resolveActiveEventId()) {
    this.eventId = eventId;
    this.base = this.state = emptyEventState(eventId);
    this.log = this.openLog();
    void retireOldCopies().catch(() => { /* no IndexedDB: the old keys stay */ });
    void this.boot();
    setInterval(() => this.tick(), TICK_MS);
    window.addEventListener('online', () => { this.retryAt = 0; this.tick(); });
    window.addEventListener('pageshow', () => { this.lastPoll = 0; this.tick(); });
    window.addEventListener('storage', () => this.tick());
    window.addEventListener('rw-auth-changed', () => this.tick());
    window.addEventListener('pagehide', () => this.sendBeforeClosing());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.send();
      else { this.lastPoll = 0; this.tick(); }
    });
  }

  // ---- reads -------------------------------------------------------------

  get(): EventState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get status(): SaveStatus {
    if (!this.ready) return 'loading';
    if (this.refusal) return 'rejected';
    if (this.failures > 0 || this.expiredToken) return 'offline';
    return this.pendingCount > 0 ? 'saving' : 'saved';
  }

  /** Local edits the server has not confirmed. */
  get pendingCount(): number {
    return this.practice ? 0 : this.pending.length;
  }

  /** What to tell the operator when something did not save, in plain language. */
  get saveError(): string | null {
    if (this.refusal) return this.refusal.message;
    const waiting = this.pendingCount;
    if (this.expiredToken) return `Your sign-in has expired. Sign in again to save ${waiting > 0 ? changes(waiting) : 'changes'}.`;
    if (this.failures > 0 && !this.ready) return 'The server cannot be reached, so the event has not loaded. Trying again.';
    if (this.failures > 0 && waiting > 0) {
      return `${this.notice ? `${this.notice} ` : ''}${changes(waiting)} kept on this device, to be sent when the server can be reached.`;
    }
    return this.notice;
  }

  dismissSaveError(): void {
    if (!this.refusal) return;
    this.refusal = null;
    this.emit();
  }

  get canUndo(): boolean { return this.undoStack.length > 0 && !this.action; }
  get canRedo(): boolean { return this.redoStack.length > 0 && !this.action; }

  // ---- writes ------------------------------------------------------------

  /**
   * Apply a mutation. The mutator receives a working copy it may edit freely (or
   * return a new state). All updates in one synchronous action are one undo step,
   * and the server accepts or refuses them together.
   *
   * persistServer: false mirrors a row the caller has already written through
   * the entity API; it is not sent again.
   */
  update(mutator: (draft: EventState) => EventState | void, opts: { persistServer?: boolean } = {}): void {
    const mirror = opts.persistServer === false;
    if (!this.ready) {
      if (!mirror) this.refuse('The event is still loading, so that change was not made. Try again in a moment.');
      return;
    }
    const draft = draftOf(this.state);
    const result = (mutator(draft) ?? draft) as EventState;
    const ops = diffState(this.state, result, { preservedDeletes: mirror });
    let localChanged = false;
    for (const key of Object.keys(result)) {
      const value = (result as unknown as Row)[key];
      if (SYNCED_KEYS.has(key) || deepEqual(value, (this.state as unknown as Row)[key])) continue;
      this.local = { ...this.local, [key]: clone(value) };
      localChanged = true;
    }
    if (localChanged) this.state = { ...this.state, ...this.local };
    if (ops.length > 0) this.commit(ops, mirror);
    else if (localChanged) this.emit();
  }

  /** Replace the whole state (import / reset). */
  replace(next: EventState): void {
    this.update(() => next);
  }

  undo(): void { this.travel(this.undoStack, this.redoStack, 'undo'); }
  redo(): void { this.travel(this.redoStack, this.undoStack, 'redo'); }

  resetPractice(): void {
    if (!this.practice) throw new Error('Reset is available only in a practice copy');
    this.update((s) => {
      s.assignments = []; s.flights = []; s.salvoPlan = { number: 1 };
      for (const p of s.pads) { p.status = 'open'; p.currentAssignmentId = undefined; p.currentTeamId = undefined; p.currentRocketId = undefined; }
      for (const r of s.rockets) for (const u of r.radios ?? []) { u.assignedAt = undefined; u.assignedMhz = undefined; u.assignedSlotId = undefined; u.surrenderedAt = undefined; }
    });
  }

  private commit(ops: Op[], mirror: boolean, history?: UndoItem): void {
    for (const op of ops) if (op.p.length === 0 && isObject(op.v)) op.v.eventId ??= this.eventId;
    if (mirror && !this.practice) {
      this.mirrors.push({ ops, until: Date.now() + MIRROR_MS });
      this.state = applyOps(this.state, ops);
      this.emit();
      return;
    }
    if (this.redacted && !this.practice && ops.some((op) => touchesWithheld(op, this.ownRow(op), teamsOfScope(this.scope)))) {
      this.refuse(!this.token ? 'Sign in to make that change.'
        : this.mustLoad ? 'Your sign-in is still loading, so that change was not made. Try again in a moment.'
        : 'This account cannot make that change. If it should, sign in again.');
      return;
    }
    if (!this.action) {
      const entry: Entry = { id: entryId(), user: this.user, at: nowISO(), ops: [] };
      this.action = { entry, before: this.state, history };
      this.pending = [...this.pending, entry];
      queueMicrotask(() => this.finishAction());
    }
    const { entry } = this.action;
    entry.ops = [...entry.ops, ...ops];
    this.state = applyOps(this.state, ops);
    if (this.practice) this.state = { ...this.state, version: this.state.version + 1 };
    const kept = this.log.write(entry);
    if (kept !== true) void kept.then((ok) => { if (!ok) this.refuse('This browser has no room to keep changes. Leave the page open until everything is saved.'); });
    this.emit();
    this.sendSoon();
  }

  private finishAction(): void {
    if (!this.action) return;
    const { entry, before, history } = this.action;
    this.action = null;
    if (history) history.entries.push(entry.id);
    else {
      const step = historyStep(before, applyOps(before, entry.ops));
      if (step.undo.length > 0) {
        this.undoStack.push({ ...step, entries: [entry.id] });
        if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
        this.redoStack = [];
      }
    }
    if (this.practice && this.pending.length >= FOLD_AFTER) void this.foldPractice();
    this.emit();
  }

  /** Undo or redo this operator's last action, leaving everything other people did. */
  private travel(from: UndoItem[], to: UndoItem[], direction: 'undo' | 'redo'): void {
    if (this.action || !this.ready) return;
    const item = from.pop();
    if (!item) return;
    const [applied, ops] = direction === 'undo' ? [item.redo, item.undo] : [item.undo, item.redo];
    if (overwritten(this.state, applied)) {
      this.refuse(`Cannot ${direction} that change: the same item has been changed again since, so it was left as it is.`);
      return;
    }
    to.push(item);
    const id = uid();
    const audit: Op = { e: 'audit', id, p: [], v: { id, at: nowISO(), actor: 'operator', action: `history.${direction}` } };
    this.commit([...ops.map((op) => (isClaim(op) ? { ...op, was: valueAt(this.state, op) ?? null } : op)), audit], false, item);
  }

  // ---- talking to the server ---------------------------------------------

  private request(path: 'state' | 'changes', query = '', init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return fetch(`${apiBase()}/api/db/${path}?event=${encodeURIComponent(this.eventId)}${query}`, { cache: 'no-store', ...init, headers });
  }

  private openLog(): EditLog {
    const log = new EditLog(this.practice ? `rw-practice:v1:${this.eventId}:${this.user ?? ''}:` : `rw-outbox:v1:${this.eventId}:`);
    const entries = log.read();
    this.pending = entries.filter((e) => this.isOwn(e));
    this.noteOthers(entries);
    return log;
  }

  private isOwn(entry: Entry): boolean {
    return this.practice || entry.user === null || entry.user === this.user;
  }

  /** Another person's unsent edits wait in storage until they sign in again. */
  private noteOthers(entries: Entry[]): void {
    const others = entries.filter((e) => !this.isOwn(e)).length;
    this.notice = others > 0 ? `${changes(others)} made by another account on this device will be sent when that person signs in again.` : null;
  }

  private async boot(): Promise<void> {
    const overflow = await this.log.readOverflow().catch(() => []);
    const known = new Set(this.pending.map((e) => e.id));
    const extra = overflow.filter((e) => this.isOwn(e) && !known.has(e.id));
    if (extra.length > 0) this.pending = [...this.pending, ...extra].sort(byAge);
    this.tick();
  }

  private tick(): void {
    const token = readToken();
    if (token !== this.token) this.changeUser(token);
    const now = Date.now();
    const fresh = this.mirrors.filter((m) => m.until > now);
    if (fresh.length !== this.mirrors.length) { this.mirrors = fresh; this.rebuild(); }
    if (now < this.retryAt) return;
    if (this.mustLoad) { void (this.practice ? this.loadPractice() : this.load()); return; }
    if (this.practice) return;
    if (!this.sendTimer) void this.send();
    if (now - this.lastPoll >= POLL_MS) void this.poll();
  }

  private changeUser(token: string | null): void {
    const user = userOf(token);
    const same = user === this.user;
    this.token = token;
    this.user = user;
    this.expiredToken = null;
    this.mustLoad = true;
    this.retryAt = 0;
    if (same) return;
    this.undoStack = [];
    this.redoStack = [];
    this.mirrors = [];
    this.log = this.openLog();
    if (this.practice) this.ready = false;
    else {
      // Do not leave private details on screen or on disk for whoever comes next.
      void copies.remove(`live/${this.eventId}`).catch(() => {});
      if (this.ready) this.setBase(viewState(this.base as unknown as Row, { kind: 'public' }));
    }
    this.rebuild();
  }

  private failed(): void {
    this.failures++;
    this.retryAt = Date.now() + Math.min(30_000, 1000 * 2 ** (this.failures - 1)) * (0.75 + Math.random() / 2);
    this.emit();
  }

  private reached(): void {
    if (this.failures === 0) return;
    this.failures = 0;
    this.retryAt = 0;
    this.emit();
  }

  private ownRow(op: Op): Row | undefined {
    return op.e === 'event' ? undefined : ((this.state as unknown as Record<string, Row[] | undefined>)[op.e] ?? []).find((row) => row.id === op.id);
  }

  private setBase(data: Row): void {
    const { redacted, scope, ...state } = data;
    this.base = { ...emptyEventState(this.eventId), ...state, eventId: this.eventId } as EventState;
    this.redacted = !!redacted;
    this.scope = scope as string | undefined;
  }

  /** Download the whole event. */
  private async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    const token = this.token;
    try {
      const res = await this.request('state');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Row;
      if (token !== this.token) return;
      if (data.empty && import.meta.env.DEV && this.eventId === DEFAULT_EVENT_ID && (await this.seedSample())) return;
      this.setBase(data.empty ? {} : data);
      this.noteOthers(this.log.read());
      this.mustLoad = false;
      this.ready = true;
      this.failures = 0;
      this.retryAt = 0;
      this.lastPoll = Date.now();
      this.rebuild();
      this.copySoon();
      void this.send();
    } catch {
      if (token !== this.token) return;
      if (!this.ready) await this.showSavedCopy();
      this.failed();
    } finally {
      this.loading = false;
    }
  }

  /** Development only: fill an empty local database with the sample roster. The next tick loads it. */
  private async seedSample(): Promise<boolean> {
    const { makeSampleEventState } = await import('./sampleData');
    const sample = { ...makeSampleEventState(), eventId: this.eventId, version: 2 };
    return (await this.request('state', '', { method: 'PUT', headers: { 'If-Match': '1' }, body: JSON.stringify(sample) })).ok;
  }

  /** With no server, show the copy this person last saw, and say that it is one. */
  private async showSavedCopy(): Promise<void> {
    const copy = await copies.get(`live/${this.eventId}`).catch(() => undefined);
    if (!copy || copy.user !== this.user) return;
    this.setBase({ ...copy.state, redacted: copy.scope !== 'staff', scope: copy.scope });
    this.ready = true;
    this.notice = `Offline: showing the copy saved on this device at ${new Date(copy.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`;
    this.rebuild();
  }

  /** Fetch what changed since the confirmed version. */
  private async poll(): Promise<void> {
    if (!this.ready) return;
    if (this.polling) { this.pollAgain = true; return; }
    this.polling = true;
    this.pollAgain = false;
    this.lastPoll = Date.now();
    const token = this.token;
    try {
      const res = await this.request('changes', `&since=${this.base.version}`, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { version: number; ops?: Op[]; scope?: string; reset?: boolean };
      if (token !== this.token) return;
      this.reached();
      if (data.reset || (data.scope !== undefined && data.scope !== this.scope)) { this.mustLoad = true; void this.load(); return; }
      if (data.version <= this.base.version) return;
      const ops = data.ops ?? [];
      this.base = { ...applyOps(this.base, ops), version: data.version };
      const reported = new Set(ops.map((op) => `${op.e}/${op.id}`));
      this.mirrors = this.mirrors.filter((m) => (m.version ? m.version > data.version : !m.ops.some((op) => reported.has(`${op.e}/${op.id}`))));
      this.rebuild();
      this.copySoon();
    } catch {
      if (token === this.token) this.failed();
    } finally {
      this.polling = false;
      if (this.pollAgain && this.failures === 0) void this.poll();
    }
  }

  private sendSoon(): void {
    if (this.practice || this.sendTimer) return;
    this.sendTimer = setTimeout(() => { this.sendTimer = null; void this.send(); }, SEND_DELAY_MS);
  }

  /** The oldest unconfirmed edits that fit in one request. Order matters: later edits build on earlier ones. */
  private nextBatch(limit: number): { entries: Entry[]; body: string } {
    const entries: Entry[] = [];
    const parts: string[] = [];
    let size = 0;
    for (const entry of this.pending) {
      const part = JSON.stringify({ id: entry.id, ops: entry.ops });
      if (entries.length > 0 && (size + part.length > limit || entries.length >= (this.oneByOne ? 1 : 200))) break;
      entries.push(entry);
      parts.push(part);
      size += part.length;
    }
    return { entries, body: `{"batches":[${parts.join(',')}]}` };
  }

  private async send(): Promise<void> {
    if (this.practice || this.sending || this.action || this.pending.length === 0 || !this.ready || this.expiredToken || Date.now() < this.retryAt) return;
    this.sending = true;
    const token = this.token;
    const { entries, body } = this.nextBatch(MAX_SEND_CHARS);
    const refuseAll = (error: string) => this.settle(entries, this.base.version, entries.map((e) => ({ id: e.id, ok: false, error })));
    try {
      const size = byteLength(body);
      // keepalive lets a small request finish even if the page closes right after the edit.
      const res = await this.request('state', '', { method: 'PATCH', body, keepalive: size < KEEPALIVE_BYTES && this.failures === 0, signal: AbortSignal.timeout(30_000 + size / 20) });
      const data = (await res.json().catch(() => null)) as { version?: number; prev?: number; results?: BatchResult[]; error?: string } | null;
      if (res.ok && data?.results) {
        this.reached();
        this.settle(entries, data.version ?? this.base.version, data.results, data.prev);
        return;
      }
      if (token !== this.token) return;
      if (res.status === 401) {
        this.reached();
        if (token) { this.expiredToken = token; this.emit(); } else refuseAll('Sign in to make changes');
      } else if ([400, 403, 413, 422].includes(res.status)) {
        this.reached();
        if (entries.length > 1) this.oneByOne = true; // send them singly to find the one that is refused
        else refuseAll(data?.error ?? `The server refused it (${res.status})`);
      } else throw new Error(`HTTP ${res.status}`);
    } catch {
      if (token === this.token) this.failed();
    } finally {
      this.sending = false;
      if (this.pending.length > 0 && this.failures === 0 && !this.expiredToken) this.sendSoon();
    }
  }

  /** Take the server's answer: confirmed edits join the base, refused ones are undone and reported. */
  private settle(entries: Entry[], version: number, results: BatchResult[], prev?: number): void {
    const byId = new Map(results.map((r) => [r.id, r]));
    const answered = entries.filter((e) => byId.has(e.id));
    for (const entry of answered) this.log.remove(entry.id);
    const ids = new Set(answered.map((e) => e.id));
    this.pending = this.pending.filter((e) => !ids.has(e.id));
    const confirmed = answered.filter((e) => byId.get(e.id)!.ok);
    const refused = answered.filter((e) => !byId.get(e.id)!.ok);

    let fetchRest = false;
    if (version > this.base.version) {
      const ops = confirmed.filter((e) => !byId.get(e.id)!.duplicate).flatMap((e) => e.ops);
      // `prev` is the version our changes went on top of. Unless that is ours, somebody else's come first: fetch them in order.
      fetchRest = prev !== this.base.version;
      if (fetchRest) this.mirrors.push({ ops, version, until: Date.now() + MIRROR_MS });
      else this.base = { ...applyOps(this.base, ops), version };
    }
    if (confirmed.length > 0) {
      this.lastSavedAt = nowISO();
      // Leave an earlier refusal up long enough to be read.
      if (this.refusal && Date.now() - this.refusal.at > 10_000) this.refusal = null;
      this.copySoon();
    }
    if (refused.length > 0) {
      const gone = new Set(refused.map((e) => e.id));
      const stands = (item: UndoItem) => !item.entries.some((id) => gone.has(id));
      this.undoStack = this.undoStack.filter(stands);
      this.redoStack = this.redoStack.filter(stands);
      const reasons = [...new Set(refused.map((e) => byId.get(e.id)!.error ?? 'The server refused it'))];
      this.refusal = { message: `Not saved: ${reasons.join('. ')}. ${refused.length === 1 ? 'That change was' : `${changes(refused.length)} were`} undone.`, at: Date.now() };
    }
    if (this.pending.length === 0) this.oneByOne = false;
    this.rebuild();
    if (fetchRest) void this.poll();
  }

  /** The page may be gone in a moment. Whatever does not get through is still in the outbox. */
  private sendBeforeClosing(): void {
    if (this.practice || this.pending.length === 0 || this.expiredToken) return;
    // Includes edits already on their way: the server ignores repeats, and this keeps the order right.
    const { body } = this.nextBatch(KEEPALIVE_BYTES);
    if (byteLength(body) <= KEEPALIVE_BYTES) void this.request('state', '', { method: 'PATCH', body, keepalive: true }).catch(() => {});
  }

  // ---- practice ----------------------------------------------------------

  private practiceKey(): string { return `practice/${this.eventId}/${this.user ?? ''}`; }

  private async loadPractice(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    const token = this.token;
    try {
      let state = (await copies.get(this.practiceKey()).catch(() => undefined))?.state;
      if (!state) {
        const res = await this.request('state').catch(() => null);
        if (res?.ok) state = (await res.json()) as Row;
        else state = (await copies.get(`live/${this.eventId}`).catch(() => undefined))?.state;
        if (!state) throw new Error('nothing to practise on');
        if (state.empty) state = {};
        if (token !== this.token) return;
        await copies.put(this.practiceKey(), { state, user: this.user, savedAt: nowISO() }).catch(() => {
          this.refuse('This browser cannot store a practice copy, so it will be lost when the page closes.');
        });
      }
      if (token !== this.token) return;
      this.setBase(state);
      this.mustLoad = false;
      this.ready = true;
      this.failures = 0;
      this.rebuild();
    } catch {
      this.failed();
    } finally {
      this.loading = false;
    }
    if (this.ready && this.pending.length >= FOLD_AFTER / 4) void this.foldPractice();
  }

  /** Move logged practice edits into the saved copy. Stopping halfway only repeats them next time, which changes nothing. */
  private async foldPractice(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      const entries = [...this.log.read(), ...(await this.log.readOverflow())].sort(byAge);
      let folded = false;
      await copies.change(this.practiceKey(), (copy) => {
        if (!copy) return undefined;
        folded = true;
        return { ...copy, state: applyOps(copy.state, entries.flatMap((e) => e.ops)), savedAt: nowISO() };
      });
      if (!folded) return;
      for (const entry of entries) this.log.remove(entry.id);
      const done = new Set(entries.map((e) => e.id));
      this.base = applyOps(this.base, this.pending.filter((e) => done.has(e.id)).flatMap((e) => e.ops));
      this.pending = this.pending.filter((e) => !done.has(e.id));
    } catch {
      /* the log still holds everything */
    } finally {
      this.loading = false;
    }
  }

  // ---- internals ---------------------------------------------------------

  private refuse(message: string): void {
    this.refusal = { message, at: Date.now() };
    this.emit();
  }

  private rebuild(): void {
    const version = this.practice ? Math.max(this.base.version, this.state.version) : this.base.version;
    const ops = [...this.mirrors.flatMap((m) => m.ops), ...this.pending.flatMap((e) => e.ops)];
    this.state = { ...applyOps(this.base, ops), ...this.local, version };
    this.emit();
  }

  private emit(): void {
    this.state = { ...this.state };
    for (const l of this.listeners) l(this.state);
  }

  /** Keep a copy for the next time the server cannot be reached. */
  private copySoon(): void {
    if (this.copyTimer || this.practice) return;
    this.copyTimer = setTimeout(() => {
      this.copyTimer = null;
      this.copied = true;
      void copies.put(`live/${this.eventId}`, { state: this.base as unknown as Row, user: this.user, scope: this.scope, savedAt: nowISO() }).catch(() => { /* private mode */ });
    }, this.copied ? COPY_EVERY_MS : 3000);
  }
}

const stores = new Map<string, EventStore>();

export function getEventStore(eventId: string = resolveActiveEventId()): EventStore {
  let s = stores.get(eventId);
  if (!s) {
    s = new EventStore(eventId);
    stores.set(eventId, s);
  }
  return s;
}

export const nowISO = (): string => new Date().toISOString();
export const newId = uid;
