/**
 * Frequency desk — pure derivations for the /freq console.
 *
 * Modeled on the 2025 wall banner (Kevin Small's 33cm plan) with the
 * stakeholder's adjustments for 2026:
 *   · SRAD range extends to 912 MHz so hopping radios that need 10 MHz of
 *     bandwidth fit (overlaps are ALLOWED on the SRAD number line).
 *   · COTS GPS sits above the pit channels: FW channels carry A + B timing
 *     (two teams per frequency); AIM + Fluctus get reserved columns where
 *     their default frequencies overlap the FW grid, in rough proportion to
 *     the PR 2 fleet mix; Swifts hop within the COTS band (no fixed slot).
 *   · 70cm is deliberately NOT here — that plan is finished offline before
 *     the event.
 *   · 1.2–5.8 GHz can't be hard-allocated (not enough spectrum): the desk
 *     gets the on-deck teams' declared radios per band to negotiate live,
 *     plus the in-field list for reference.
 *
 * All declared hardware comes from each rocket's PR 3 radio inventory
 * (Rocket.radios); live assignment state lives on the same RadioUnit docs.
 */
import type {
  CotsGpsType,
  EventState,
  LaunchAssignment,
  RadioUnit,
  Rocket,
  RocketSection,
  Team,
} from './types';
import { salvoBoard, type SalvoStage } from './salvo';

// --- 33cm band edges (MHz) — the slightly shifted 2026 ranges ---------------
export const BAND_33 = {
  sradMin: 902.0,
  /** SRAD extends to 912 so a 10 MHz hopper (902–912) fits. */
  sradMax: 912.0,
  pitChannels: [912.1, 912.3, 912.5],
  cotsMin: 913.0,
  cotsMax: 925.0,
};

export type CotsSlotKind = 'FW-A' | 'FW-B' | 'AIM' | 'Fluctus';

export interface CotsSlot {
  id: string;
  mhz: number;
  kind: CotsSlotKind;
}

/** Special pseudo-slot for Swift trackers: they hop across the COTS band. */
export const SWIFT_HOP_SLOT = 'swift-hop';

const FW_STEP = 0.6; // MHz between COTS channels
const AIM_COLUMNS = new Set([2, 6, 10, 14]); // reserved where AIM defaults overlap FW
const FLUCTUS_COLUMNS = new Set([4, 12, 17]); // reserved where Fluctus defaults overlap FW

/** The fixed COTS slot grid: FW A/B pairs with AIM + Fluctus columns carved out. */
export function cotsSlots(): CotsSlot[] {
  const out: CotsSlot[] = [];
  const cols = Math.floor((BAND_33.cotsMax - BAND_33.cotsMin) / FW_STEP) + 1;
  for (let i = 0; i < cols; i++) {
    const mhz = Number((BAND_33.cotsMin + i * FW_STEP).toFixed(1));
    if (AIM_COLUMNS.has(i)) out.push({ id: `aim-${mhz}`, mhz, kind: 'AIM' });
    else if (FLUCTUS_COLUMNS.has(i)) out.push({ id: `fluctus-${mhz}`, mhz, kind: 'Fluctus' });
    else {
      out.push({ id: `fw-${mhz}-a`, mhz, kind: 'FW-A' });
      out.push({ id: `fw-${mhz}-b`, mhz, kind: 'FW-B' });
    }
  }
  return out;
}

/** Which slot kinds a given COTS GPS type may take. */
export function slotKindsFor(gps?: CotsGpsType): CotsSlotKind[] {
  switch (gps) {
    case 'FW':
      return ['FW-A', 'FW-B'];
    case 'AIM':
      return ['AIM'];
    case 'Fluctus':
      return ['Fluctus'];
    default:
      return [];
  }
}

export const HIGH_BANDS = [1.2, 2.4, 3.3, 5.2, 5.8] as const;

export const SECTION_LABELS: Record<RocketSection, string> = {
  rocket: 'Rocket',
  booster: 'Booster',
  payload: 'Payload',
};

// --- Derived console model ---------------------------------------------------

export interface FreqUnitRef {
  team: Team;
  rocket: Rocket;
  assignment?: LaunchAssignment;
  stage: SalvoStage;
  unit: RadioUnit;
}

export interface FreqTeamRow {
  team: Team;
  rocket: Rocket;
  assignment?: LaunchAssignment;
  stage: SalvoStage;
  /** Sections that need 33cm tracker allocations (from PR 3). */
  cotsUnits: RadioUnit[];
  sradUnits: RadioUnit[];
  highUnits: RadioUnit[];
}

export interface SradPlacement extends FreqUnitRef {
  centerMhz: number;
  loMhz: number;
  hiMhz: number;
  /** Overlaps another active SRAD placement (allowed, but shown). */
  overlaps: boolean;
}

export interface FreqBoardModel {
  /** Teams the desk allocates for: the hand-built on-deck salvo… */
  onDeck: FreqTeamRow[];
  /** …and everything launched-but-not-recovered (freqs still hot in the field). */
  inField: FreqTeamRow[];
  slots: (CotsSlot & { holder?: FreqUnitRef })[];
  swiftHoppers: FreqUnitRef[];
  srad: SradPlacement[];
  /** Active high-band units per GHz band for the on-deck salvo. */
  bandCounts: Record<string, number>;
}

function teamRow(entryLike: { team: Team; rocket?: Rocket; assignment?: LaunchAssignment; stage: SalvoStage }): FreqTeamRow | null {
  const rocket = entryLike.rocket;
  if (!rocket) return null;
  const units = rocket.radios ?? [];
  return {
    team: entryLike.team,
    rocket,
    assignment: entryLike.assignment,
    stage: entryLike.stage,
    cotsUnits: units.filter((u) => u.kind === 'cots_gps'),
    sradUnits: units.filter((u) => u.kind === 'srad_900'),
    highUnits: units.filter((u) => (u.kind === 'video' || u.kind === 'telemetry') && u.bandGhz),
  };
}

export function freqBoard(s: EventState): FreqBoardModel {
  const board = salvoBoard(s);

  const onDeck = board.entries
    .filter((e) => e.stage === 'on_deck' || e.stage === 'on_pad')
    .map(teamRow)
    .filter((r): r is FreqTeamRow => !!r);
  const inField = board.entries
    .filter((e) => e.stage === 'launched' || (e.stage === 'recovered' && e.flight?.recoveryStatus === 'not_recovered'))
    .map(teamRow)
    .filter((r): r is FreqTeamRow => !!r);

  // Slot occupancy + SRAD placements scan the WHOLE fleet — an assignment
  // stays live until the section is recovered and the frequency surrendered.
  const refs: FreqUnitRef[] = [];
  for (const e of board.entries) {
    if (!e.rocket?.radios?.length) continue;
    for (const unit of e.rocket.radios) {
      refs.push({ team: e.team, rocket: e.rocket, assignment: e.assignment, stage: e.stage, unit });
    }
  }
  const active = refs.filter((r) => !r.unit.surrenderedAt);

  const slots = cotsSlots().map((slot) => ({
    ...slot,
    holder: active.find((r) => r.unit.assignedSlotId === slot.id),
  }));
  const swiftHoppers = active.filter((r) => r.unit.assignedSlotId === SWIFT_HOP_SLOT);

  const sradActive = active.filter((r) => r.unit.kind === 'srad_900' && r.unit.assignedMhz);
  const srad: SradPlacement[] = sradActive.map((r) => {
    const bw = r.unit.bandwidthMhz ?? 0.1;
    const centerMhz = r.unit.assignedMhz!;
    return { ...r, centerMhz, loMhz: centerMhz - bw / 2, hiMhz: centerMhz + bw / 2, overlaps: false };
  });
  for (const a of srad) {
    a.overlaps = srad.some((b) => b !== a && a.loMhz < b.hiMhz && b.loMhz < a.hiMhz);
  }

  const bandCounts: Record<string, number> = {};
  for (const row of onDeck) {
    for (const u of row.highUnits) {
      if (u.surrenderedAt) continue;
      const key = String(u.bandGhz);
      bandCounts[key] = (bandCounts[key] ?? 0) + 1;
    }
  }

  return { onDeck, inField, slots, swiftHoppers, srad, bandCounts };
}
