/**
 * Which launch-day route each type of rocket follows. An event administrator
 * sets it in Competition Management; anything not set uses the standard route in
 * OPS_CATEGORIES. Stored on the event's launch pipeline, which only event
 * administrators may write, so no extra permission is involved.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { standardOpsPipeline } from './seeds';
import { OPS_CATEGORIES, ROUTES } from './opsCategory';
import type { PadGroup } from './types';

export const RoutingService = {
  /** Set one type's route; undefined returns it to the standard one. */
  set(key: string, route?: PadGroup): void {
    const type = OPS_CATEGORIES.find((c) => c.key === key);
    if (!type || (route && !ROUTES.some((r) => r.group === route))) throw new Error('Unknown rocket type or route');
    getEventStore().update((s) => {
      s.opsPipelines ??= [];
      if (!s.opsPipelines.length) s.opsPipelines.push(standardOpsPipeline(s.eventId));
      const pipeline = s.opsPipelines[0];
      const routes = { ...pipeline.routes };
      if (route && route !== type.group) routes[key] = route; else delete routes[key];
      pipeline.routes = routes;
      s.audit.unshift({ id: newId(), at: nowISO(), actor: 'admin', action: 'routing.set', detail: `${type.label} → ${route ?? 'standard'}` });
    });
  },

  reset(): void {
    getEventStore().update((s) => {
      if (s.opsPipelines?.[0]) s.opsPipelines[0].routes = {};
      s.audit.unshift({ id: newId(), at: nowISO(), actor: 'admin', action: 'routing.reset' });
    });
  },
};
