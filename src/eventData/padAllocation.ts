/**
 * Pad-bank allocation is FIXED by rocket type (solids/hybrids/multistage); the
 * pad manager only picks which open pad within the fixed bank. Plus the
 * post-flight recovery countdown.
 */
import type { EventState, Flight, LaunchPad, PadGroup, Rocket } from './types';

export function padGroupForRocket(rocket?: Rocket, category?: string): PadGroup {
  if (category?.includes('twostage')) return 'multistage';
  if (category?.includes('hybrid')) return 'hybrid';
  if (category && category !== 'demo') return 'solid';
  const staged = /[2-9]\s*stage/i.test(rocket?.staging ?? '') || (rocket?.ork?.rocket?.stageCount ?? 1) > 1;
  if (staged) return 'multistage';
  const prop = (rocket?.propulsionType ?? rocket?.motorType ?? '').toLowerCase();
  return prop.includes('hybrid') || prop.includes('liquid') ? 'hybrid' : 'solid';
}

export function eligiblePads(state: EventState, teamId: string): LaunchPad[] {
  const rocket = state.rockets.find((r) => r.teamId === teamId);
  const group = padGroupForRocket(rocket, state.teams.find((t) => t.id === teamId)?.category);
  return state.pads.filter((p) => p.group === group && p.status === 'open' && !p.outOfService);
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
