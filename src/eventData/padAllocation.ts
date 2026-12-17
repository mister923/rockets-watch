/**
 * Pad-bank allocation is FIXED by rocket type (solids/hybrids/multistage); the
 * pad manager only picks which open pad within the fixed bank. Plus the
 * post-flight recovery countdown.
 */
import { padGroupForTeam } from './opsCategory';
import type { EventState, Flight, LaunchPad, PadGroup, Rocket } from './types';

export { padGroupForTeam } from './opsCategory';

/** Standard route for a raw category id, with no event settings (seeding scripts). Use padGroupForTeam in the app. */
export function padGroupForRocket(rocket?: Rocket, category?: string): PadGroup {
  return padGroupForTeam({}, { category }, rocket);
}

/**
 * Can a rocket be put on this pad now? Occupancy decides, not `status`: a launch
 * leaves status 'launched' behind, and treating that as "busy" locked empty pads
 * (MS1) out of both assignment and the out-of-service switch.
 */
export function padIsFree(pad: LaunchPad): boolean {
  return !pad.outOfService && !padIsOccupied(pad);
}

export function padIsOccupied(pad: LaunchPad): boolean {
  return !!pad.currentTeamId && pad.status !== 'launched';
}

export function eligiblePads(state: EventState, teamId: string): LaunchPad[] {
  const group = padGroupForTeam(state, state.teams.find((t) => t.id === teamId), state.rockets.find((r) => r.teamId === teamId));
  return state.pads.filter((p) => p.group === group && padIsFree(p));
}

export interface RecoveryClock {
  deadline: string | null;
  remainingMs: number;
  expired: boolean;
}

export function recoveryClock(flight?: Flight, nowMs: number = Date.now()): RecoveryClock {
  if (!flight?.recoveryDeadline) return { deadline: null, remainingMs: 0, expired: false };
  const remainingMs = new Date(flight.recoveryDeadline).getTime() - nowMs;
  return { deadline: flight.recoveryDeadline, remainingMs, expired: remainingMs <= 0 };
}
