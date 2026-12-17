/**
 * IREC 2026 scoring scheme — THE single auditable scoring file.
 *
 * A human should be able to read this one file and verify both the math and the
 * rules constants against the "IREC Rules and Requirements Document 2026 v.1.0"
 * (§2.8 Awards & Scoring, Appendix B rubrics, Appendix C deductions). There is NO
 * scoring math anywhere else in the codebase — the UI only displays what
 * `computeIrec2026` returns, and every number is accompanied by a `trace` step
 * showing the formula with its inputs substituted.
 *
 * Total = 1000 points:
 *   A. Entry Form + 3 Progress Updates ............  60  (4 × 15, pass/fail)
 *   B. Project Technical Report ...................  200 (rubric)
 *   C. Design & Implementation ....................  240 (rubric; Build Quality DTEG cap)
 *   D. Flight Performance .........................  500 (apogee 350 + recovery 150)
 *   ± Penalties (conduct −20 ea, payload −100 ea, naming −5) / Bonus (cube +50)
 *
 * Pure and deterministic: no I/O, no React, no store. Unit-tested via node
 * (see irec2026.test.mjs).
 */

import type {
  Criterion,
  ISODate,
  LedgerLine,
  PenaltyCatalog,
  RatingBand,
  Rubric,
  RubricSection,
  ScoringInput,
  ScoringResult,
  ScoringScheme,
  TraceStep,
} from './types';

export const SCHEME_ID = 'irec2026';

// ---------------------------------------------------------------------------
// Categories (§2.0) — 8 scored + non-competing demonstration
// ---------------------------------------------------------------------------

export interface CategoryDef {
  id: string;
  label: string;
  /** ft AGL target apogee, or null for the non-competing demo category. */
  targetFt: number | null;
}

export const IREC2026_CATEGORIES: CategoryDef[] = [
  { id: '10k-cots', label: '10,000 ft — COTS solid/hybrid', targetFt: 10000 },
  { id: '30k-cots', label: '30,000 ft — COTS solid/hybrid', targetFt: 30000 },
  { id: '10k-srad-solid', label: '10,000 ft — SRAD solid', targetFt: 10000 },
  { id: '30k-srad-solid', label: '30,000 ft — SRAD solid', targetFt: 30000 },
  { id: '10k-srad-hybrid', label: '10,000 ft — SRAD hybrid/liquid', targetFt: 10000 },
  { id: '30k-srad-hybrid', label: '30,000 ft — SRAD hybrid/liquid', targetFt: 30000 },
  { id: '30k-twostage', label: '30,000 ft — Two-Stage (any)', targetFt: 30000 },
  { id: '45k-twostage', label: '45,000 ft — Two-Stage (any)', targetFt: 45000 },
  { id: '5k-liquid', label: '5,000 ft — Liquids', targetFt: 5000 },
  { id: '10k-liquid', label: '10,000 ft — Liquids', targetFt: 10000 },
  { id: 'demo', label: 'Non-competing demonstration', targetFt: null },
];

const CATEGORY_TARGET: Record<string, number | null> = Object.fromEntries(
  IREC2026_CATEGORIES.map((c) => [c.id, c.targetFt]),
);

// ---------------------------------------------------------------------------
// Penalties & bonuses (§2.8.1.5–.7, Appendix C)
// ---------------------------------------------------------------------------

export const NAMING_PENALTY = -5; // §2.6.1 / §2.8.1.2 — per offending submission
export const CONDUCT_PER_INSTANCE = -20; // §2.8.1.5
export const PAYLOAD_PER_VIOLATION = -100; // §2.8.1.6
export const CUBE_BONUS = 50; // §2.8.1.7
export const DQ_CONDUCT_INSTANCES = 3; // §2.9
export const DQ_CONDUCT_POINTS = -60; // §2.9

export const IREC2026_PENALTY_CATALOG: PenaltyCatalog = {
  namingPenalty: NAMING_PENALTY,
  conductPerInstance: CONDUCT_PER_INSTANCE,
  dqConductInstances: DQ_CONDUCT_INSTANCES,
  dqConductPoints: DQ_CONDUCT_POINTS,
  conduct: [
    // Unsafe conduct (Appendix C)
    { code: 'unsafe.rangeSop', label: 'Violating IREC Range Standard Operating Procedures', points: -20, group: 'unsafe' },
    { code: 'unsafe.badge', label: 'Losing student badge without required TRA info to get a new one', points: -20, group: 'unsafe' },
    { code: 'unsafe.checklists', label: 'Failure to use printed checklists during operations', points: -20, group: 'unsafe' },
    { code: 'unsafe.vehicle', label: 'Violating ESRA/local motor-vehicle traffic safety rules at the launch site', points: -20, group: 'unsafe' },
    { code: 'unsafe.ppe', label: 'Failure to use appropriate personal protective equipment', points: -20, group: 'unsafe' },
    { code: 'unsafe.recoveryRelease', label: 'Failure to wait until DaVinci releases team to recover', points: -20, group: 'unsafe' },
    { code: 'unsafe.checkIn', label: 'Failure to return directly to DaVinci to check in and return equipment', points: -20, group: 'unsafe' },
    { code: 'unsafe.other', label: 'Other unsafe conduct', points: -20, group: 'unsafe' },
    // Unsportsmanlike conduct (Appendix C)
    { code: 'unsport.hostility', label: 'Hostility/threats toward any IREC participant or competition official', points: -20, group: 'unsportsmanlike' },
    { code: 'unsport.misrep', label: 'Intentional misrepresentation of facts to a competition official', points: -20, group: 'unsportsmanlike' },
    { code: 'unsport.noncompliance', label: 'Intentional failure to comply with a reasonable instruction from an official', points: -20, group: 'unsportsmanlike' },
    { code: 'unsport.table', label: 'Switching assigned conference table without ESRA permission', points: -20, group: 'unsportsmanlike' },
    { code: 'unsport.conferenceAbsence', label: 'Team not attending Conference Day', points: -20, group: 'unsportsmanlike' },
    { code: 'unsport.other', label: 'Other unsportsmanlike conduct', points: -20, group: 'unsportsmanlike' },
    // Unpreparedness (Appendix C)
    { code: 'unprep.postflight', label: 'Taking longer than 45 min in Post-Flight Data Recovery after warnings', points: -20, group: 'unpreparedness' },
  ],
  payload: [
    { code: 'payload.mass', label: 'Payload mass requirement violation', points: -100, group: 'payload' },
    { code: 'payload.independentFunction', label: 'Independent payload functionality violation', points: -100, group: 'payload' },
    { code: 'payload.locationInterface', label: 'Payload location & interface violation', points: -100, group: 'payload' },
    { code: 'payload.restrictedMaterials', label: 'Restricted payload materials violation', points: -100, group: 'payload' },
    { code: 'payload.formFactor', label: 'Payload form-factor violation', points: -100, group: 'payload' },
  ],
  bonuses: [
    { code: 'bonus.payloadCube', label: 'Payload Cube Unit adopted while exempt', points: 50, group: 'bonus' },
  ],
};

// ---------------------------------------------------------------------------
// Rubric templates (DATA) — Appendix B. Bands carry the PDF's point ranges.
// These are the single source for both the criterion max-point index used by the
// math and the seeded editable rubrics returned by defaultRubrics().
// ---------------------------------------------------------------------------

const BAND_LABELS = ['Outstanding', 'Excellent', 'Satisfactory', 'Unsatisfactory'] as const;

/** A four-band criterion; ranges are [min,max] inclusive, top band first. */
function bandsC(id: string, title: string, order: number, ranges: [number, number][], description?: string): Criterion {
  const maxPoints = ranges[0][1];
  const bands: RatingBand[] = ranges.map(([min, max], i) => ({
    id: `${id}.${BAND_LABELS[i].toLowerCase()}`,
    label: `${BAND_LABELS[i]} (${min}–${max})`,
    min,
    max,
  }));
  return { id, title, order, maxPoints, kind: 'bands', bands, description };
}

/** A pass/fail criterion worth `points` on pass, 0 on fail. */
function passFailC(id: string, title: string, order: number, points: number, description?: string): Criterion {
  return {
    id,
    title,
    order,
    maxPoints: points,
    kind: 'passFail',
    passFailPoints: points,
    description,
    bands: [
      { id: `${id}.pass`, label: `Pass (${points})`, min: points, max: points },
      { id: `${id}.fail`, label: 'Fail (0)', min: 0, max: 0 },
    ],
  };
}

/** A plain 0..max score criterion (podium awards). */
function scoreC(id: string, title: string, order: number, max: number, description?: string): Criterion {
  return {
    id,
    title,
    order,
    maxPoints: max,
    kind: 'bands',
    description,
    bands: [{ id: `${id}.score`, label: `Score (0–${max})`, min: 0, max }],
  };
}

// B. Technical Report Rubric (200)
const TR_SECTIONS: RubricSection[] = [
  {
    id: 'tr.completeness',
    title: 'Completeness',
    maxPoints: 20,
    criteria: [passFailC('tr.completeness', 'Completeness', 0, 20, 'All required items present (pass/fail).')],
  },
  {
    id: 'tr.style',
    title: 'Style & Format',
    maxPoints: 40,
    criteria: [
      bandsC('tr.style.style', 'Style', 0, [[18, 20], [15, 17], [10, 14], [0, 9]], 'Clarity, conciseness, organization; free of digressions.'),
      // PDF ranges overlap at 7 for Mechanics/Format (Satisfactory "5-7"); kept verbatim.
      bandsC('tr.style.mechanics', 'Mechanics', 1, [[9, 10], [7, 8], [5, 7], [0, 4]], 'Grammar, spelling, correct scientific terms/units.'),
      bandsC('tr.style.format', 'Format', 2, [[9, 10], [7, 8], [5, 7], [0, 4]], 'Follows the required template and page limits.'),
    ],
  },
  {
    id: 'tr.analysis',
    title: 'Analysis',
    maxPoints: 140,
    criteria: [
      bandsC('tr.analysis.depth', 'Depth of Analysis', 0, [[45, 50], [38, 45], [25, 37], [0, 24]], 'Key design decisions discussed against targets, constraints, tradeoffs.'),
      bandsC('tr.analysis.assumptions', 'Assumptions & Sensitivity Analysis', 1, [[27, 30], [23, 26], [15, 22], [0, 14]], 'Assumptions stated; sensitivity analysis quantifies uncertainty.'),
      bandsC('tr.analysis.verification', 'Verification & Validation Tests', 2, [[36, 40], [30, 35], [20, 29], [0, 19]], 'V&V tests discussed for final design and key iterations; valid conclusions.'),
      bandsC('tr.analysis.charts', 'Use of Charts & Figures', 3, [[18, 20], [15, 17], [10, 14], [0, 9]], 'Tables, figures, appendices organize and communicate effectively.'),
    ],
  },
];

// C. Design Implementation Rubric (240)
const DI_SECTIONS: RubricSection[] = [
  {
    id: 'di.design',
    title: 'Design Quality & Decisions',
    maxPoints: 120,
    criteria: [
      bandsC('di.design.vision', 'Team Design Vision, Goals & Systems Engineering', 0, [[45, 50], [37, 49], [25, 36], [0, 24]], 'Coherent design vision, strategic goals, SE discipline.'),
      bandsC('di.design.srad', 'SRAD Components', 1, [[45, 50], [38, 45], [25, 37], [0, 24]], 'Use of SRAD components chosen to achieve design/strategic goals.'),
      bandsC('di.design.knowledge', 'Team Knowledge', 2, [[18, 20], [15, 17], [10, 14], [0, 9]], 'Understanding of the physical principles governing the design.'),
    ],
  },
  {
    id: 'di.build',
    title: 'Build Quality',
    maxPoints: 120,
    criteria: [
      bandsC('di.build.robustness', 'Design Quality & Robustness', 0, [[27, 30], [23, 26], [15, 22], [0, 14]], 'Robust to reasonably expected launch-condition variation.'),
      bandsC('di.build.manufacturing', 'Manufacturing & Construction Methods', 1, [[27, 30], [23, 26], [15, 22], [0, 14]], 'Appropriate, understood methods incl. SRAD manufacturing.'),
      bandsC('di.build.consistent', 'Consistent Design', 2, [[27, 30], [23, 26], [15, 22], [0, 14]], 'Aligned with the team vision; no key systems added as afterthoughts.'),
      bandsC('di.build.dteg', 'Compliance with DTEG', 3, [[27, 30], [23, 26], [15, 22], [0, 14]], 'Complies with the DTEG. Non-compliance caps Build Quality at 60.'),
    ],
  },
];

// Podium Session Rubric (Technical Achievement awards)
const PODIUM_SECTIONS: RubricSection[] = [
  {
    id: 'pod',
    title: 'Podium Session',
    maxPoints: 100,
    criteria: [
      scoreC('pod.furfaro', 'Technical Excellence (Furfaro)', 0, 30),
      scoreC('pod.moore', 'Innovation (Moore)', 1, 30),
      scoreC('pod.hoult', 'Modeling & Simulation (Hoult)', 2, 30),
      scoreC('pod.presentation', 'Presentation Quality', 3, 10),
    ],
  },
];

// Criterion id groups used by the math -------------------------------------
const TR_IDS = TR_SECTIONS.flatMap((s) => s.criteria.map((c) => c.id));
const DI_DESIGN_IDS = DI_SECTIONS[0].criteria.map((c) => c.id);
const DI_BUILD_IDS = DI_SECTIONS[1].criteria.map((c) => c.id);

function maxIndex(sections: RubricSection[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const s of sections) for (const c of s.criteria) m[c.id] = c.maxPoints;
  return m;
}
const TR_MAX = maxIndex(TR_SECTIONS);
const DI_MAX = maxIndex(DI_SECTIONS);

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
// Number(toFixed) avoids the float artifact that `Math.round(v*100)/100` leaves
// (e.g. 313.33000000000004) so scores display cleanly everywhere.
const round2 = (v: number): number => Number(v.toFixed(2));

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export function computeIrec2026(input: ScoringInput): ScoringResult {
  const trace: TraceStep[] = [];

  // --- A. Entry Form + Progress Updates (60) --------------------------------
  const progressKeys = ['entry', 'pr1', 'pr2', 'pr3'] as const;
  const progressLines: ScoringResult['components']['progress']['lines'] = [];
  let progressPoints = 0;
  let anyProgressLate = false;
  for (const key of progressKeys) {
    const s = input.progress[key];
    const base = s.present && s.correctness && s.completeness && s.timeliness ? 15 : 0;
    const naming = s.namingPenalty ? NAMING_PENALTY : 0; // −5 on THIS submission
    const pts = Math.max(0, base + naming);
    progressLines.push({ criterionId: `progress.${key}`, points: pts, max: 15 });
    progressPoints += pts;
    if (s.present && !s.timeliness) anyProgressLate = true;
    trace.push({
      label: `Progress · ${key}`,
      formula: `(correctness && completeness && timeliness ? 15 : 0)${s.namingPenalty ? ' − 5 (naming)' : ''} = ${pts}`,
      inputs: { present: s.present, correctness: s.correctness, completeness: s.completeness, timeliness: s.timeliness, namingPenalty: s.namingPenalty },
      value: pts,
    });
  }

  // --- B. Project Technical Report (200) ------------------------------------
  const trLines: ScoringResult['components']['technicalReport']['lines'] = [];
  let trPoints = 0;
  for (const id of TR_IDS) {
    const max = TR_MAX[id] ?? 0;
    const v = clamp(input.technicalReport[id] ?? 0, 0, max);
    trLines.push({ criterionId: id, points: v, max });
    trPoints += v;
  }
  trace.push({ label: 'Technical Report subtotal', formula: `Σ criteria = ${trPoints} / 200`, inputs: {}, value: trPoints });

  // --- C. Design & Implementation (240) with DTEG Build-Quality cap ---------
  const diLines: ScoringResult['components']['designImplementation']['lines'] = [];
  let designQuality = 0;
  for (const id of DI_DESIGN_IDS) {
    const max = DI_MAX[id] ?? 0;
    const v = clamp(input.designImplementation[id] ?? 0, 0, max);
    diLines.push({ criterionId: id, points: v, max });
    designQuality += v;
  }
  let buildQualityRaw = 0;
  for (const id of DI_BUILD_IDS) {
    const max = DI_MAX[id] ?? 0;
    const v = clamp(input.designImplementation[id] ?? 0, 0, max);
    diLines.push({ criterionId: id, points: v, max });
    buildQualityRaw += v;
  }
  const buildQualityCapped = !input.dtegCompliant && buildQualityRaw > 60;
  const buildQuality = input.dtegCompliant ? buildQualityRaw : Math.min(buildQualityRaw, 60);
  const designTotal = designQuality + buildQuality;
  trace.push({
    label: 'Design Quality subtotal',
    formula: `Σ = ${designQuality} / 120`,
    inputs: {},
    value: designQuality,
  });
  trace.push({
    label: 'Build Quality subtotal (DTEG cap)',
    formula: input.dtegCompliant
      ? `Σ = ${buildQualityRaw} / 120 (DTEG-compliant, no cap)`
      : `min(${buildQualityRaw}, 60) = ${buildQuality} (not DTEG-compliant)`,
    inputs: { dtegCompliant: input.dtegCompliant, raw: buildQualityRaw },
    value: buildQuality,
  });

  // --- D. Flight Performance (500) ------------------------------------------
  const target = input.apogeeTargetFt;
  const actual = input.apogeeActualFt;
  let apogeeErrorFt = 0;
  let apogeeRaw = 0;
  let apogeePoints = 0;
  let apogeeFormula: string;
  if (actual == null) {
    apogeeFormula = 'no scored flight → 0';
  } else {
    apogeeErrorFt = Math.abs(target - actual);
    apogeeRaw = 350 - (350 / (0.3 * target)) * apogeeErrorFt;
    apogeePoints = round2(clamp(apogeeRaw, 0, 350));
    apogeeFormula = `350 − (350 / (0.3 × ${target})) × |${target} − ${actual}| = ${round2(apogeeRaw)} → clamp(0,350) = ${apogeePoints}`;
  }
  const recoveryPoints = input.recoverySuccess ? 150 : 0;
  const flightPoints = round2(apogeePoints + recoveryPoints);
  trace.push({ label: 'Flight · apogee accuracy', formula: apogeeFormula, inputs: { targetFt: target, actualFt: actual }, value: apogeePoints });
  trace.push({ label: 'Flight · recovery', formula: `${input.recoverySuccess ? 'success' : 'fail'} → ${recoveryPoints}`, inputs: { recoverySuccess: input.recoverySuccess }, value: recoveryPoints });

  // --- Earned total, before penalties/bonuses -------------------------------
  const earnedBeforeAdjust = round2(progressPoints + trPoints + designTotal + flightPoints);
  trace.push({
    label: 'Earned (A+B+C+D)',
    formula: `${progressPoints} + ${trPoints} + ${designTotal} + ${flightPoints} = ${earnedBeforeAdjust}`,
    inputs: {},
    value: earnedBeforeAdjust,
  });

  // --- Penalties & bonuses --------------------------------------------------
  const penalties: LedgerLine[] = [];
  const bonuses: LedgerLine[] = [];
  let conductInstances = 0;
  let conductPoints = 0;
  for (const l of input.ledger) {
    const line: LedgerLine = { kind: l.kind, points: l.points, label: l.label, code: l.code };
    if (l.points < 0) penalties.push(line);
    else bonuses.push(line);
    if (l.kind === 'conduct') {
      conductInstances += 1;
      conductPoints += l.points;
    }
  }
  const adjustments = input.ledger.reduce((sum, l) => sum + l.points, 0);
  const finalScore = round2(Math.max(0, earnedBeforeAdjust + adjustments));
  trace.push({
    label: 'Final score',
    formula: `max(0, ${earnedBeforeAdjust} + (${adjustments})) = ${finalScore}`,
    inputs: { adjustments },
    value: finalScore,
  });

  // --- Disqualification (§2.9) — DQ does NOT zero the score -----------------
  const dqReasons: string[] = [];
  if (anyProgressLate) dqReasons.push('Late submission (Entry Form or Progress Update)');
  if (conductInstances >= DQ_CONDUCT_INSTANCES) dqReasons.push(`${conductInstances} conduct instances (≥ ${DQ_CONDUCT_INSTANCES})`);
  if (conductPoints <= DQ_CONDUCT_POINTS) dqReasons.push(`Conduct penalties total ${conductPoints} (≤ ${DQ_CONDUCT_POINTS})`);
  const disqualified = dqReasons.length > 0;

  // --- Category-placement eligibility (flew + apogee recorded + recovery) ---
  const eligReasons: string[] = [];
  if (disqualified) eligReasons.push('Disqualified');
  if (actual == null) eligReasons.push('No recorded apogee (no scored flight)');
  if (!input.recoverySuccess) eligReasons.push('Recovery not successful');
  const categoryPlacementEligible = eligReasons.length === 0;

  // --- Barrowman (smallest % error between actual and pre-declared apogee) ---
  const declared = input.declaredApogeeFt;
  const percentError =
    declared != null && declared > 0 && actual != null ? round2((Math.abs(declared - actual) / declared) * 100) : null;

  // --- Technical Achievement (podium) ---------------------------------------
  let technicalAchievement: ScoringResult['awards']['technicalAchievement'];
  if (input.podium) {
    const furfaro = clamp(input.podium.furfaro, 0, 30);
    const moore = clamp(input.podium.moore, 0, 30);
    const hoult = clamp(input.podium.hoult, 0, 30);
    const presentation = clamp(input.podium.presentation, 0, 10);
    technicalAchievement = {
      total: furfaro + moore + hoult + presentation,
      breakdown: { furfaro, moore, hoult, presentation },
    };
  }

  return {
    schemeId: SCHEME_ID,
    category: input.category,
    components: {
      progress: { points: progressPoints, max: 60, lines: progressLines },
      technicalReport: { points: trPoints, max: 200, lines: trLines },
      designImplementation: {
        points: designTotal,
        max: 240,
        lines: diLines,
        designQuality,
        buildQualityRaw,
        buildQuality,
        buildQualityCapped,
      },
      flight: {
        points: flightPoints,
        max: 500,
        lines: [
          { criterionId: 'flight.apogee', points: apogeePoints, max: 350 },
          { criterionId: 'flight.recovery', points: recoveryPoints, max: 150 },
        ],
        apogee: { targetFt: target, actualFt: actual, errorFt: apogeeErrorFt, formula: apogeeFormula, rawPoints: round2(apogeeRaw), points: apogeePoints },
        recovery: { success: input.recoverySuccess, points: recoveryPoints },
      },
    },
    earnedBeforeAdjust,
    penalties,
    bonuses,
    adjustments,
    finalScore,
    disqualified,
    dqReasons,
    eligibility: { categoryPlacementEligible, reasons: eligReasons },
    awards: {
      barrowman: { declaredFt: declared, actualFt: actual, percentError },
      technicalAchievement,
      overallScore: finalScore,
    },
    trace,
  };
}

// ---------------------------------------------------------------------------
// Default rubrics (seed the editable DATA whose criterion ids the math expects)
// ---------------------------------------------------------------------------

function defaultRubrics(eventId: string): Rubric[] {
  const now: ISODate = new Date().toISOString();
  const mk = (component: Rubric['component'], name: string, sections: RubricSection[]): Rubric => ({
    id: `${eventId}-${SCHEME_ID}-${component}`,
    eventId,
    schemeId: SCHEME_ID,
    component,
    name,
    version: 1,
    sections,
    createdAt: now,
    updatedAt: now,
  });
  return [
    mk('technicalReport', 'Project Technical Report Rubric', TR_SECTIONS),
    mk('designImplementation', 'Design Implementation Rubric', DI_SECTIONS),
    mk('podium', 'Podium Session Rubric', PODIUM_SECTIONS),
  ];
}

const EXPECTED_CRITERIA = {
  technicalReport: TR_IDS,
  designImplementation: [...DI_DESIGN_IDS, ...DI_BUILD_IDS],
  podium: PODIUM_SECTIONS.flatMap((s) => s.criteria.map((c) => c.id)),
};

function validateRubric(rubric: Rubric): string[] {
  const expected = EXPECTED_CRITERIA[rubric.component] ?? [];
  const actual = rubric.sections.flatMap((s) => s.criteria.map((c) => c.id));
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const problems: string[] = [];
  for (const id of expected) if (!actualSet.has(id)) problems.push(`Missing required criterion: ${id}`);
  for (const id of actual) if (!expectedSet.has(id)) problems.push(`Unexpected criterion (engine ignores it): ${id}`);
  return problems;
}

// ---------------------------------------------------------------------------
// Scheme export
// ---------------------------------------------------------------------------

export const irec2026Scheme: ScoringScheme = {
  id: SCHEME_ID,
  displayName: 'IREC 2026',
  totalPoints: 1000,
  categories: IREC2026_CATEGORIES.map((c) => c.id),
  apogeeTargetForCategory: (category: string) => CATEGORY_TARGET[category] ?? null,
  expectedCriteria: EXPECTED_CRITERIA,
  penaltyCatalog: IREC2026_PENALTY_CATALOG,
  compute: computeIrec2026,
  defaultRubrics,
  validateRubric,
};
