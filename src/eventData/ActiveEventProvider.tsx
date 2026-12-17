import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Event } from './types';
import { DEFAULT_EVENT_ID, resolveActiveEventId, nowISO, newId } from './EventStore';
import { readToken } from './sync/storage';

/**
 * Owns the currently-active event for multi-event support. The active event is
 * persisted to localStorage and drives which EventState the store hydrates. To
 * keep the local-first store (one aggregate, one version counter, one cue-bus
 * scope) simple and correct, switching events reloads the app rather than
 * hot-swapping the singleton store — an infrequent operator action.
 */

const ACTIVE_EVENT_KEY = 'rocket-active-event';

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

interface ActiveEventContextValue {
  activeEventId: string;
  events: Event[];
  loading: boolean;
  setActiveEvent: (eventId: string) => void;
  createEvent: (input: { name: string; slug?: string; status?: Event['status']; preset?: string | null }) => Promise<Event | null>;
  refresh: () => Promise<void>;
}

const ActiveEventContext = createContext<ActiveEventContextValue | null>(null);

export function ActiveEventProvider({ children }: { children: ReactNode }) {
  const [activeEventId] = useState(() => resolveActiveEventId());
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const token = readToken();
      const res = await fetch(`${apiBase()}/api/db/events`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) return;
      const rows = (await res.json()) as Event[];
      if (Array.isArray(rows)) setEvents(rows);
    } catch {
      /* relay offline — selector shows just the active event */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setActiveEvent = useCallback(
    (eventId: string) => {
      if (eventId === activeEventId) return;
      try {
        localStorage.setItem(ACTIVE_EVENT_KEY, eventId);
      } catch {
        /* ignore storage errors — the reload below still carries ?event */
      }
      const url = new URL(window.location.href);
      url.searchParams.set('event', eventId);
      window.location.href = url.toString();
    },
    [activeEventId],
  );

  const createEvent = useCallback(
    async ({ name, slug, status = 'draft', preset }: { name: string; slug?: string; status?: Event['status']; preset?: string | null }): Promise<Event | null> => {
      const id = (slug || name)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || newId();
      const evt: Event = {
        id,
        slug: id,
        name: name.trim() || id,
        status,
        createdAt: nowISO(),
        updatedAt: nowISO(),
      };
      try {
        const res = await fetch(`${apiBase()}/api/db/events?event=${encodeURIComponent(activeEventId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('rw-auth-token') ?? ''}` },
          body: JSON.stringify(evt),
        });
        if (!res.ok) return null;
        // Seed the new (blank) event from a preset so it isn't empty. Default to
        // the IREC preset; pass preset:null to skip. Dynamic import avoids a
        // static import cycle (presets → services → auth → ActiveEventProvider).
        if (preset !== null) {
          try {
            const { getPreset, DEFAULT_PRESET_ID, PresetService } = await import('./presets');
            const p = getPreset(preset ?? DEFAULT_PRESET_ID);
            if (p) await PresetService.applyToEvent(id, p, 'fill-empty');
          } catch {
            /* preset seeding is best-effort */
          }
        }
        await refresh();
        return evt;
      } catch {
        return null;
      }
    },
    [refresh],
  );

  return (
    <ActiveEventContext.Provider value={{ activeEventId, events, loading, setActiveEvent, createEvent, refresh }}>
      {children}
    </ActiveEventContext.Provider>
  );
}

export function useActiveEvent(): ActiveEventContextValue {
  const ctx = useContext(ActiveEventContext);
  if (!ctx) {
    // Safe fallback if a surface renders outside the provider (e.g. /overlay).
    return {
      activeEventId: DEFAULT_EVENT_ID,
      events: [],
      loading: false,
      setActiveEvent: () => {},
      createEvent: async () => null,
      refresh: async () => {},
    };
  }
  return ctx;
}
