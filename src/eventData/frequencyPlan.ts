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
  /**
   * Pit channel — 912.600, where the FW / AIM / Fluctus default frequencies
   * overlap (same idea as the old pit range, one clean channel now).
   */
  pitChannels: [912.6],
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
const AIM_COLUMNS = new Set([2, 6, 10, 14]); // AIM defaults overlap FW here
const FLUCTUS_COLUMNS = new Set([4, 12, 17]); // Fluctus defaults overlap FW here

/**
 * Frequencies that can host an AIM (or Fluctus) unit — their defaults land on
 * these FW channels. Used by both the grid and its mutual-exclusion check.
 */
export function cotsSpecialAt(): Record<number, 'AIM' | 'Fluctus'> {
  const map: Record<number, 'AIM' | 'Fluctus'> = {};
  const cols = Math.floor((BAND_33.cotsMax - BAND_33.cotsMin) / FW_STEP) + 1;
  for (let i = 0; i < cols; i++) {
    const mhz = Number((BAND_33.cotsMin + i * FW_STEP).toFixed(1));
    if (AIM_COLUMNS.has(i)) map[mhz] = 'AIM';
    else if (FLUCTUS_COLUMNS.has(i)) map[mhz] = 'Fluctus';
  }
  return map;
}

/**
 * The COTS slot grid. Every frequency carries an FW A + B pair; the AIM /
 * Fluctus channels overlap the FW grid where their defaults land, so those
 * frequencies ALSO offer an AIM (or Fluctus) slot. FW and AIM/Fluctus at the
 * SAME frequency are mutually exclusive — assigning one blocks the other
 * (computed in freqBoard, rendered as "not available").
 */
export function cotsSlots(): CotsSlot[] {
  const out: CotsSlot[] = [];
  const special = cotsSpecialAt();
  const cols = Math.floor((BAND_33.cotsMax - BAND_33.cotsMin) / FW_STEP) + 1;
  for (let i = 0; i < cols; i++) {
    const mhz = Number((BAND_33.cotsMin + i * FW_STEP).toFixed(1));
    out.push({ id: `fw-${mhz}-a`, mhz, kind: 'FW-A' });
    out.push({ id: `fw-${mhz}-b`, mhz, kind: 'FW-B' });
    if (special[mhz] === 'AIM') out.push({ id: `aim-${mhz}`, mhz, kind: 'AIM' });
    else if (special[mhz] === 'Fluctus') out.push({ id: `fluctus-${mhz}`, mhz, kind: 'Fluctus' });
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

/** A COTS grid cell: its plan slot, who holds it, and whether it's blocked. */
export type FreqSlotCell = CotsSlot & {
  holder?: FreqUnitRef;
  /** Unavailable because the OTHER kind is assigned at this frequency
   * (FW ⇄ AIM/Fluctus are mutually exclusive on one channel). */
  blocked?: boolean;
};

export interface FreqBoardModel {
  /** Teams the desk allocates for: the hand-built on-deck salvo… */
  onDeck: FreqTeamRow[];
  /** …and everything launched-but-not-recovered (freqs still hot in the field). */
  inField: FreqTeamRow[];
  /** Passed FFSR, in the launch queue — pre-assign case-by-case if spectrum allows. */
  queued: FreqTeamRow[];
  slots: FreqSlotCell[];
  swiftHoppers: FreqUnitRef[];
  srad: SradPlacement[];
  /** Active high-band units per GHz band for the on-deck salvo. */
  bandCounts: Record<string, number>;
}

/** Short transmitter label — the number the team gave on its PR 3 TX list. */
export function txLabel(unit: RadioUnit): string {
  return unit.txNumber ? `TX ${unit.txNumber}` : unit.kind === 'cots_gps' ? 'COTS' : 'TX';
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
  // Passed FFSR, in the launch queue — the desk MAY pre-assign these so a team
  // has time to reprogram before it is ever on deck, but only case-by-case if
  // spectrum is free (see the collapsible "Complete" rail).
  const queued = board.entries
    .filter((e) => e.stage === 'ffsr_complete')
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

  const rawSlots = cotsSlots().map((slot) => ({
    ...slot,
    holder: active.find((r) => r.unit.assignedSlotId === slot.id),
  }));
  // Mutual exclusion on a single frequency: an FW A/B holder blocks the AIM/
  // Fluctus cell at that MHz, and an AIM/Fluctus holder blocks the FW cells.
  const fwHeldAt = new Set(rawSlots.filter((s) => s.holder && (s.kind === 'FW-A' || s.kind === 'FW-B')).map((s) => s.mhz));
  const specialHeldAt = new Set(rawSlots.filter((s) => s.holder && (s.kind === 'AIM' || s.kind === 'Fluctus')).map((s) => s.mhz));
  const slots: FreqSlotCell[] = rawSlots.map((s) => {
    const isFw = s.kind === 'FW-A' || s.kind === 'FW-B';
    const blocked = !s.holder && (isFw ? specialHeldAt.has(s.mhz) : fwHeldAt.has(s.mhz));
    return { ...s, blocked };
  });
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

  return { onDeck, inField, queued, slots, swiftHoppers, srad, bandCounts };
}
