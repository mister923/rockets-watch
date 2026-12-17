/**
 * Competition categories. The nine IREC categories come from the scoring scheme
 * so the category list and its apogee targets have a single source of truth.
 * Category switching is downgrade-only and requires approval (§2.0); the category
 * locks once the Technical Report checkpoint is submitted.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { IREC2026_CATEGORIES, type CategoryDef } from '../scoring/irec2026';
import { OPS_CATEGORIES, teamCategory, teamOpsCategory } from './opsCategory';
import type { Rocket, Team } from './types';

export { OPS_CATEGORIES, guessCategory, teamCategory, teamOpsCategory } from './opsCategory';

const store = () => getEventStore();

export const CATEGORIES: CategoryDef[] = IREC2026_CATEGORIES;

export function categoryLabel(id?: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id ?? '—';
}

/** Compact label for dense launch-ops UI, e.g. "30K SRAD - S" or "10K COTS (h)". */
export function teamCategoryShort(team?: Team, rocket?: Rocket): string {
  return teamOpsCategory(team, rocket)?.label ?? 'NO CATEGORY';
}

/** Full competition-category label for a team, resolved the same way everywhere. */
export function teamCategoryLabel(team?: Team, rocket?: Rocket): string {
  return categoryLabel(teamCategory(team, rocket));
}

export function apogeeTargetForCategory(id?: string): number | null {
  return CATEGORIES.find((c) => c.id === id)?.targetFt ?? null;
}

/** Rank used to enforce downgrade-only switching (lower target ⇒ lower rank). */
function categoryRank(id?: string): number {
  const t = apogeeTargetForCategory(id);
  return t == null ? -1 : t;
}

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

export const CategoryService = {
  /** Set the operational category (competition category + motor split) from a picker key. */
  setOps(teamId: string, key: string): { ok: boolean; error?: string } {
    const next = OPS_CATEGORIES.find((c) => c.key === key);
    if (!next) return { ok: false, error: 'unknown category' };
    const result = this.set(teamId, next.category, { force: true });
    if (result.ok) {
      store().update((st) => {
        const t = st.teams.find((x) => x.id === teamId);
        if (t) t.motorSubtype = next.motor;
      });
    }
    return result;
  },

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
