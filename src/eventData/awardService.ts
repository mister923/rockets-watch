/**
 * Standings selectors + Award / Session services (Phase 7). Standings are derived
 * purely from the scoring engine's per-team results (TeamScore.computed), so awards
 * and graphics share one source of truth.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { IREC2026_CATEGORIES } from '../scoring/irec2026';
import type { Award, AwardKind, EventState, Session, SessionSlot, Team, TeamScore } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string) {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor: 'admin', action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

export interface Standing {
  team?: Team;
  ts: TeamScore;
  score: number;
  eligible: boolean;
  dq: boolean;
}

export function standings(state: EventState, category?: string): Standing[] {
  return (state.teamScores ?? [])
    .filter((ts) => ts.computed && (!category || ts.category === category))
    .map((ts) => ({
      ts,
      team: state.teams.find((t) => t.id === ts.teamId),
      score: ts.computed!.finalScore,
      eligible: ts.computed!.eligibility.categoryPlacementEligible,
      dq: ts.computed!.disqualified,
    }))
    .sort((a, b) => b.score - a.score);
}

export function categoryWinners(state: EventState): Record<string, Standing[]> {
  const out: Record<string, Standing[]> = {};
  for (const cat of IREC2026_CATEGORIES) {
    out[cat.id] = standings(state, cat.id).filter((s) => s.eligible).slice(0, 3);
  }
  return out;
}

export function overallWinner(state: EventState): Standing | undefined {
  const firsts = Object.values(categoryWinners(state))
    .map((list) => list[0])
    .filter(Boolean) as Standing[];
  return firsts.sort((a, b) => b.score - a.score)[0];
}

export function barrowmanRanking(state: EventState): Standing[] {
  return (state.teamScores ?? [])
    .filter((ts) => ts.computed?.awards.barrowman.percentError != null)
    .map((ts) => ({ ts, team: state.teams.find((t) => t.id === ts.teamId), score: ts.computed!.awards.barrowman.percentError!, eligible: true, dq: ts.computed!.disqualified }))
    .sort((a, b) => a.score - b.score);
}

function technicalAchievement(state: EventState, key: 'furfaro' | 'moore' | 'hoult'): Standing | undefined {
  return (state.teamScores ?? [])
    .filter((ts) => ts.computed?.awards.technicalAchievement)
    .map((ts) => ({ ts, team: state.teams.find((t) => t.id === ts.teamId), score: ts.computed!.awards.technicalAchievement!.breakdown[key] ?? 0, eligible: true, dq: false }))
    .sort((a, b) => b.score - a.score)[0];
}

// ---------------------------------------------------------------------------
// Awards
// ---------------------------------------------------------------------------

const AWARD_NAMES: Record<AwardKind, string> = {
  categoryPlace: 'Category Place',
  overallWinner: 'Overall Winner (New Horizons)',
  furfaro: 'Jim Furfaro Award for Technical Excellence',
  moore: 'Dr. Gil Moore Award for Innovation',
  hoult: 'Charles Hoult Award for Modeling & Simulation',
  barrowman: 'James Barrowman Award for Flight Dynamics',
  sportsmanship: 'Team Sportsmanship Award',
  teamSpirit: 'Nancy Squires Team Spirit Award',
  videoChallenge: 'Team Video Challenge Award',
  liveVideoChallenge: 'Live Rocket Video Challenge Award',
};

export const AwardService = {
  list(): Award[] {
    return [...(store().get().awards ?? [])].sort((a, b) => a.order - b.order);
  },
  create(kind: AwardKind, patch: Partial<Award> = {}): Award {
    const s = store().get();
    const award: Award = {
      id: `award-${newId()}`,
      eventId: s.eventId,
      kind,
      name: patch.name ?? AWARD_NAMES[kind],
      categoryId: patch.categoryId,
      place: patch.place,
      winnerTeamId: patch.winnerTeamId,
      runnerUpTeamIds: patch.runnerUpTeamIds,
      order: patch.order ?? (s.awards?.length ?? 0) + 1,
      status: patch.status ?? 'draft',
      notes: patch.notes,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((st) => {
      (st.awards ??= []).push(award);
    });
    return award;
  },
  update(id: string, patch: Partial<Award>): void {
    store().update((s) => {
      const a = (s.awards ??= []).find((x) => x.id === id);
      if (a) Object.assign(a, patch, { updatedAt: nowISO() });
    });
  },
  remove(id: string): void {
    store().update((s) => {
      s.awards = (s.awards ?? []).filter((x) => x.id !== id);
    });
  },
  /** Rebuild the score-derived awards (category places, overall, barrowman, tech
   *  achievement) as draft rows, preserving manually-created conduct/video awards. */
  computeStandings(): void {
    const state = store().get();
    const manual: AwardKind[] = ['sportsmanship', 'teamSpirit', 'videoChallenge', 'liveVideoChallenge'];
    const preserved = (state.awards ?? []).filter((a) => manual.includes(a.kind));
    const generated: Award[] = [];
    let order = 1;
    const mk = (kind: AwardKind, patch: Partial<Award>) =>
      generated.push({ id: ['award', kind, patch.categoryId, patch.place].filter(Boolean).join('-'), eventId: state.eventId, kind, name: AWARD_NAMES[kind], order: order++, status: 'draft', createdAt: nowISO(), updatedAt: nowISO(), ...patch });

    const winners = categoryWinners(state);
    for (const cat of IREC2026_CATEGORIES) {
      winners[cat.id]?.forEach((st, i) => mk('categoryPlace', { categoryId: cat.id, place: i + 1, winnerTeamId: st.team?.id, name: `${cat.label} — Place ${i + 1}` }));
    }
    const overall = overallWinner(state);
    if (overall) mk('overallWinner', { winnerTeamId: overall.team?.id });
    const barrow = barrowmanRanking(state)[0];
    if (barrow) mk('barrowman', { winnerTeamId: barrow.team?.id });
    for (const key of ['furfaro', 'moore', 'hoult'] as const) {
      const w = technicalAchievement(state, key);
      if (w && w.score > 0) mk(key, { winnerTeamId: w.team?.id });
    }

    store().update((s) => {
      s.awards = [...generated, ...preserved];
    });
    audit('awards.computeStandings', `${generated.length} awards`);
  },
};

// ---------------------------------------------------------------------------
// Sessions (poster / podium)
// ---------------------------------------------------------------------------

export const SessionService = {
  list(): Session[] {
    return store().get().sessions ?? [];
  },
  slotsFor(sessionId: string): SessionSlot[] {
    return (store().get().sessionSlots ?? []).filter((x) => x.sessionId === sessionId);
  },
  create(kind: Session['kind'], name: string): Session {
    const s = store().get();
    const session: Session = {
      id: `sess-${newId()}`,
      eventId: s.eventId,
      kind,
      name,
      rubricId: kind === 'podium' ? (s.rubrics ?? []).find((r) => r.component === 'podium')?.id : undefined,
      selectedTeamIds: [],
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((st) => {
      (st.sessions ??= []).push(session);
    });
    return session;
  },
  toggleTeam(sessionId: string, teamId: string): void {
    store().update((s) => {
      const sess = (s.sessions ??= []).find((x) => x.id === sessionId);
      if (!sess) return;
      const set = new Set(sess.selectedTeamIds ?? []);
      if (set.has(teamId)) set.delete(teamId);
      else set.add(teamId);
      sess.selectedTeamIds = [...set];
      sess.updatedAt = nowISO();
    });
  },
  addSlot(sessionId: string, teamId: string, patch: Partial<SessionSlot> = {}): void {
    const s = store().get();
    const slot: SessionSlot = {
      id: `slot-${newId()}`,
      eventId: s.eventId,
      sessionId,
      teamId,
      time: patch.time,
      table: patch.table,
      room: patch.room,
      presenter: patch.presenter,
      status: patch.status ?? 'scheduled',
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((st) => {
      (st.sessionSlots ??= []).push(slot);
    });
  },
  removeSlot(id: string): void {
    store().update((s) => {
      s.sessionSlots = (s.sessionSlots ?? []).filter((x) => x.id !== id);
    });
  },
};
