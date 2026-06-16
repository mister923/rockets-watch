import { useSyncExternalStore } from 'react';
import { getEventStore } from './EventStore';
import type { EventState } from './types';

/**
 * Subscribe a component to the whole event state. Re-renders on any change
 * (local edit or synced from another tab/process). Derive what you need with
 * selectors — the store is small enough that whole-state subscription is fine.
 */
export function useEventState(): EventState {
  const store = getEventStore();
  return useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.get(),
    () => store.get(),
  );
}

/** Convenience selector hook. */
export function useEventSelector<T>(selector: (s: EventState) => T): T {
  const state = useEventState();
  return selector(state);
}
