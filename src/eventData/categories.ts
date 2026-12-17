/**
 * Competition categories. The nine IREC categories come from the scoring scheme
 * so the category list and its apogee targets have a single source of truth.
 * Category switching is downgrade-only and requires approval (§2.0); the category
 * locks once the Technical Report checkpoint is submitted.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { IREC2026_CATEGORIES, type CategoryDef } from '../scoring/irec2026';
import type { Rocket } from './types';

const store = () => getEventStore();

export const CATEGORIES: CategoryDef[] = IREC2026_CATEGORIES;

export function categoryLabel(id?: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id ?? '—';
}

/**
 * Compact category code for dense launch-ops UI (e.g. "30K SRAD·S") where the
 * full label ("30,000 ft — SRAD solid") is far too long. Jim scans the list for
 * two-stage / SRAD teams, so the altitude + type must read at a glance.
 */
const CATEGORY_SHORT: Record<string, string> = {
  '10k-cots': '10K COTS',
  '30k-cots': '30K COTS',
  '10k-srad-solid': '10K SRAD·S',
  '30k-srad-solid': '30K SRAD·S',
  '10k-srad-hybrid': '10K SRAD·H',
  '30k-srad-hybrid': '30K SRAD·H',
  '30k-twostage': '30K 2-STG',
  '45k-twostage': '45K 2-STG',
  demo: 'DEMO',
};

export function categoryShort(id?: string): string {
  if (!id) return '—';
  return CATEGORY_SHORT[id] ?? categoryLabel(id);
}

export function apogeeTargetForCategory(id?: string): number | null {
  return CATEGORIES.find((c) => c.id === id)?.targetFt ?? null;
}

/** Rank used to enforce downgrade-only switching (lower target ⇒ lower rank). */
function categoryRank(id?: string): number {
  const t = apogeeTargetForCategory(id);
  return t == null ? -1 : t;
}

/** Best-guess category from a rocket's propulsion + altitude (a starting point). */
export function guessCategory(rocket?: Rocket): string | undefined {
  if (!rocket) return undefined;
  if (/[2-9]\s*[- ]?stage/i.test(rocket.staging ?? '') || (rocket.ork?.rocket.stageCount ?? 1) > 1) return (rocket.expectedAltitudeFt ?? 0) > 35000 ? '45k-twostage' : '30k-twostage';
  const prop = (rocket.propulsionType ?? rocket.motorType ?? '').toLowerCase();
  const srad = (rocket.cotsOrSrad ?? '').toLowerCase().includes('srad');
  const ft = rocket.expectedAltitudeFt ?? 0;
  const high = ft >= 20000;
  if (!srad) return high ? '30k-cots' : '10k-cots';
  if (prop.includes('hybrid') || prop.includes('liquid')) return high ? '30k-srad-hybrid' : '10k-srad-hybrid';
  return high ? '30k-srad-solid' : '10k-srad-solid';
}

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

export const CategoryService = {
  /** Set a team's category. Enforces downgrade-only + the category lock. */
  set(teamId: string, category: string, opts: { force?: boolean } = {}): { ok: boolean; error?: string } {
    const s = store().get();
    const team = s.teams.find((t) => t.id === teamId);
    if (!team) return { ok: false, error: 'team not found' };
    if (!CATEGORIES.some((c) => c.id === category)) return { ok: false, error: 'unknown category' };
    if (team.categoryLocked && !opts.force) return { ok: false, error: 'category is locked (Technical Report submitted)' };
    if (!opts.force && team.category && categoryRank(category) > categoryRank(team.category)) {
      return { ok: false, error: 'category switches are downgrade-only' };
    }
    store().update((st) => {
      const t = st.teams.find((x) => x.id === teamId);
      if (t) Object.assign(t, { category, updatedAt: nowISO() });
    });
    audit('team.category', `${team.teamName} → ${categoryLabel(category)}`);
    return { ok: true };
  },

  lock(teamId: string): void {
    store().update((st) => {
      const t = st.teams.find((x) => x.id === teamId);
      if (t) Object.assign(t, { categoryLocked: true, updatedAt: nowISO() });
    });
    audit('team.categoryLock', teamId);
  },
};
