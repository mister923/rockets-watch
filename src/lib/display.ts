/** How stored values read on screen. Shared by every tool page. */
import { CATEGORIES, categoryLabel, guessCategory } from '../eventData/categories';
import type { EventState, Rocket, Team } from '../eventData/types';

/** 'on_deck' → 'On deck' */
export function statusText(value?: string): string {
  if (!value) return '—';
  const words = value.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * When something happened. Older records hold a bare clock time ("09:30"), which
 * is shown as it was typed.
 */
export function whenText(value?: string, withSeconds = false): string {
  if (!value) return '—';
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  return at.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) });
}

/** The team's competition category, worked out from its rocket when the stored one ("Solid") is not a real category. */
export function teamCategoryId(team?: Team, rocket?: Rocket): string | undefined {
  return CATEGORIES.some((c) => c.id === team?.category) ? team?.category : guessCategory(rocket);
}

export function teamCategoryText(team?: Team, rocket?: Rocket): string {
  const id = teamCategoryId(team, rocket);
  return id ? categoryLabel(id) : '—';
}

/** Swap record ids in an audit line ("pad-C3 ← team-59") for the names people use. */
export function nameRecords(state: EventState, text?: string): string {
  if (!text) return '';
  const names = new Map<string, string>();
  for (const t of state.teams) names.set(t.id, `#${t.teamNumber} ${t.teamName}`);
  for (const p of state.pads) names.set(p.id, `Pad ${p.label}`);
  for (const r of state.rockets) names.set(r.id, r.rocketName);
  const teamName = (id?: string) => (id ? names.get(id) : undefined);
  for (const a of state.assignments) names.set(a.id, teamName(a.teamId) ?? a.id);
  for (const f of state.flights) names.set(f.id, `${teamName(f.teamId) ?? 'Unknown team'} flight`);
  return text.replace(/[A-Za-z]+-[\w-]+/g, (id) => names.get(id) ?? id);
}
