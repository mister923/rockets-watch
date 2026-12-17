import type {
  EventState,
  Flight,
  LaunchAssignment,
  LaunchPad,
  MediaAsset,
  PadView,
  Rocket,
  Team,
  TeamView,
} from './types';

/**
 * Pure selectors that turn normalised EventState into the denormalised shapes
 * graphics consume. Keeping these here (not in components) is what keeps every
 * template data-driven and the same across controller / overlay / dev-preview.
 */

export function teamById(s: EventState, id?: string): Team | undefined {
  return id ? s.teams.find((t) => t.id === id) : undefined;
}

export function rocketById(s: EventState, id?: string): Rocket | undefined {
  return id ? s.rockets.find((r) => r.id === id) : undefined;
}

export function rocketForTeam(s: EventState, teamId?: string): Rocket | undefined {
  return teamId ? s.rockets.find((r) => r.teamId === teamId) : undefined;
}

export function padById(s: EventState, id?: string): LaunchPad | undefined {
  return id ? s.pads.find((p) => p.id === id) : undefined;
}

export function flightById(s: EventState, id?: string): Flight | undefined {
  return id ? s.flights.find((f) => f.id === id) : undefined;
}

export function mediaUrl(s: EventState, id?: string, approvedOnly = true): string | undefined {
  if (!id) return undefined;
  const m = s.media.find((a) => a.id === id);
  if (!m) return undefined;
  if (approvedOnly && !m.approvedForBroadcast) return undefined;
  return m.url;
}

export function mediaById(s: EventState, id?: string): MediaAsset | undefined {
  return id ? s.media.find((a) => a.id === id) : undefined;
}

/** Full identity bundle for a team (+ its hero rocket + resolved image URLs). */
export function teamView(s: EventState, teamId?: string, rocketId?: string): TeamView | null {
  const team = teamById(s, teamId);
  if (!team) return null;
  const rocket = rocketById(s, rocketId) ?? rocketForTeam(s, team.id);
  return {
    team,
    rocket,
    teamPhotoUrl: mediaUrl(s, team.teamPhotoId),
    rocketPhotoUrl: mediaUrl(s, rocket?.rocketPhotoId ?? team.rocketPhotoId),
    logoUrl: mediaUrl(s, team.logoId),
  };
}

export function padView(s: EventState, padId?: string): PadView | null {
  const pad = padById(s, padId);
  if (!pad) return null;
  const team = teamById(s, pad.currentTeamId);
  const rocket = rocketById(s, pad.currentRocketId) ?? rocketForTeam(s, team?.id);
  return {
    pad,
    team,
    rocket,
    teamPhotoUrl: mediaUrl(s, team?.teamPhotoId),
    rocketPhotoUrl: mediaUrl(s, rocket?.rocketPhotoId),
  };
}

export function allPadViews(s: EventState): PadView[] {
  return s.pads.map((p) => padView(s, p.id)!).filter(Boolean);
}

/** Queue ordered by position, excluding pad-assigned / completed states. */
export function queueAssignments(s: EventState): LaunchAssignment[] {
  const queued: LaunchAssignment['status'][] = ['waiting', 'queued', 'on_deck'];
  return s.assignments
    .filter((a) => queued.includes(a.status))
    .sort((a, b) => (a.queuePosition ?? 999) - (b.queuePosition ?? 999));
}

export function onDeckAssignment(s: EventState): LaunchAssignment | undefined {
  return s.assignments.find((a) => a.status === 'on_deck')
    ?? queueAssignments(s)[0];
}

export function launchedFlights(s: EventState): Flight[] {
  const done: Flight['status'][] = ['launched', 'recovered', 'complete', 'scrubbed', 'failed'];
  return s.flights.filter((f) => done.includes(f.status));
}

/** The altitude to show for a flight: the official figure first, then the field reading. */
export function achievedAltitude(f: Flight): string | undefined {
  const feet = (n?: number) => (n != null ? `${Math.round(n).toLocaleString('en-US')} FT` : undefined);
  return f.officialAltitude || feet(f.officialAltitudeFt) || f.actualAltitude || feet(f.actualAltitudeFt);
}

/** Results sorted best-altitude-first (official → actual → expected fallback). */
export function resultsRanked(s: EventState): Flight[] {
  const alt = (f: Flight) => f.officialAltitudeFt ?? f.actualAltitudeFt ?? -1;
  return [...launchedFlights(s)].sort((a, b) => alt(b) - alt(a));
}

export interface LeaderRow {
  rank: number;
  team: Team;
  rocket?: Rocket;
  expectedFt?: number;
  actualFt?: number;
  scoreValue?: number;
  flight?: Flight;
}

/**
 * Division leaderboard. `metric` decides the sort key; rows with the metric
 * present sort first, ties broken by score then team number. `ranked` leaves out
 * teams that have no value for the metric yet.
 */
export function leaderboard(
  s: EventState,
  opts: { division?: string; metric?: 'actual' | 'expected' | 'score'; ranked?: boolean } = {},
): LeaderRow[] {
  const metric = opts.metric ?? 'actual';
  const rows = s.teams
    .filter((t) => (opts.division ? t.division === opts.division : true))
    .map((team) => {
      const rocket = rocketForTeam(s, team.id);
      const flight = s.flights.find((f) => f.teamId === team.id);
      return {
        team,
        rocket,
        flight,
        expectedFt: rocket?.expectedAltitudeFt,
        actualFt: flight?.officialAltitudeFt ?? flight?.actualAltitudeFt,
        scoreValue: flight?.scoreValue,
      };
    });

  const key = (r: (typeof rows)[number]) =>
    metric === 'score' ? r.scoreValue : metric === 'expected' ? r.expectedFt : r.actualFt;

  rows.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka == null && kb == null) return 0;
    if (ka == null) return 1;
    if (kb == null) return -1;
    return kb - ka;
  });

  return rows.filter((r) => !opts.ranked || key(r) != null).map((r, i) => ({ rank: i + 1, ...r }));
}

export function divisions(s: EventState): string[] {
  return Array.from(new Set(s.teams.map((t) => t.division).filter(Boolean) as string[])).sort();
}

export function pendingSubmissions(s: EventState): number {
  return s.submissions.filter((sub) => sub.status === 'pending').length;
}

// ---------------------------------------------------------------------------
// Per-team read selectors — used by the team dashboard (all pure reads).
// ---------------------------------------------------------------------------

export function assignmentForTeam(s: EventState, teamId?: string): LaunchAssignment | undefined {
  return teamId ? s.assignments.find((a) => a.teamId === teamId) : undefined;
}

/** The team's latest flight (by launch time). */
export function flightForTeam(s: EventState, teamId?: string): Flight | undefined {
  if (!teamId) return undefined;
  return s.flights
    .filter((f) => f.teamId === teamId)
    .sort((a, b) => (b.launchTime ?? '').localeCompare(a.launchTime ?? ''))[0];
}

export function paymentsForTeam(s: EventState, teamId?: string) {
  return teamId ? (s.payments ?? []).filter((p) => p.teamId === teamId) : [];
}

export interface FeeLine {
  fee: import('./types').Fee;
  payment?: import('./types').Payment;
  status: import('./types').PaymentStatus;
}

/** Join the event's fee schedule with this team's payment rows. */
export function feesForTeam(s: EventState, teamId?: string): FeeLine[] {
  const payments = paymentsForTeam(s, teamId);
  return (s.fees ?? []).map((fee) => {
    const payment = payments.find((p) => p.feeKey === fee.key || p.feeId === fee.id);
    return { fee, payment, status: payment?.status ?? 'unpaid' };
  });
}

export function checkpointHistoryForTeam(s: EventState, teamId?: string) {
  return teamId ? (s.checkpointSubmissions ?? []).filter((cs) => cs.teamId === teamId) : [];
}
