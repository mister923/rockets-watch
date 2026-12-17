import { getEventStore } from '../eventData/EventStore';
import type { EventState } from '../eventData/types';

export const NOT_KEPT = 'Not saved. Your account cannot make this change; ask the organizers to make it for you.';

/**
 * A change shows at once, and is taken back if the server refuses it. Wait for
 * that answer before telling a team that its change is saved.
 */
export async function wasKept(isThere: (state: EventState) => boolean): Promise<boolean> {
  for (let i = 0; i < 10; i++) {
    if (!isThere(getEventStore().get())) return false;
    await new Promise((r) => setTimeout(r, 400));
  }
  return isThere(getEventStore().get());
}
