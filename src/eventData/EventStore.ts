import type { EventState } from './types';
import { makeSampleEventState } from './sampleData';

/**
 * Local-first reactive store for the whole competition state.
 *
 * - Canonical state lives in memory, persisted to localStorage on every change.
 * - Operators poll durable, authorized state every three seconds.
 * - Snapshot writes carry the last confirmed server revision. Production D1
 *   rejects a stale base atomically, so simultaneous edits cannot silently win.
 *
 * The /overlay never imports this — it only renders self-contained payloads the
 * controller sends. That keeps event data, graphics control and render state
 * cleanly separated.
 */

// Bump when the seed roster changes so a fresh seed isn't shadowed by an older
// persisted snapshot. v6 = multi-event (per-event storage key + eventId scoping).
const STORAGE_PREFIX = 'rocket-event-state-v6';
const ACTIVE_EVENT_KEY = 'rocket-active-event';
export const DEFAULT_EVENT_ID = 'irec-2026';

export type StoreListener = (state: EventState) => void;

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

const storageKeyFor = (eventId: string): string => `${STORAGE_PREFIX}:${eventId}`;

function loadPersisted(eventId: string): EventState | null {
  try {
    const raw = localStorage.getItem(storageKeyFor(eventId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EventState;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.teams)) return parsed;
  } catch {
    /* corrupt / unavailable storage → fall back to samples */
  }
  return null;
}

/** Relay base for the SQLite REST API — same origin by default, override with ?api=. */
function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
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

class EventStore {
  readonly practice = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('practice');
  private state: EventState;
  private listeners = new Set<StoreListener>();
  private readonly eventId: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private serverTimer: ReturnType<typeof setTimeout> | null = null;
  /** True once hydrate() has read the durable store — gates all server writes. */
  private hydrated = false;
  private undoStack: EventState[] = [];
  private redoStack: EventState[] = [];
  private historyPending = false;
  saveError: string | null = null;
  private writing = false;
  private dirty = false;
  private polling = false;
  private serverVersion = 1;

  constructor(eventId: string = resolveActiveEventId()) {
    this.eventId = eventId;
    const seed = loadPersisted(this.practice ? `${eventId}:practice` : eventId) ?? (eventId === DEFAULT_EVENT_ID ? makeSampleEventState() : emptyEventState(eventId));
    this.state = { ...seed, eventId };

    // Only durable, authorized writes may change another operator's data.
    // The cue relay is for broadcast graphics, not authentication of event state.
    if (!this.practice) setInterval(() => void this.refreshRemote(), 3000);

    // hydrate from the durable SQLite store (the system of record); localStorage
    // is now just an offline cache for instant first paint.
    void this.hydrate();
  }

  private stateUrl(): string {
    return `${apiBase()}/api/db/state?event=${encodeURIComponent(this.eventId)}`;
  }

  /** Pull the durable snapshot from the relay DB; seed it if empty. */
  private async hydrate(): Promise<void> {
    if (this.practice && loadPersisted(`${this.eventId}:practice`)) { this.hydrated = true; return; }
    try {
      const res = await fetch(this.stateUrl());
      if (!res.ok) return;
      const data = (await res.json()) as EventState & { empty?: boolean };
      // We now have a definitive answer from the system of record — from here on
      // it's safe to persist. Until this point, our state is only the offline
      // cache or a synthetic fallback (empty / sample); PUTting that would
      // clobber a freshly-seeded server before we ever read it.
      this.hydrated = true;
      if (data && !data.empty && typeof data.version === 'number') {
        // The durable DB is the system of record. A higher localStorage version
        // can be stale if another browser has since accepted portal data.
        this.state = { ...data, eventId: this.eventId };
        this.serverVersion = data.version;
        this.dirty = false;
        this.undoStack = [];
        this.redoStack = [];
        this.persist();
        this.emit();
      } else {
        this.state = { ...this.state, version: Math.max(2, this.state.version) };
        this.persistToServer(); // empty DB — seed it from our state
      }
    } catch {
      /* relay offline → localStorage-only for this session */
    }
  }

  /** Debounced full-snapshot PUT to the durable store. */
  private persistToServer(): void {
    if (this.practice) return;
    // Never write back before we've read the durable store — otherwise a fresh
    // tab's fallback state races hydrate() and wipes seeded data.
    if (!this.hydrated) return;
    this.dirty = true;
    if (this.serverTimer) clearTimeout(this.serverTimer);
    this.serverTimer = setTimeout(() => {
      this.serverTimer = null;
      if (this.writing) { this.persistToServer(); return; }
      this.writing = true;
      const sentVersion = this.state.version;
      try {
        // Attach the auth bearer so the write passes server-side enforcement
        // (AUTHZ_ENFORCE). Read localStorage directly to avoid an import cycle
        // with lib/auth (which pulls in eventData/*).
        const headers: Record<string, string> = { 'Content-Type': 'application/json', 'If-Match': String(this.serverVersion) };
        try {
          const tok = localStorage.getItem('rw-auth-token');
          if (tok) headers.Authorization = `Bearer ${tok}`;
        } catch {
          /* no storage */
        }
        void fetch(this.stateUrl(), {
          method: 'PUT',
          headers,
          body: JSON.stringify(this.state),
        }).then((res) => {
          this.writing = false;
          if (res.ok) this.serverVersion = sentVersion;
          if (res.ok && this.state.version === sentVersion) this.dirty = false;
          this.saveError = res.ok ? null : `Changes were not saved (${res.status}). Check your connection and event permissions.`;
          this.emit();
          if ([401, 403, 409, 428].includes(res.status)) {
            try { localStorage.setItem(`${storageKeyFor(this.eventId)}:unsaved`, JSON.stringify(this.state)); } catch { /* best effort */ }
            if (this.serverTimer) clearTimeout(this.serverTimer);
            this.saveError = res.status === 409 ? 'Another operator changed this event. Latest data restored; please reapply your last action. An unsaved copy is retained in this browser.' : `Changes rejected (${res.status}). Latest data restored; check your event role or refresh the page.`;
            void this.hydrate();
          } else if (res.ok && this.dirty) this.persistToServer();
        }).catch(() => {
          this.writing = false;
          this.saveError = 'Changes are local only. The server could not be reached.';
          this.emit();
        });
      } catch {
        /* offline — localStorage + bus still hold the state */
      }
    }, 400);
  }

  // ---- reads -------------------------------------------------------------

  get(): EventState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- writes ------------------------------------------------------------

  /**
   * Apply a mutation. The mutator receives a deep-ish working copy it may edit
   * freely (or return a new state). Bumps the version, persists, notifies and
   * broadcasts. Keep mutations small and synchronous.
   */
  update(mutator: (draft: EventState) => EventState | void, opts: { persistServer?: boolean } = {}): void {
    const draft: EventState = structuredClone(this.state);
    const result = mutator(draft) ?? draft;
    if (JSON.stringify(result) === JSON.stringify(this.state)) return;
    if (!this.historyPending) {
      this.undoStack.push(structuredClone(this.state));
      if (this.undoStack.length > 30) this.undoStack.shift();
      this.redoStack = [];
      this.historyPending = true;
      queueMicrotask(() => { this.historyPending = false; this.emit(); });
    }
    result.version = this.state.version + 1;
    this.state = result;
    this.persist();
    this.emit();
    this.broadcast();
    if (opts.persistServer !== false) this.persistToServer();
  }

  /** Replace the whole state (import / reset). */
  replace(next: EventState): void {
    this.state = { ...next, version: this.state.version + 1 };
    this.persist();
    this.emit();
    this.broadcast();
    this.persistToServer();
  }

  get canUndo(): boolean { return this.undoStack.length > 0 && !this.historyPending; }
  get canRedo(): boolean { return this.redoStack.length > 0 && !this.historyPending; }

  undo(): void { this.restoreHistory(this.undoStack, this.redoStack, 'undo'); }
  redo(): void { this.restoreHistory(this.redoStack, this.undoStack, 'redo'); }

  resetPractice(): void {
    if (!this.practice) throw new Error('Reset is available only in a practice copy');
    this.update((s) => {
      s.assignments = []; s.flights = []; s.salvoPlan = { number: 1 };
      for (const p of s.pads) { p.status = 'open'; p.currentAssignmentId = undefined; p.currentTeamId = undefined; p.currentRocketId = undefined; }
      for (const r of s.rockets) for (const u of r.radios ?? []) { u.assignedAt = undefined; u.assignedMhz = undefined; u.assignedSlotId = undefined; u.surrenderedAt = undefined; }
    });
  }

  private restoreHistory(from: EventState[], to: EventState[], action: string): void {
    if (this.historyPending) return;
    const next = from.pop();
    if (!next) return;
    to.push(structuredClone(this.state));
    next.audit = [{ id: uid(), at: nowISO(), actor: 'operator', action: `history.${action}` }, ...this.state.audit].slice(0, 500);
    this.replace(next);
  }

  // ---- internals ---------------------------------------------------------

  private emit(): void {
    this.state = { ...this.state };
    for (const l of this.listeners) l(this.state);
  }

  private broadcast(): void {
    // Operational changes propagate after persistence via refreshRemote().
  }

  private async refreshRemote(): Promise<void> {
    if (!this.hydrated || this.writing || this.dirty || this.polling) return;
    this.polling = true;
    try {
      const res = await fetch(this.stateUrl(), { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json() as EventState;
      if (this.writing || this.dirty || data.eventId !== this.eventId || !(data.version > this.state.version)) return;
      this.state = data; this.undoStack = []; this.redoStack = [];
      this.serverVersion = data.version;
      this.persist(); this.emit();
    } catch { /* Next poll retries without changing the last confirmed state. */ }
    finally { this.polling = false; }
  }

  private persist(): void {
    // debounce writes — rapid edits (dragging a slider) shouldn't thrash storage
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(storageKeyFor(this.practice ? `${this.eventId}:practice` : this.eventId), JSON.stringify(this.state));
      } catch {
        /* quota / private mode — in-memory state still works for the session */
      }
    }, 120);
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
