/**
 * One place to map every status string (pad / assignment / flight / range) to a
 * label + colour tone, so chips and badges read consistently across templates.
 */

export type StatusTone = 'live' | 'ready' | 'hold' | 'warn' | 'danger' | 'done' | 'idle' | 'go';

export interface StatusStyle {
  label: string;
  tone: StatusTone;
}

const MAP: Record<string, StatusStyle> = {
  // pad
  open: { label: 'OPEN', tone: 'idle' },
  assigned: { label: 'ASSIGNED', tone: 'go' },
  loading: { label: 'LOADING', tone: 'warn' },
  ready: { label: 'READY', tone: 'ready' },
  hold: { label: 'HOLD', tone: 'hold' },
  launched: { label: 'LAUNCHED', tone: 'live' },
  scrubbed: { label: 'SCRUBBED', tone: 'danger' },
  // assignment
  waiting: { label: 'WAITING', tone: 'idle' },
  queued: { label: 'QUEUED', tone: 'go' },
  on_deck: { label: 'ON DECK', tone: 'ready' },
  assigned_to_pad: { label: 'AT PAD', tone: 'go' },
  complete: { label: 'COMPLETE', tone: 'done' },
  // flight
  pending: { label: 'PENDING', tone: 'idle' },
  recovered: { label: 'RECOVERED', tone: 'done' },
  failed: { label: 'DNF', tone: 'danger' },
  // recovery
  in_progress: { label: 'RECOVERY IN PROGRESS', tone: 'warn' },
  awaiting_data: { label: 'AWAITING ALTITUDE DATA', tone: 'hold' },
  not_recovered: { label: 'NOT RECOVERED', tone: 'danger' },
  // range
  range_open: { label: 'RANGE OPEN', tone: 'go' },
  range_hold: { label: 'RANGE HOLD', tone: 'hold' },
  loading_pad: { label: 'LOADING PAD', tone: 'warn' },
  recovery: { label: 'RECOVERY IN PROGRESS', tone: 'warn' },
  wind_check: { label: 'WIND CHECK', tone: 'hold' },
  weather_hold: { label: 'WEATHER HOLD', tone: 'danger' },
  next_launch: { label: 'NEXT LAUNCH', tone: 'ready' },
  lunch_break: { label: 'BREAK', tone: 'idle' },
  awards_soon: { label: 'AWARDS SOON', tone: 'live' },
};

export function statusStyle(status?: string): StatusStyle {
  if (!status) return { label: 'TBD', tone: 'idle' };
  return MAP[status] ?? { label: status.replace(/_/g, ' ').toUpperCase(), tone: 'idle' };
}

/** CSS colour for a tone (foreground/glow). Background uses color-mix in CSS. */
export const TONE_COLOR: Record<StatusTone, string> = {
  live: '#ff3b30',
  ready: '#21d07a',
  go: '#36b3ff',
  hold: '#ffb020',
  warn: '#ff8a3d',
  danger: '#ff4d4d',
  done: '#6ce5b0',
  idle: '#7e8aa3',
};
