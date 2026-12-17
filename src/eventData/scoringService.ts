/**
 * Scoring orchestration. The MATH lives in src/scoring (the auditable engine);
 * this module gathers the persisted rows (score sheets, ledger, team inputs, the
 * flight result), consolidates multi-judge sheets into per-criterion numbers,
 * feeds the engine, and writes back the broken-down result. It never does scoring
 * math itself.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { postEntity, deleteEntity } from './services';
import { getScheme, DEFAULT_SCHEME_ID } from '../scoring';
import type { LedgerInput, ScoringInput } from '../scoring/types';
import { apogeeTargetForCategory } from './categories';
import { teamCategoryId } from '../lib/display';
import type {
  JudgeAssignment,
  LedgerEntry,
  ProgressSubmission,
  ScoreLine,
  ScoreSheet,
  ScoringComponentKey,
  TeamScore,
} from './types';

const store = () => getEventStore();
const SCHEME = DEFAULT_SCHEME_ID;

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

const emptyProgress = (): ProgressSubmission[] =>
  (['entry', 'pr1', 'pr2', 'pr3'] as const).map((key) => ({ key, correctness: true, completeness: true, timeliness: true, namingCorrect: true }));

// ---------------------------------------------------------------------------
// Team score record (per-team rollup + inputs)
// ---------------------------------------------------------------------------

export const TeamScoreService = {
  get(teamId: string): TeamScore | undefined {
    return (store().get().teamScores ?? []).find((x) => x.teamId === teamId);
  },
  ensure(teamId: string): TeamScore {
    const s = store().get();
    const category = teamCategoryId(s.teams.find((t) => t.id === teamId), s.rockets.find((r) => r.teamId === teamId)) ?? '30k-cots';
    const existing = this.get(teamId);
    if (existing) {
      // Scores started while the roster held a category the scheme doesn't know
      // ("Solid") were aimed at 30,000 ft and left out of every category placing.
      if (apogeeTargetForCategory(existing.category) == null && existing.category !== category) {
        store().update((st) => {
          const ts = (st.teamScores ?? []).find((x) => x.teamId === teamId);
          if (ts) Object.assign(ts, { category, apogeeTargetFt: apogeeTargetForCategory(category) ?? undefined, updatedAt: nowISO() });
        });
        return this.get(teamId)!;
      }
      return existing;
    }
    const ts: TeamScore = {
      id: `tscore-${teamId}`,
      eventId: s.eventId,
      teamId,
      schemeId: SCHEME,
      category,
      progress: emptyProgress(),
      apogeeTargetFt: apogeeTargetForCategory(category) ?? undefined,
      dtegCompliant: true,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((st) => {
      (st.teamScores ??= []).push(ts);
    });
    return ts;
  },
  setInputs(teamId: string, patch: Partial<TeamScore>): void {
    this.ensure(teamId);
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      if (!ts) return;
      Object.assign(ts, patch, { updatedAt: nowISO() });
      if (patch.category) ts.apogeeTargetFt = apogeeTargetForCategory(patch.category) ?? ts.apogeeTargetFt;
    });
  },
  setProgress(teamId: string, key: ProgressSubmission['key'], patch: Partial<ProgressSubmission>): void {
    this.ensure(teamId);
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      const p = ts?.progress.find((x) => x.key === key);
      if (p) Object.assign(p, patch);
      if (ts) ts.updatedAt = nowISO();
    });
  },
  openInquiry(teamId: string, message: string): void {
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      if (ts) ts.inquiry = { ...(ts.inquiry ?? { status: 'none' }), status: 'open', openedAt: nowISO(), teamMessage: message };
    });
    audit('score.inquiry', teamId, 'team');
  },
  /**
   * Set (or clear, with value===undefined) a manager override for one criterion.
   * The value wins over the multi-judge mean in `consolidate()` and clears the
   * outlier flag. Pure input — the engine still does all the math on recompute.
   */
  setOverride(teamId: string, component: ScoringComponentKey, criterionId: string, value: number | undefined): void {
    this.ensure(teamId);
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      if (!ts) return;
      const overrides = (ts.overrides ??= {});
      const forComp = (overrides[component] ??= {});
      if (value == null || Number.isNaN(value)) delete forComp[criterionId];
      else forComp[criterionId] = value;
      if (Object.keys(forComp).length === 0) delete overrides[component];
      ts.updatedAt = nowISO();
    });
  },
};

// ---------------------------------------------------------------------------
// Judge assignments + score sheets
// ---------------------------------------------------------------------------

const SCORING_COMPONENTS: ScoringComponentKey[] = ['technicalReport', 'designImplementation', 'podium'];

export const JudgeAssignmentService = {
  listForJudge(judgeId: string): JudgeAssignment[] {
    return (store().get().judgeAssignments ?? []).filter((x) => x.judgeId === judgeId);
  },
  listForTeam(teamId: string, component?: ScoringComponentKey): JudgeAssignment[] {
    return (store().get().judgeAssignments ?? []).filter((x) => x.teamId === teamId && (!component || x.component === component));
  },
  isAssigned(judgeId: string, teamId: string, component: ScoringComponentKey): boolean {
    return (store().get().judgeAssignments ?? []).some((x) => x.judgeId === judgeId && x.teamId === teamId && x.component === component);
  },
  async assign(judgeId: string, teamId: string, component: ScoringComponentKey): Promise<JudgeAssignment> {
    const s = store().get();
    const existing = (s.judgeAssignments ?? []).find((x) => x.judgeId === judgeId && x.teamId === teamId && x.component === component);
    if (existing) return existing;
    const a: JudgeAssignment = { id: `ja-${newId()}`, eventId: s.eventId, judgeId, teamId, component, status: 'assigned', createdAt: nowISO(), updatedAt: nowISO() };
    await postEntity('judgeAssignments', a);
    store().update((st) => {
      (st.judgeAssignments ??= []).push(a);
    }, { persistServer: false });
    return a;
  },
  /**
   * Remove an assignment. judgeAssignments is a PRESERVE table, so we must delete
   * SERVER-SIDE FIRST — otherwise a later state-PUT preserve-merge resurrects the
   * row — then drop it from the local store without re-persisting.
   */
  async unassign(judgeId: string, teamId: string, component: ScoringComponentKey): Promise<void> {
    const row = (store().get().judgeAssignments ?? []).find((x) => x.judgeId === judgeId && x.teamId === teamId && x.component === component);
    if (!row) return;
    await deleteEntity('judgeAssignments', row.id);
    store().update((st) => {
      st.judgeAssignments = (st.judgeAssignments ?? []).filter((x) => x.id !== row.id);
    }, { persistServer: false });
  },
  async setAssignment(judgeId: string, teamId: string, component: ScoringComponentKey, on: boolean): Promise<void> {
    if (on) await this.assign(judgeId, teamId, component);
    else await this.unassign(judgeId, teamId, component);
  },
  async assignMany(judgeId: string, teamIds: string[], component: ScoringComponentKey): Promise<void> {
    for (const teamId of teamIds) {
      // eslint-disable-next-line no-await-in-loop
      await this.assign(judgeId, teamId, component);
    }
  },
  /** Per-component assignment counts for a judge (for UI badges). */
  countsForJudge(judgeId: string): Record<ScoringComponentKey, number> {
    const counts = Object.fromEntries(SCORING_COMPONENTS.map((c) => [c, 0])) as Record<ScoringComponentKey, number>;
    for (const a of this.listForJudge(judgeId)) {
      if (a.component in counts) counts[a.component] += 1;
    }
    return counts;
  },
};

/**
 * The judge's own copy of each sheet being edited. Every save sends the whole
 * sheet, and a refresh from the server can arrive between two edits with the
 * older sheet, so building a save on the shared state would drop the score just
 * entered. Edits build on this copy and are sent one after another.
 */
const workingSheets = new Map<string, ScoreSheet>();
const sheetSaves = new Map<string, Promise<void>>();

function showSheet(sheet: ScoreSheet): void {
  store().update((s) => {
    const rows = (s.scoreSheets ??= []);
    const i = rows.findIndex((x) => x.id === sheet.id);
    if (i >= 0) rows[i] = structuredClone(sheet);
    else rows.push(structuredClone(sheet));
  }, { persistServer: false });
}

async function editSheet(sheetId: string, change: (sheet: ScoreSheet) => void): Promise<void> {
  const mine = workingSheets.get(sheetId);
  const shared = (store().get().scoreSheets ?? []).find((x) => x.id === sheetId);
  const latest = mine && shared ? ((shared.updatedAt ?? '') > (mine.updatedAt ?? '') ? shared : mine) : mine ?? shared;
  if (!latest) throw new Error('This score sheet is no longer open. Go back and open the team again.');
  const sheet = structuredClone(latest);
  change(sheet);
  sheet.updatedAt = nowISO();
  workingSheets.set(sheetId, sheet);
  showSheet(sheet);
  const save = (sheetSaves.get(sheetId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    await postEntity('scoreSheets', workingSheets.get(sheetId)!);
    showSheet(workingSheets.get(sheetId)!);
  });
  sheetSaves.set(sheetId, save);
  await save;
}

export const ScoreSheetService = {
  find(judgeId: string, teamId: string, component: ScoringComponentKey): ScoreSheet | undefined {
    return (store().get().scoreSheets ?? []).find((x) => x.judgeId === judgeId && x.teamId === teamId && x.component === component);
  },
  forTeam(teamId: string, component?: ScoringComponentKey): ScoreSheet[] {
    return (store().get().scoreSheets ?? []).filter((x) => x.teamId === teamId && (!component || x.component === component));
  },
  ensure(judgeId: string, teamId: string, component: ScoringComponentKey): ScoreSheet {
    const existing = this.find(judgeId, teamId, component)
      ?? [...workingSheets.values()].find((x) => x.judgeId === judgeId && x.teamId === teamId && x.component === component);
    if (existing) return existing;
    const s = store().get();
    const rubric = (s.rubrics ?? []).find((r) => r.component === component);
    const sheet: ScoreSheet = {
      id: `ss-${newId()}`,
      eventId: s.eventId,
      rubricId: rubric?.id ?? '',
      schemeId: SCHEME,
      component,
      teamId,
      judgeId,
      status: 'draft',
      lines: [],
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    // Reaches the server with the first score, so looking at a team leaves no empty sheet behind.
    workingSheets.set(sheet.id, sheet);
    showSheet(sheet);
    return sheet;
  },
  setLine(sheetId: string, line: ScoreLine): Promise<void> {
    return editSheet(sheetId, (sheet) => {
      const i = sheet.lines.findIndex((l) => l.criterionId === line.criterionId);
      if (i >= 0) sheet.lines[i] = line;
      else sheet.lines.push(line);
    });
  },
  /** Autosave the team-facing feedback + private ESRA notes (draft). */
  setMeta(sheetId: string, meta: { feedback?: string; privateNotes?: string }): Promise<void> {
    return editSheet(sheetId, (sheet) => {
      if (meta.feedback != null) sheet.feedback = meta.feedback;
      if (meta.privateNotes != null) sheet.privateNotes = meta.privateNotes;
    });
  },
  async submit(sheetId: string, meta?: { feedback?: string; privateNotes?: string }): Promise<void> {
    await editSheet(sheetId, (sheet) => {
      sheet.status = 'submitted';
      sheet.submittedAt = nowISO();
      if (meta?.feedback != null) sheet.feedback = meta.feedback;
      if (meta?.privateNotes != null) sheet.privateNotes = meta.privateNotes;
    });
    audit('scoresheet.submit', sheetId, 'judge');
  },
};

// ---------------------------------------------------------------------------
// Penalty / bonus ledger
// ---------------------------------------------------------------------------

export const LedgerService = {
  forTeam(teamId: string): LedgerEntry[] {
    return (store().get().ledgerEntries ?? []).filter((x) => x.teamId === teamId);
  },
  async add(entry: Omit<LedgerEntry, 'id' | 'eventId' | 'createdAt'>): Promise<LedgerEntry> {
    const s = store().get();
    const row: LedgerEntry = { id: `led-${newId()}`, eventId: s.eventId, createdAt: nowISO(), ...entry };
    await postEntity('ledgerEntries', row);
    store().update((st) => {
      (st.ledgerEntries ??= []).push(row);
    }, { persistServer: false });
    audit('ledger.add', `${entry.teamId} · ${entry.label} (${entry.points})`);
    return row;
  },
  // ledgerEntries is a PRESERVE table — delete server-side FIRST so the row
  // isn't resurrected by the preserve-merge on the next whole-state PUT.
  async remove(id: string): Promise<void> {
    await deleteEntity('ledgerEntries', id);
    store().update((s) => {
      s.ledgerEntries = (s.ledgerEntries ?? []).filter((x) => x.id !== id);
    }, { persistServer: false });
  },
};

// ---------------------------------------------------------------------------
// Consolidation + compute
// ---------------------------------------------------------------------------

const OUTLIER_THRESHOLD = 0.15; // >15% of maxPoints spread between judges is flagged

export interface Consolidation {
  values: Record<string, number>;
  /** criterionId → true if judges disagree beyond the threshold. */
  outliers: Record<string, boolean>;
  judgeCount: number;
}

/** Mean of submitted sheets per criterion, with outlier flags. Manager overrides win. */
export function consolidate(teamId: string, component: ScoringComponentKey): Consolidation {
  const sheets = ScoreSheetService.forTeam(teamId, component).filter((s) => s.status === 'submitted');
  const scheme = getScheme(SCHEME);
  const criteria = scheme?.expectedCriteria[component] ?? [];
  const values: Record<string, number> = {};
  const outliers: Record<string, boolean> = {};
  const rubric = (store().get().rubrics ?? []).find((r) => r.component === component);
  const maxFor = (cid: string) => rubric?.sections.flatMap((s) => s.criteria).find((c) => c.id === cid)?.maxPoints ?? 100;
  const overrides = TeamScoreService.get(teamId)?.overrides?.[component] ?? {};

  for (const cid of criteria) {
    // A manager override wins over the multi-judge mean and is never an outlier.
    if (typeof overrides[cid] === 'number') {
      values[cid] = overrides[cid];
      outliers[cid] = false;
      continue;
    }
    const pts = sheets.map((s) => s.lines.find((l) => l.criterionId === cid)?.points).filter((x): x is number => typeof x === 'number');
    if (pts.length === 0) {
      values[cid] = 0;
      continue;
    }
    values[cid] = Math.round((pts.reduce((a, b) => a + b, 0) / pts.length) * 100) / 100;
    outliers[cid] = pts.length > 1 && Math.max(...pts) - Math.min(...pts) > maxFor(cid) * OUTLIER_THRESHOLD;
  }
  return { values, outliers, judgeCount: sheets.length };
}

function podiumFromSheets(teamId: string) {
  const c = consolidate(teamId, 'podium').values;
  if (Object.keys(c).length === 0) return undefined;
  return { furfaro: c['pod.furfaro'] ?? 0, moore: c['pod.moore'] ?? 0, hoult: c['pod.hoult'] ?? 0, presentation: c['pod.presentation'] ?? 0 };
}

export function buildInput(teamId: string): ScoringInput {
  const s = store().get();
  const ts = TeamScoreService.ensure(teamId);
  const flight = (s.flights ?? []).filter((f) => f.teamId === teamId).sort((a, b) => (b.launchTime ?? '').localeCompare(a.launchTime ?? ''))[0];
  const apogeeActualFt = flight?.officialAltitudeFt ?? flight?.actualAltitudeFt ?? null;
  const recoverySuccess = flight?.recoveryStatus === 'recovered';
  const ledger: LedgerInput[] = LedgerService.forTeam(teamId).map((l) => ({ kind: l.kind, points: l.points, label: l.label, code: l.code }));

  const pf = (p: ProgressSubmission) => ({ present: true, correctness: p.correctness, completeness: p.completeness, timeliness: p.timeliness, namingPenalty: !p.namingCorrect });
  const byKey = Object.fromEntries(ts.progress.map((p) => [p.key, p]));

  return {
    schemeId: SCHEME,
    category: ts.category,
    progress: {
      entry: pf(byKey.entry ?? ts.progress[0]),
      pr1: pf(byKey.pr1 ?? ts.progress[1]),
      pr2: pf(byKey.pr2 ?? ts.progress[2]),
      pr3: pf(byKey.pr3 ?? ts.progress[3]),
    },
    technicalReport: consolidate(teamId, 'technicalReport').values,
    designImplementation: consolidate(teamId, 'designImplementation').values,
    dtegCompliant: ts.dtegCompliant ?? true,
    apogeeTargetFt: ts.apogeeTargetFt ?? apogeeTargetForCategory(ts.category) ?? 30000,
    apogeeActualFt,
    recoverySuccess,
    ledger,
    declaredApogeeFt: ts.declaredApogeeFt ?? null,
    podium: podiumFromSheets(teamId),
  };
}

export const ScoringService = {
  recompute(teamId: string): void {
    const scheme = getScheme(SCHEME);
    if (!scheme) return;
    const result = scheme.compute(buildInput(teamId));
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      if (ts) {
        ts.computed = result;
        ts.computedAt = nowISO();
        ts.updatedAt = nowISO();
      }
      // Feed the leaderboard graphics via the team's latest flight.
      const flight = (s.flights ?? []).filter((f) => f.teamId === teamId).sort((a, b) => (b.launchTime ?? '').localeCompare(a.launchTime ?? ''))[0];
      if (flight) {
        flight.scoreValue = result.finalScore;
        flight.score = String(Math.round(result.finalScore));
      }
    });
  },
  recomputeAll(): void {
    for (const t of store().get().teams) this.recompute(t.id);
    audit('score.recomputeAll');
  },
  publish(teamId: string): void {
    this.recompute(teamId);
    const closes = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    store().update((s) => {
      const ts = (s.teamScores ??= []).find((x) => x.teamId === teamId);
      if (ts) {
        ts.published = true;
        ts.publishedAt = nowISO();
        ts.inquiry = { status: ts.inquiry?.status ?? 'none', windowClosesAt: closes };
      }
    });
    audit('score.publish', teamId);
  },
  publishAll(): void {
    for (const t of store().get().teams) this.publish(t.id);
  },
};
