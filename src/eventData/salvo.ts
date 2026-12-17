/**
 * Salvo board — the launch-day "one glance" pipeline. Every team lands in one
 * of nine stages (not-yet-reported → FFSR waiting/in-review/complete → on-deck
 * salvo → pads → launched → recovered → post-flight complete).
 *
 * Stakeholder-feedback shape (July 2026):
 *   · The on-deck salvo is built BY HAND by the queue manager (never derived
 *     from pad availability) and moves through an explicit build → accept →
 *     pads-verified handshake with the pad manager.
 *   · FFSR is first-come-first-served with out-of-order recall; the outcome is
 *     pass / FAIL (a failed team leaves the FFSR area and can be recalled).
 *   · Two-stage + hybrid teams never sit at the review tables: FFSR checks
 *     with the pad manager, the team preps at the prep area, is reviewed
 *     there, and goes straight on deck — never through the Complete column.
 *   · Launch starts no clock. Launched teams WAIT in the pits (radios on)
 *     until Recovery dispatches them; empty-handed searches return to waiting
 *     with their frequencies still active.
 *   · Frequencies are NOT shown per-card here — the /freq console owns them.
 *
 * Everything here is a pure derivation over EventState — the board stores no
 * parallel state machine; it reads the ops pipeline, pads, queue and flights.
 */
import type {
  EventState,
  Flight,
  LaunchAssignment,
  LaunchPad,
  PadGroup,
  Rocket,
  RocketSection,
  SalvoPlan,
  Team,
} from './types';
import { isTwoStage, padGroupForTeam } from './opsCategory';

export type SalvoStage =
  | 'registered'    // not yet reported for FFSR
  | 'ffsr_ready'    // reported, holding for FFSR (or sent back after a fail)
  | 'ffsr_in'       // seated at an FFSR table / under review at the prep area
  | 'ffsr_complete' // passed FFSR, in the launch queue (solids only)
  | 'on_deck'       // hand-slotted into the next salvo by the queue manager
  | 'on_pad'        // out on a pad (loading / ready / stood down / scrubbed)
  | 'launched'      // waiting in the pits or out on recovery
  | 'recovered'     // recovery resolved — surrender freqs, turn in radio
  | 'complete';     // post-flight inspection done

export const SALVO_STAGES: SalvoStage[] = [
  'registered',
  'ffsr_ready',
  'ffsr_in',
  'ffsr_complete',
  'on_deck',
  'on_pad',
  'launched',
  'recovered',
  'complete',
];

export const SALVO_STAGE_LABELS: Record<SalvoStage, string> = {
  registered: 'Not yet reported',
  ffsr_ready: 'FFSR waiting',
  ffsr_in: 'FFSR in review',
  ffsr_complete: 'FFSR complete (solids)',
  on_deck: 'On-deck salvo',
  on_pad: 'Salvo on the pads',
  launched: 'Recovery in progress',
  recovered: 'Recovery complete',
  complete: 'Post-flight complete',
};

/** The board's columns. Both FFSR stages share one column, colour and key entry. */
export const SALVO_COLUMNS: { stages: SalvoStage[]; title: string }[] = [
  { stages: ['registered'], title: 'Not yet reported' },
  { stages: ['ffsr_ready', 'ffsr_in'], title: 'FFSR in progress' },
  { stages: ['ffsr_complete'], title: 'FFSR complete (solids)' },
  { stages: ['on_deck'], title: 'On-deck salvo' },
  { stages: ['on_pad'], title: 'Salvo on the pads' },
  { stages: ['launched'], title: 'Recovery in progress' },
  { stages: ['recovered'], title: 'Recovery complete' },
  { stages: ['complete'], title: 'Post-flight complete' },
];

/**
 * Non-color stage glyphs — the board must read for colorblind operators, so
 * every place a stage color appears carries one of these marks too.
 */
export const SALVO_STAGE_GLYPHS: Record<SalvoStage, string> = {
  registered: '·',
  ffsr_ready: 'F',
  ffsr_in: 'F',
  ffsr_complete: 'C',
  on_deck: 'D',
  on_pad: 'P',
  launched: 'R',
  recovered: 'V',
  complete: '✓',
};

export const RECOVERY_CHANNELS = [5, 6, 7];

/** Review tables at the convention-center FFSR area. */
export const FFSR_TABLE_COUNT = 6;
export const FFSR_TABLES = Array.from({ length: FFSR_TABLE_COUNT }, (_, i) => String(i + 1));

/** The stamp recorded on the assignment when a team is seated for its FFSR. */
export const FFSR_START_STAMP = 'ffsrStartAt';

export interface SalvoEntry {
  team: Team;
  rocket?: Rocket;
  assignment?: LaunchAssignment;
  flight?: Flight;
  /** The pad the team is on (on_pad/launched) or hand-slotted for (on_deck). */
  pad?: LaunchPad;
  /** The route this team follows at this event. */
  group: PadGroup;
  /** Has a booster to recover, whatever its route. */
  twoStage: boolean;
  stage: SalvoStage;
  /** Recovery net (Ch 3–6) once launched; earlier stages carry no channel chip. */
  channel?: number;
  /** FFSR failed — team left the review area; recall out of order when ready. */
  ffsrFailed?: boolean;
  /** Two-stage / hybrid — FFSR happens at the prep area, not the tables. */
  prepArea?: boolean;
}

export interface SalvoSlot {
  pad: LaunchPad;
  entry?: SalvoEntry;
}

export interface SalvoBank {
  key: string;
  group: PadGroup;
  bank?: string;
  title: string;
}

export interface SalvoOnDeckBank extends SalvoBank {
  slots: SalvoSlot[];
  /** On-deck teams of this bank's class not yet given a pad slot. */
  unslotted: SalvoEntry[];
}

export interface SalvoPadBank extends SalvoBank {
  pads: { pad: LaunchPad; entry?: SalvoEntry }[];
}

export interface SalvoBoardModel {
  entries: SalvoEntry[];
  columns: Record<SalvoStage, SalvoEntry[]>;
  counts: Record<SalvoStage, number>;
  onDeckBanks: SalvoOnDeckBank[];
  padBanks: SalvoPadBank[];
  /** Ops-pipeline key of the FFSR gate (the last 'gate' step). */
  ffsrStepKey: string;
  /** Review tables currently free (in-use tables come off the front). */
  ffsrTablesFree: string[];
  /** Build → accept → verify state of the salvo being assembled. */
  salvoPlan: SalvoPlan;
}

/** The FFSR gate = the LAST 'gate' step of the event's ops pipeline. */
export function ffsrStepKey(s: EventState): string {
  const gates = ((s.opsPipelines ?? [])[0]?.steps ?? []).filter((st) => st.kind === 'gate');
  return gates.length ? gates[gates.length - 1].key : 'final_safety';
}

function stepKind(s: EventState, key?: string): string | undefined {
  return (s.opsPipelines ?? [])[0]?.steps.find((st) => st.key === key)?.kind;
}

/**
 * Has the team passed its INITIAL flight safety check (the gate before the
 * FFSR)? Not everyone completes this at the convention center, so the
 * not-yet-reported column shows who still owes it.
 */
export function initialSafetyDone(s: EventState, a?: LaunchAssignment): boolean {
  if (!a) return false;
  const gates = ((s.opsPipelines ?? [])[0]?.steps ?? []).filter((st) => st.kind === 'gate');
  const initial = gates.length > 1 ? gates[gates.length - 2] : undefined;
  if (initial?.stampKey && a.opsStamps?.[initial.stampKey]) return true;
  // Already at/past the FFSR gate implies the initial check happened.
  const idx = ((s.opsPipelines ?? [])[0]?.steps ?? []).findIndex((st) => st.key === a.opsStepKey);
  const ffsrIdx = ((s.opsPipelines ?? [])[0]?.steps ?? []).findIndex((st) => st.key === ffsrStepKey(s));
  return idx >= 0 && ffsrIdx >= 0 && idx >= ffsrIdx;
}

/**
 * The IREC initial flight-safety-check outcome, on the four-state convention:
 * not started · nominal · provisional · denied. Uses the explicit stamp when
 * set, otherwise falls back to the gate ("done" ⇒ nominal) for older data.
 */
export type InitialSafetyStatus = 'not_started' | 'nominal' | 'provisional' | 'denied';

export const INITIAL_SAFETY_LABELS: Record<InitialSafetyStatus, string> = {
  not_started: 'Not Started',
  nominal: 'Nominal',
  provisional: 'Provisional',
  denied: 'Denied',
};

export const INITIAL_SAFETY_ORDER: InitialSafetyStatus[] = ['not_started', 'nominal', 'provisional', 'denied'];

export function initialSafetyStatus(s: EventState, a?: LaunchAssignment): InitialSafetyStatus {
  if (a?.initialSafetyStatus) return a.initialSafetyStatus;
  return initialSafetyDone(s, a) ? 'nominal' : 'not_started';
}

/** Latest meaningful flight for a team (scrubbed flights don't advance the board). */
export function salvoFlightForTeam(s: EventState, teamId: string): Flight | undefined {
  return s.flights
    .filter((f) => f.teamId === teamId && f.status !== 'scrubbed')
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
}

const ON_PAD_STATUSES: LaunchAssignment['status'][] = ['assigned_to_pad', 'loading', 'ready', 'hold', 'scrubbed'];

function stageFor(s: EventState, ffsrKey: string, group: PadGroup, a?: LaunchAssignment, flight?: Flight): SalvoStage {
  if (flight) {
    if (flight.status === 'complete' || flight.sectionsPostFlight?.rocket) return 'complete';
    const rs = flight.recoveryStatus;
    if (flight.sectionsRecovered?.rocket || flight.status === 'recovered' || rs === 'recovered') return 'recovered';
    return 'launched';
  }
  if (!a) return 'registered';
  if (a.status === 'complete') return 'complete';
  if (a.status === 'launched') return 'launched';
  const kind = stepKind(s, a.opsStepKey);
  if (a.padId && ON_PAD_STATUSES.includes(a.status)) return 'on_pad';
  if (a.status === 'on_deck') return 'on_deck';
  // FFSR COMPLETE holds solids only. A two-stage or hybrid that has passed waits
  // on deck, so one sent back off a pad (or re-categorised) lands there instead.
  if (a.status === 'queued' || kind === 'queue' || kind === 'pad') return group === 'solid' ? 'ffsr_complete' : 'on_deck';
  if (a.opsStepKey === ffsrKey) {
    // Two-stage & hybrid never sit in the FFSR waiting line — reporting sends
    // them down the prep-area path (in the In-Review column), where the prep
    // area IS their table.
    if (group !== 'solid') return 'ffsr_in';
    return a.opsStamps?.[FFSR_START_STAMP] ? 'ffsr_in' : 'ffsr_ready';
  }
  return 'registered';
}

export type SectionState = 'pits' | 'out' | 'in_hand';

export interface RecoverySection {
  section: RocketSection;
  state: SectionState;
  dispatchedAt?: string;
  recoveredAt?: string;
  /** Empty-handed searches for THIS section (radios still transmitting). */
  attempts: number;
}

/**
 * A flight's recovery, section by section. Separate crews can go for the
 * rocket, booster and deployable payload, so each section dispatches, comes
 * back, and surrenders on its own. A rocket with no declared radios still has
 * one implicit "rocket" section so single-section teams read the same way.
 */
export function recoverySections(rocket?: Rocket, flight?: Flight, twoStage = false): RecoverySection[] {
  const declared = [...new Set((rocket?.radios ?? []).map((u) => u.section))];
  const sections: RocketSection[] = [...new Set<RocketSection>(['rocket', ...declared,
    ...(twoStage || /[2-9]\s*[- ]?stage/i.test(rocket?.staging ?? '') || (rocket?.ork?.rocket?.stageCount ?? 1) > 1 ? ['booster' as const] : []),
    ...(rocket?.deployedPayload ? ['payload' as const] : []),
    ...Object.keys(flight?.sectionsRecovered ?? {}) as RocketSection[],
    ...Object.keys(flight?.sectionsDispatched ?? {}) as RocketSection[],
    ...Object.keys(flight?.sectionRadios ?? {}) as RocketSection[],
  ])];
  // Flight-level recovery (older data / whole-rocket recovery) implies every
  // section is in hand unless a per-section stamp says otherwise.
  const wholeRecovered = flight?.status === 'recovered' || flight?.recoveryStatus === 'recovered';
  return sections.map((section) => {
    const recoveredAt = flight?.sectionsRecovered?.[section] ?? (wholeRecovered ? flight?.updatedAt : undefined);
    const dispatchedAt = flight?.sectionsDispatched !== undefined
      ? flight.sectionsDispatched[section] : flight?.recoveryDispatchedAt;
    const state: SectionState = recoveredAt ? 'in_hand' : dispatchedAt ? 'out' : 'pits';
    return { section, state, dispatchedAt, recoveredAt, attempts: flight?.sectionSearchAttempts?.[section] ?? flight?.searchAttempts ?? 0 };
  });
}

/** Preserve an explicitly assigned legacy recovery channel until returned.
 * Range-only radios with no channel remain on the range-radio control. */
export function recoveryRadio(flight: Flight, assignment: LaunchAssignment | undefined, section: RocketSection) {
  if (flight.sectionRadios?.[section]) return flight.sectionRadios[section];
  if (section === 'rocket' && assignment?.radioChannel !== undefined && assignment.radioIssuedAt) {
    return { channel: assignment.radioChannel, serial: assignment.radioSerial, issuedAt: assignment.radioIssuedAt, returnedAt: assignment.radioReturnedAt };
  }
  return undefined;
}

/** Suggested recovery net for a flight: Ch 3–6 rotated in launch order. */
export function suggestedRecoveryChannel(s: EventState, flight: Flight): number {
  const order = s.flights
    .filter((f) => f.status !== 'scrubbed')
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const idx = Math.max(0, order.findIndex((f) => f.id === flight.id));
  return RECOVERY_CHANNELS[idx % RECOVERY_CHANNELS.length];
}

function channelFor(_s: EventState, entry: Omit<SalvoEntry, 'channel'>): number | undefined {
  const a = entry.assignment;
  switch (entry.stage) {
    case 'launched':
      return entry.flight?.sectionRadios?.rocket?.returnedAt ? undefined : entry.flight?.sectionRadios?.rocket?.channel;
    case 'recovered':
      if (a?.radioReturnedAt) return undefined;
      return entry.flight?.sectionRadios?.rocket?.returnedAt ? undefined : entry.flight?.sectionRadios?.rocket?.channel;
    default:
      return undefined;
  }
}

const teamNum = (t: Team) => {
  const n = Number(t.teamNumber);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};

/** When the team reported for FFSR (drives the first-come-first-served order). */
export function ffsrReportedAt(s: EventState, a?: LaunchAssignment): string {
  const key = ((s.opsPipelines ?? [])[0]?.steps ?? []).find((st) => st.key === ffsrStepKey(s))?.stampKey;
  return (key ? a?.opsStamps?.[key] : undefined) ?? a?.updatedAt ?? '9999';
}

/** Bank display order mirrors the wall chart: solid banks, two-stage, hybrids. */
export function salvoBanks(s: EventState): { bank: SalvoBank; pads: LaunchPad[] }[] {
  const out: { bank: SalvoBank; pads: LaunchPad[] }[] = [];
  const push = (group: PadGroup, bank: string | undefined, title: string, pads: LaunchPad[]) => {
    if (pads.length) out.push({ bank: { key: `${group}-${bank ?? 'x'}`, group, bank, title }, pads });
  };
  const byBank = (group: PadGroup) => {
    const banks = new Map<string, LaunchPad[]>();
    for (const p of s.pads.filter((x) => x.group === group)) {
      const k = p.bank ?? '—';
      if (!banks.has(k)) banks.set(k, []);
      banks.get(k)!.push(p);
    }
    for (const pads of banks.values()) pads.sort((a, b) => (a.padNumber ?? 0) - (b.padNumber ?? 0));
    return [...banks.entries()].sort(([a], [b]) => a.localeCompare(b));
  };
  for (const [bank, pads] of byBank('solid')) push('solid', bank, `Bank ${bank}`, pads);
  const ms = s.pads.filter((p) => p.group === 'multistage').sort((a, b) => (a.padNumber ?? 0) - (b.padNumber ?? 0));
  push('multistage', undefined, 'Two-Stage Pads', ms);
  push('hybrid', undefined, 'Hybrid Pads', byBank('hybrid').flatMap(([, pads]) => pads));
  return out;
}

export function salvoBoard(s: EventState): SalvoBoardModel {
  const ffsrKey = ffsrStepKey(s);

  const teams = s.teams
    .filter((t) => t.registrationStatus !== 'withdrawn')
    .sort((a, b) => teamNum(a) - teamNum(b));

  const entries: SalvoEntry[] = teams.map((team) => {
    const assignment = s.assignments.find((a) => a.teamId === team.id);
    const rocket = s.rockets.find((r) => r.teamId === team.id);
    const flight = salvoFlightForTeam(s, team.id);
    const group = padGroupForTeam(s, team, rocket);
    const stage = stageFor(s, ffsrKey, group, assignment, flight);
    const padId = flight?.padId ?? assignment?.padId;
    const pad = padId ? s.pads.find((p) => p.id === padId) : undefined;
    return {
      team,
      rocket,
      assignment,
      flight,
      pad,
      group,
      twoStage: isTwoStage(team, rocket),
      stage,
      // A solid back at the review tables is in review again, whatever its history.
      ffsrFailed: !!assignment?.ffsrFailedAt && (stage === 'ffsr_ready' || (stage === 'ffsr_in' && group !== 'solid')),
      // Two-stage / hybrid teams reviewed at the prep area (their "table").
      prepArea: group !== 'solid' && stage === 'ffsr_in',
    };
  });

  // --- On-deck salvo: HAND-BUILT by the queue manager. EVERY pad has a slot,
  // --- including pads still holding this salvo's rocket and pads out of service;
  // --- an entry occupies it only if the queue manager slotted that team there
  // --- (assignment.status on_deck + planned padId).
  const banks = salvoBanks(s);
  const onDeck = entries.filter((e) => e.stage === 'on_deck');
  const onDeckBanks: SalvoOnDeckBank[] = banks.map(({ bank, pads }) => {
    const slots: SalvoSlot[] = pads.map((pad) => ({
      pad,
      entry: onDeck.find((e) => e.assignment?.padId === pad.id),
    }));
    return { ...bank, slots, unslotted: [] as SalvoEntry[] };
  });
  // On-deck teams without a live slot wait under the first bank of their class.
  const slotted = new Set(
    onDeckBanks.flatMap((b) => b.slots.filter((sl) => sl.entry).map((sl) => sl.entry!.team.id)),
  );
  for (const e of onDeck) {
    if (slotted.has(e.team.id)) continue;
    onDeckBanks.find((b) => b.group === e.group)?.unslotted.push(e);
  }

  // --- Pads view: every pad with its occupant (if any). Launch opens the pad
  // --- immediately, so only pre-launch occupants appear here.
  const byPadId = new Map<string, SalvoEntry>();
  for (const e of entries) {
    if (e.stage === 'on_pad' && e.assignment?.padId) byPadId.set(e.assignment.padId, e);
  }
  const padBanks: SalvoPadBank[] = banks.map(({ bank, pads }) => ({
    ...bank,
    pads: pads.map((pad) => ({ pad, entry: byPadId.get(pad.id) })),
  }));

  for (const e of entries) e.channel = channelFor(s, e);

  const columns = Object.fromEntries(SALVO_STAGES.map((st) => [st, [] as SalvoEntry[]])) as Record<
    SalvoStage,
    SalvoEntry[]
  >;
  for (const e of entries) columns[e.stage].push(e);
  // FFSR waiting is FIRST-COME, FIRST-SERVED: sort by report-in time; teams
  // sent back after a fail sink to their own sub-list at the bottom.
  for (const line of [columns.ffsr_ready, columns.ffsr_in]) line.sort((a, b) => {
    if (!!a.ffsrFailed !== !!b.ffsrFailed) return a.ffsrFailed ? 1 : -1;
    return ffsrReportedAt(s, a.assignment).localeCompare(ffsrReportedAt(s, b.assignment));
  });
  columns.ffsr_complete.sort(
    (a, b) => (a.assignment?.queuePosition ?? 999) - (b.assignment?.queuePosition ?? 999),
  );
  columns.launched.sort((a, b) => (a.flight?.launchTime ?? '9999').localeCompare(b.flight?.launchTime ?? '9999'));

  const counts = Object.fromEntries(SALVO_STAGES.map((st) => [st, columns[st].length])) as Record<
    SalvoStage,
    number
  >;

  const tablesInUse = new Set(
    columns.ffsr_in.map((e) => e.assignment?.ffsrTable).filter((t): t is string => !!t),
  );
  const ffsrTablesFree = FFSR_TABLES.filter((t) => !tablesInUse.has(t));

  return {
    entries,
    columns,
    counts,
    onDeckBanks,
    padBanks,
    ffsrStepKey: ffsrKey,
    ffsrTablesFree,
    salvoPlan: s.salvoPlan ?? { number: 1 },
  };
}
