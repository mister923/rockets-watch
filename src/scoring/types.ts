/**
 * Scoring domain types — the contract between editable rubric DATA and the pure,
 * per-scheme scoring MATH.
 *
 * The HYBRID split:
 *   - Rubric / RubricSection / Criterion / RatingBand are event-scoped DATA edited
 *     in the UI (bands, point ranges, guidance). They drive the judge data-entry form.
 *   - A ScoringScheme (e.g. src/scoring/irec2026.ts) is CODE — one auditable file that
 *     does all the math on a plain Record<criterionId, number>. It never sees rubric
 *     shapes; the two meet only through stable Criterion.id slugs.
 *
 * Nothing in this file imports the app store, React, or any I/O — the scoring engine
 * stays pure and unit-testable via `node` (see irec2026.test.mjs).
 */

export type ISODate = string;

export type ScoringComponentKey = 'technicalReport' | 'designImplementation' | 'podium';

// ---------------------------------------------------------------------------
// Rubric configuration (per-event DATA; editable in the UI)
// ---------------------------------------------------------------------------

export type CriterionKind = 'bands' | 'passFail';

/** A rating band a judge may pick, constraining the points they can enter. */
export interface RatingBand {
  id: string;
  label: string;
  /** Inclusive point range this band permits. */
  min: number;
  max: number;
  guidance?: string;
}

export interface Criterion {
  /** STABLE slug referenced by the scheme code, e.g. 'tr.analysis.depth'. */
  id: string;
  title: string;
  maxPoints: number;
  kind: CriterionKind;
  /** For kind='passFail': points awarded on pass (else 0). */
  passFailPoints?: number;
  /** For kind='bands': the pickable bands. */
  bands?: RatingBand[];
  /** Optional multiplier applied by the scheme (default 1). */
  weight?: number;
  description?: string;
  order: number;
}

export interface RubricSection {
  id: string;
  title: string;
  maxPoints: number;
  criteria: Criterion[];
}

export interface Rubric {
  id: string;
  eventId: string;
  /** Must match a registered ScoringScheme.id. */
  schemeId: string;
  component: ScoringComponentKey;
  name: string;
  version: number;
  sections: RubricSection[];
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Engine input
// ---------------------------------------------------------------------------

/** One Entry-Form / Progress-Update submission, evaluated pass/fail. */
export interface ProgressPF {
  /** Whether the submission was made at all. */
  present: boolean;
  correctness: boolean;
  completeness: boolean;
  timeliness: boolean;
  /** true ⇒ file-naming convention violated ⇒ −5 on THIS submission. */
  namingPenalty: boolean;
}

export type LedgerKind = 'conduct' | 'payload' | 'cubeBonus' | 'other';

/** A penalty or bonus applied off the earned total. Signed points. */
export interface LedgerInput {
  kind: LedgerKind;
  points: number;
  label: string;
  /** Appendix C violation code (conduct) or payload-category key. */
  code?: string;
}

/** Podium Session inputs (Technical Achievement awards). */
export interface PodiumInput {
  furfaro: number; // 0–30
  moore: number; // 0–30
  hoult: number; // 0–30
  presentation: number; // 0–10
}

/**
 * Everything the engine needs, already consolidated to per-criterion numbers.
 * Bands are resolved to points upstream (by the consolidate step) — the engine
 * deliberately never sees a band, so the same math serves any rubric wording.
 */
export interface ScoringInput {
  schemeId: string;
  category: string;
  progress: { entry: ProgressPF; pr1: ProgressPF; pr2: ProgressPF; pr3: ProgressPF };
  /** criterionId → consolidated points (Technical Report Rubric). */
  technicalReport: Record<string, number>;
  /** criterionId → consolidated points (Design Implementation Rubric). */
  designImplementation: Record<string, number>;
  /** DTEG compliance — caps Build Quality at 60 when false. */
  dtegCompliant: boolean;
  apogeeTargetFt: number;
  /** null ⇒ no scored flight ⇒ 0 apogee points and ineligible for category place. */
  apogeeActualFt: number | null;
  recoverySuccess: boolean;
  ledger: LedgerInput[];
  /** Team-declared pre-launch apogee (James Barrowman award). */
  declaredApogeeFt: number | null;
  podium?: PodiumInput;
}

// ---------------------------------------------------------------------------
// Engine output (fully broken down + an audit trace)
// ---------------------------------------------------------------------------

/** One machine-auditable calculation step, consumed verbatim by the Excel export + team UI. */
export interface TraceStep {
  label: string;
  /** The formula with the actual numbers substituted, as text. */
  formula: string;
  inputs: Record<string, number | string | boolean | null>;
  value: number;
}

export interface CriterionLine {
  criterionId: string;
  points: number;
  max: number;
}

export interface ComponentResult {
  points: number;
  max: number;
  lines: CriterionLine[];
  subtotals?: Record<string, number>;
  notes?: string[];
}

export interface DesignResult extends ComponentResult {
  designQuality: number; // /120
  buildQualityRaw: number; // /120 before the DTEG cap
  buildQuality: number; // /120 after the cap
  buildQualityCapped: boolean;
}

export interface FlightResult extends ComponentResult {
  apogee: {
    targetFt: number;
    actualFt: number | null;
    errorFt: number;
    formula: string;
    rawPoints: number;
    points: number;
  };
  recovery: { success: boolean; points: number };
}

export interface LedgerLine {
  kind: LedgerKind;
  points: number;
  label: string;
  code?: string;
}

export interface ScoringResult {
  schemeId: string;
  category: string;
  components: {
    progress: ComponentResult; // A /60
    technicalReport: ComponentResult; // B /200
    designImplementation: DesignResult; // C /240
    flight: FlightResult; // D /500
  };
  earnedBeforeAdjust: number; // A+B+C+D
  penalties: LedgerLine[];
  bonuses: LedgerLine[];
  adjustments: number; // Σ ledger (signed)
  finalScore: number; // clamp ≥ 0 (NOT zeroed on DQ)
  disqualified: boolean;
  dqReasons: string[];
  eligibility: { categoryPlacementEligible: boolean; reasons: string[] };
  awards: {
    barrowman: { declaredFt: number | null; actualFt: number | null; percentError: number | null };
    technicalAchievement?: { total: number; breakdown: Record<string, number> };
    overallScore: number;
  };
  trace: TraceStep[];
}

// ---------------------------------------------------------------------------
// Scheme interface (one implementation per competition scoring scheme)
// ---------------------------------------------------------------------------

export interface PenaltyCatalogItem {
  code: string;
  label: string;
  /** Signed points, e.g. −20, −100, +50. */
  points: number;
  /** Grouping, e.g. 'unsafe' | 'unsportsmanlike' | 'unpreparedness' | 'payload' | 'bonus'. */
  group?: string;
}

export interface PenaltyCatalog {
  /** Appendix C conduct checklist (each −20 by default). */
  conduct: PenaltyCatalogItem[];
  /** The five payload-requirement violations (each −100). */
  payload: PenaltyCatalogItem[];
  /** Bonuses (e.g. Payload Cube Unit +50). */
  bonuses: PenaltyCatalogItem[];
  namingPenalty: number; // −5, applied on the submission
  conductPerInstance: number; // −20
  dqConductInstances: number; // 3
  dqConductPoints: number; // −60
}

export interface ScoringScheme {
  id: string;
  displayName: string;
  totalPoints: number;
  categories: string[];
  /** ft AGL target for a category, or null (e.g. non-competing demo). */
  apogeeTargetForCategory(category: string): number | null;
  /** The criterion ids the rubric DATA must supply for the math to run. */
  expectedCriteria: {
    technicalReport: string[];
    designImplementation: string[];
    podium?: string[];
  };
  penaltyCatalog: PenaltyCatalog;
  /** Pure, deterministic computation. */
  compute(input: ScoringInput): ScoringResult;
  /** Seed editable rubric DATA whose criterion ids satisfy expectedCriteria. */
  defaultRubrics(eventId: string): Rubric[];
  /** Returns human-readable problems (missing/extra criterion ids); [] means valid. */
  validateRubric(rubric: Rubric): string[];
}
