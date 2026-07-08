/**
 * Rocket / team state timeline — a READ-ONLY derivation that merges the events
 * already scattered across EventState (registration, fees, checkpoints, launch-ops
 * stamps, pad, flight, recovery, score) into one chronological list the team
 * dashboard can render. No new entity, no persistence — pure over EventState.
 */
import type { EventState, ISODate } from './types';
import {
  assignmentForTeam,
  checkpointHistoryForTeam,
  feesForTeam,
  flightForTeam,
} from './selectors';

export type TimelineKind =
  | 'registration'
  | 'fee'
  | 'checkpoint'
  | 'ops'
  | 'pad'
  | 'flight'
  | 'recovery'
  | 'score';

export type TimelineTone = 'ok' | 'warn' | 'info' | 'pending';

export interface TimelineItem {
  at?: ISODate;
  kind: TimelineKind;
  label: string;
  detail?: string;
  tone?: TimelineTone;
}

function fmtFt(n?: number): string | undefined {
  return typeof n === 'number' ? `${n.toLocaleString()} ft` : undefined;
}

export function buildTeamTimeline(s: EventState, teamId: string): TimelineItem[] {
  const items: TimelineItem[] = [];
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return items;

  // --- Registration / approval ---
  items.push({ at: team.createdAt, kind: 'registration', label: 'Team registered', tone: 'info' });
  if (team.registrationStatus === 'registered' || team.approvedForBroadcast) {
    items.push({ at: team.updatedAt, kind: 'registration', label: 'Registration approved', tone: 'ok' });
  } else if (team.registrationStatus === 'withdrawn') {
    items.push({ at: team.updatedAt, kind: 'registration', label: 'Team withdrawn', tone: 'warn' });
  }

  // --- Fees ---
  for (const line of feesForTeam(s, teamId)) {
    if (line.status === 'paid') {
      items.push({ at: line.payment?.paidAt, kind: 'fee', label: `${line.fee.label} paid`, detail: `$${line.fee.amount.toLocaleString()}`, tone: 'ok' });
    } else if (line.status === 'refunded') {
      items.push({ at: line.payment?.refundedAt, kind: 'fee', label: `${line.fee.label} refunded`, tone: 'warn' });
    }
  }

  // --- Checkpoints (build progress + safety review) ---
  for (const cs of checkpointHistoryForTeam(s, teamId)) {
    const cp = (s.checkpoints ?? []).find((c) => c.id === cs.checkpointId);
    const name = cp?.name ?? cs.checkpointKey;
    if (cs.submittedAt) {
      items.push({ at: cs.submittedAt, kind: 'checkpoint', label: `${name} submitted`, tone: 'info' });
    }
    if (cs.reviewedAt) {
      const tone: TimelineTone = cs.status === 'passed' || cs.status === 'scored' ? 'ok' : cs.status === 'failed' ? 'warn' : 'info';
      const verb = cs.status === 'passed' ? 'passed' : cs.status === 'failed' ? 'failed' : cs.status === 'changes_requested' ? 'needs changes' : 'reviewed';
      items.push({ at: cs.reviewedAt, kind: 'checkpoint', label: `${name} ${verb}`, detail: cs.reviewNote, tone });
    }
  }

  // --- Launch-ops stamps (check-in → safety → queue → pad → launch → recovery) ---
  const assignment = assignmentForTeam(s, teamId);
  const pipeline = (s.opsPipelines ?? [])[0];
  if (assignment?.opsStamps && pipeline) {
    for (const step of pipeline.steps) {
      const at = step.stampKey ? assignment.opsStamps[step.stampKey] : undefined;
      if (at) items.push({ at, kind: 'ops', label: step.label, tone: 'ok' });
    }
    for (const hold of assignment.opsHolds ?? []) {
      items.push({ at: hold.at, kind: 'ops', label: 'On hold', detail: hold.note, tone: 'warn' });
    }
  }

  // --- Pad assignment (current) ---
  const pad = s.pads.find((p) => p.currentTeamId === teamId);
  if (pad) {
    items.push({ kind: 'pad', label: `On pad ${pad.label}`, detail: pad.status, tone: 'info' });
  }

  // --- Flight result / altitude / recovery ---
  const flight = flightForTeam(s, teamId);
  if (flight) {
    if (flight.launchTime) {
      items.push({ at: flight.launchTime, kind: 'flight', label: 'Launched', detail: fmtFt(flight.actualAltitudeFt ?? flight.expectedAltitudeFt), tone: 'ok' });
    }
    const official = flight.officialAltitudeFt ?? flight.actualAltitudeFt;
    if (official != null) {
      items.push({ at: flight.launchTime, kind: 'flight', label: 'Apogee recorded', detail: fmtFt(official), tone: 'info' });
    }
    if (flight.recoveryStatus) {
      const tone: TimelineTone = flight.recoveryStatus === 'recovered' ? 'ok' : flight.recoveryStatus === 'failed' || flight.recoveryStatus === 'not_recovered' ? 'warn' : 'pending';
      items.push({ kind: 'recovery', label: `Recovery: ${flight.recoveryStatus.replace(/_/g, ' ')}`, detail: flight.resultNotes, tone });
    }
  }

  // --- Score published ---
  const ts = (s.teamScores ?? []).find((x) => x.teamId === teamId);
  if (ts?.published) {
    items.push({ at: ts.publishedAt, kind: 'score', label: 'Score published', detail: ts.computed ? `${Math.round(ts.computed.finalScore)} / 1000` : undefined, tone: 'ok' });
  }

  // Sort by timestamp; undated items (current pad / recovery) sink to the end.
  return items.sort((a, b) => {
    if (!a.at && !b.at) return 0;
    if (!a.at) return 1;
    if (!b.at) return -1;
    return a.at.localeCompare(b.at);
  });
}
