import type { EventState } from './types';
import { makeSampleEventState } from './sampleData';
import { getCueBus } from '../cue/CueBus';

/**
 * Local-first reactive store for the whole competition state.
 *
 * - Canonical state lives in memory, persisted to localStorage on every change.
 * - Cross-tab / cross-process sync rides the existing cue bus (BroadcastChannel
 *   + WebSocket relay) via EVENT_STATE_SYNC / EVENT_STATE_REQUEST messages, so
 *   the /input tool, /controller and any operator all converge on one state.
 * - Last-writer-wins by a monotonic `version` counter. Good enough for a single
 *   production laptop; swap this class for a real DB client later without
 *   touching any UI (everything reads through services + useEventState).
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
  private state: EventState;
  private listeners = new Set<StoreListener>();
  private readonly clientId = uid();
  private readonly eventId: string;
  private bus = getCueBus();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private serverTimer: ReturnType<typeof setTimeout> | null = null;
  /** True once hydrate() has read the durable store — gates all server writes. */
  private hydrated = false;

  constructor(eventId: string = resolveActiveEventId()) {
    this.eventId = eventId;
    const seed = loadPersisted(eventId) ?? (eventId === DEFAULT_EVENT_ID ? makeSampleEventState() : emptyEventState(eventId));
    this.state = { ...seed, eventId };

    this.bus.subscribe((msg) => {
      if (msg.type === 'EVENT_STATE_SYNC') {
        if (msg.payload.origin === this.clientId) return;
        // Load-bearing guard: never accept another event's state off the shared
        // bus — per-event version counters aren't comparable across events.
        if (msg.payload.eventId !== this.eventId) return;
        const incoming = msg.payload.state;
        if (incoming.version >= this.state.version) {
          this.state = incoming;
          this.persist();
          this.emit();
        }
      } else if (msg.type === 'EVENT_STATE_REQUEST') {
        if (msg.payload.origin === this.clientId) return;
        if (msg.payload.eventId !== this.eventId) return;
        // a peer just joined — share what we have so they converge
        this.broadcast();
      }
    });

    // ask the network for anything fresher than our persisted snapshot
    this.bus.send({ type: 'EVENT_STATE_REQUEST', payload: { origin: this.clientId, eventId: this.eventId } });
    // ...then publish our own snapshot so late joiners (a fresh overlay, the
    // relay's /api/state cache, the Companion module) converge even if no peer
    // is around to answer the request.
    setTimeout(() => this.broadcast(), 600);

    // hydrate from the durable SQLite store (the system of record); localStorage
    // is now just an offline cache for instant first paint.
    void this.hydrate();
  }

  private stateUrl(): string {
    return `${apiBase()}/api/db/state?event=${encodeURIComponent(this.eventId)}`;
  }

  /** Pull the durable snapshot from the relay DB; seed it if empty. */
  private async hydrate(): Promise<void> {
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
        this.persist();
        this.emit();
      } else {
        this.persistToServer(); // empty DB — seed it from our state
      }
    } catch {
      /* relay offline → localStorage-only for this session */
    }
  }

  /** Debounced full-snapshot PUT to the durable store. */
  private persistToServer(): void {
    // Never write back before we've read the durable store — otherwise a fresh
    // tab's fallback state races hydrate() and wipes seeded data.
    if (!this.hydrated) return;
    if (this.serverTimer) clearTimeout(this.serverTimer);
    this.serverTimer = setTimeout(() => {
      try {
        // Attach the auth bearer so the write passes server-side enforcement
        // (AUTHZ_ENFORCE). Read localStorage directly to avoid an import cycle
        // with lib/auth (which pulls in eventData/*).
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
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
          if (res.status === 409) void this.hydrate();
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

  // ---- internals ---------------------------------------------------------

  private emit(): void {
    for (const l of this.listeners) l(this.state);
  }

  private broadcast(): void {
    this.bus.send({
      type: 'EVENT_STATE_SYNC',
      payload: { state: this.state, origin: this.clientId, eventId: this.eventId },
    });
  }

  private persist(): void {
    // debounce writes — rapid edits (dragging a slider) shouldn't thrash storage
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(storageKeyFor(this.eventId), JSON.stringify(this.state));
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
