import { useMemo, useState, type CSSProperties } from 'react';
import '../styles/spectator.css';
import { useEventState } from '../eventData/useEventState';
import { padsByGroup } from '../eventData/pads';
import { searchTeams } from '../lib/fuzzy';
import { teamCategoryText } from '../lib/display';
import {
  allPadViews,
  divisions,
  mediaUrl,
  onDeckAssignment,
  queueAssignments,
  resultsRanked,
  rocketForTeam,
  teamById,
} from '../eventData/selectors';
import type {
  EventState,
  Flight,
  PadGroup,
  PadStatus,
  PadView,
  RangeStatus,
  RecoveryStatus,
  Rocket,
  Team,
} from '../eventData/types';
import { TeamRocketShowcase } from '../graphics3d/TeamRocketShowcase';
import { SpectatorFlightChart } from './SpectatorFlightChart';
import { useWeather, compass } from '../weather/useWeather';
import { skySummary, windDisplay, windUnitLabel } from '../weather/templateData';
import { DEFAULT_WEATHER } from '../weather/types';
import type { WeatherReading } from '../weather/types';

/* -------------------------------------------------------------------------- */
/* Labels + status helpers                                                    */
/* -------------------------------------------------------------------------- */

const RANGE_LABELS: Record<RangeStatus, string> = {
  range_open: 'Range Open',
  range_hold: 'Range Hold',
  loading_pad: 'Loading Pad',
  recovery: 'Recovery',
  wind_check: 'Wind Check',
  weather_hold: 'Weather Hold',
  next_launch: 'Next Launch',
  lunch_break: 'Lunch Break',
  awards_soon: 'Awards Soon',
};

/** Maps any status string to a colour tone class. */
function toneFor(status: string): 'go' | 'hold' | 'launched' | 'recovered' | 'neutral' {
  switch (status) {
    case 'range_open':
    case 'ready':
    case 'next_launch':
      return 'go';
    case 'range_hold':
    case 'hold':
    case 'weather_hold':
    case 'wind_check':
    case 'loading':
    case 'loading_pad':
    case 'assigned':
    case 'on_deck':
      return 'hold';
    case 'launched':
    case 'failed':
    case 'scrubbed':
      return 'launched';
    case 'recovered':
    case 'recovery':
    case 'complete':
      return 'recovered';
    default:
      return 'neutral';
  }
}

function prettify(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const RECOVERY_LABELS: Record<RecoveryStatus, string> = {
  pending: 'Recovery Pending',
  in_progress: 'Recovery In Progress',
  recovered: 'Recovered',
  awaiting_data: 'Awaiting Data',
  failed: 'Not Recovered',
  not_recovered: 'Not Recovered',
};

/** Pad statuses worth surfacing to spectators (active on the line). */
const ACTIVE_PAD_STATUSES: PadStatus[] = ['loading', 'ready', 'hold'];

const PAD_STATUS_LABELS: Record<PadStatus, string> = {
  open: 'Open',
  assigned: 'Assigned',
  loading: 'Loading',
  ready: 'Ready',
  hold: 'Hold',
  launched: 'Launched',
  scrubbed: 'Scrubbed',
};

/* -------------------------------------------------------------------------- */
/* Small presentational helpers                                               */
/* -------------------------------------------------------------------------- */

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function altText(r?: Rocket): string {
  if (!r) return '—';
  return r.expectedAltitude || (r.expectedAltitudeFt ? `${r.expectedAltitudeFt.toLocaleString()} FT` : '—');
}

function locationText(t: Team): string {
  return [t.city, t.state, t.country].filter(Boolean).join(', ');
}

function StatusChip({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`sp-chip sp-tone-${toneFor(status)}`}>
      <span className="sp-chip-dot" />
      {label ?? prettify(status)}
    </span>
  );
}

function formatObsTime(ms?: number): string | null {
  if (!ms) return null;
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function WeatherValue({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="sp-weather-metric">
      <span className="sp-weather-label">{label}</span>
      <span className="sp-weather-value">{value}</span>
      {detail ? <span className="sp-weather-detail">{detail}</span> : null}
    </div>
  );
}

function TeamAvatar({ url, name, size }: { url?: string; name: string; size: 'sm' | 'lg' }) {
  const [missing, setMissing] = useState('');
  return url && missing !== url ? (
    <img className={`sp-avatar sp-avatar-${size}`} src={url} alt="" loading="lazy" onError={() => setMissing(url)} />
  ) : (
    <div className={`sp-avatar sp-avatar-${size} sp-avatar-fallback`} aria-hidden>
      {initials(name)}
    </div>
  );
}

/** A photo that disappears instead of leaving a broken frame when its file is gone. */
function Photo({ className, src, alt }: { className: string; src: string; alt: string }) {
  const [missing, setMissing] = useState('');
  return missing === src ? null : <img className={className} src={src} alt={alt} loading="lazy" onError={() => setMissing(src)} />;
}

/* -------------------------------------------------------------------------- */
/* Section 0 — ON THE RANGE (physical pad map)                                */
/* -------------------------------------------------------------------------- */

function rangeFallbackReading(state: EventState): WeatherReading | null {
  if (state.range.temperatureF == null && state.range.windKt == null && !state.range.ceiling) {
    return null;
  }
  return {
    stationId: 'range',
    tempF: state.range.temperatureF,
    windKt: state.range.windKt,
    skyConditions: state.range.ceiling ? [{ cover: state.range.ceiling }] : undefined,
  };
}

function WeatherSection({ state }: { state: EventState }) {
  const { snapshot, error, loading } = useWeather(DEFAULT_WEATHER, 90_000);
  const fallback = rangeFallbackReading(state);
  const reading = snapshot?.reading ?? fallback;
  const source = snapshot
    ? snapshot.source === 'metar'
      ? 'METAR'
      : snapshot.source === 'forecast'
        ? 'Forecast'
        : 'METAR + forecast'
    : fallback
      ? 'Range update'
      : loading
        ? 'Loading'
        : 'Unavailable';

  const observed = formatObsTime(reading?.observedAtMs ?? snapshot?.fetchedAtMs);
  const wind = windDisplay(reading?.windKt, 'mph');
  const gust = reading?.gustKt != null ? windDisplay(reading.gustKt, 'mph') : undefined;
  const sky = reading ? skySummary(reading) : '—';
  const station =
    reading?.stationName ||
    (reading?.stationId === 'range' ? DEFAULT_WEATHER.locationLabel : reading?.stationId) ||
    DEFAULT_WEATHER.locationLabel;

  return (
    <section className="sp-weather-strip" aria-labelledby="sp-weather-h" aria-live="polite">
      <div className="sp-weather-copy">
        <span className="sp-weather-kicker">Current Conditions</span>
        <h2 id="sp-weather-h">{DEFAULT_WEATHER.locationLabel}</h2>
        <span className="sp-weather-source">
          {station} · {source}
          {observed ? ` · ${observed}` : ''}
        </span>
      </div>

      <div className="sp-weather-grid">
        <WeatherValue label="Temp" value={reading?.tempF != null ? `${reading.tempF}°F` : '—'} />
        <WeatherValue
          label="Wind"
          value={reading?.windKt != null ? `${wind} ${windUnitLabel('mph')}` : '—'}
          detail={reading?.windKt != null ? `${compass(reading.windDirDeg)}${gust ? ` · Gust ${gust}` : ''}` : undefined}
        />
        <WeatherValue label="Sky" value={sky} detail={reading?.visibilityMi != null ? `${reading.visibilityMi} mi vis` : undefined} />
      </div>

      {!reading && error ? <span className="sp-weather-error">Weather feed unavailable</span> : null}
    </section>
  );
}

/** Display order + spectator-facing names for each physical pad group. */
const PAD_GROUP_META: { group: PadGroup; label: string }[] = [
  { group: 'solid', label: 'Solids' },
  { group: 'hybrid', label: 'Hybrids' },
  { group: 'multistage', label: 'Multi-Stage' },
];

/** Columns each group's bank grid lays its pads out in (mirrors the field). */
const PAD_GROUP_COLS: Record<PadGroup, number> = { solid: 2, hybrid: 2, multistage: 3 };

/** One pad in the range map — shows its status and whoever's loaded on it. */
function PadTile({ pv }: { pv: PadView }) {
  const { pad, team } = pv;
  // A pad keeps its last status after the rocket has gone; with nobody on it, it is open.
  const vacant = !team;
  const tone = vacant ? 'neutral' : toneFor(pad.status);
  const title = `${pad.displayName} — ${vacant ? 'Open' : PAD_STATUS_LABELS[pad.status]}${
    team ? ` · #${team.teamNumber} ${team.teamName}` : ''
  }`;

  return (
    <div
      className={`sp-pad sp-pad-${tone}${team ? ' sp-pad-on' : ''}${vacant ? ' sp-pad-vacant' : ''}`}
      title={title}
    >
      <div className="sp-pad-top">
        <span className="sp-pad-label">{pad.label}</span>
        <span className="sp-pad-dot" />
      </div>
      {team ? (
        <div className="sp-pad-body">
          <span className="sp-pad-teamno">#{team.teamNumber}</span>
          <span className="sp-pad-teamname">{team.teamName}</span>
          <span className="sp-pad-statusword">{PAD_STATUS_LABELS[pad.status]}</span>
        </div>
      ) : (
        <span className="sp-pad-vacant-label">Open</span>
      )}
    </div>
  );
}

function RangeMapSection({ state }: { state: EventState }) {
  const grouped = useMemo(() => padsByGroup(state.pads), [state.pads]);
  const viewByPad = useMemo(() => {
    const m = new Map<string, PadView>();
    for (const pv of allPadViews(state)) m.set(pv.pad.id, pv);
    return m;
  }, [state]);

  const groups = PAD_GROUP_META.filter(
    (g) => Object.keys(grouped[g.group] ?? {}).length > 0,
  );
  if (groups.length === 0) return null;

  const onLine = state.pads.filter((p) => p.currentTeamId && ACTIVE_PAD_STATUSES.includes(p.status)).length;

  return (
    <section className="sp-section" aria-labelledby="sp-range-h">
      <div className="sp-section-head">
        <h2 id="sp-range-h">On the Range</h2>
        <span className="sp-count">
          {state.pads.length} pads · {onLine} on the line
        </span>
      </div>

      <div className="sp-rangemap">
        {groups.map(({ group, label }) => {
          const banks = grouped[group];
          const bankKeys = Object.keys(banks).sort();
          const total = bankKeys.reduce((n, b) => n + banks[b].length, 0);
          const gridStyle = { '--pad-cols': String(PAD_GROUP_COLS[group]) } as CSSProperties;
          return (
            <div className="sp-padgroup" key={group}>
              <div className="sp-padgroup-head">
                <span className="sp-padgroup-name">{label}</span>
                <span className="sp-padgroup-sub">{total} pads</span>
              </div>
              <div className="sp-banks">
                {bankKeys.map((bank) => (
                  <div className="sp-bank" key={bank}>
                    {bank !== '—' && <div className="sp-bank-head">Bank {bank}</div>}
                    <div className="sp-pad-grid" style={gridStyle}>
                      {banks[bank]
                        .slice()
                        .sort((a, b) => (a.padNumber ?? 0) - (b.padNumber ?? 0))
                        .map((pad) => (
                          <PadTile key={pad.id} pv={viewByPad.get(pad.id) ?? ({ pad } as PadView)} />
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="sp-pad-legend" aria-hidden>
        <span className="sp-legend-item sp-pad-go">
          <span className="sp-pad-dot" />Ready
        </span>
        <span className="sp-legend-item sp-pad-hold">
          <span className="sp-pad-dot" />Loading / Hold
        </span>
        <span className="sp-legend-item sp-pad-launched">
          <span className="sp-pad-dot" />Launched
        </span>
        <span className="sp-legend-item sp-pad-vacant">
          <span className="sp-pad-dot" />Open
        </span>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Section 1 — UP NEXT                                                        */
/* -------------------------------------------------------------------------- */

interface UpNextEntry {
  key: string;
  team: Team;
  rocket?: Rocket;
  padLabel?: string;
  status: string;
  position?: number;
  onDeck: boolean;
}

function buildUpNext(state: EventState): UpNextEntry[] {
  const onDeck = onDeckAssignment(state);
  const entries: UpNextEntry[] = [];
  const seenTeams = new Set<string>();

  // Pads currently active on the line (loading / ready / hold) come first.
  for (const pv of allPadViews(state)) {
    if (!ACTIVE_PAD_STATUSES.includes(pv.pad.status) || !pv.team) continue;
    seenTeams.add(pv.team.id);
    entries.push({
      key: `pad-${pv.pad.id}`,
      team: pv.team,
      rocket: pv.rocket ?? rocketForTeam(state, pv.team.id),
      padLabel: pv.pad.label,
      status: pv.pad.status,
      onDeck: onDeck?.teamId === pv.team.id,
    });
  }

  // Then the queue, skipping any team already shown on a pad.
  for (const a of queueAssignments(state)) {
    const team = teamById(state, a.teamId);
    if (!team || seenTeams.has(team.id)) continue;
    seenTeams.add(team.id);
    const pad = a.padId ? state.pads.find((p) => p.id === a.padId) : undefined;
    entries.push({
      key: `q-${a.id}`,
      team,
      rocket: rocketForTeam(state, team.id),
      padLabel: pad?.label,
      status: a.status,
      position: a.queuePosition,
      onDeck: onDeck?.id === a.id,
    });
  }

  // On-deck floats to the top, then by queue position, pads (no position) first.
  return entries.sort((a, b) => {
    if (a.onDeck !== b.onDeck) return a.onDeck ? -1 : 1;
    return (a.position ?? -1) - (b.position ?? -1);
  });
}

function UpNextSection({ state }: { state: EventState }) {
  const entries = useMemo(() => buildUpNext(state), [state]);

  return (
    <section className="sp-section" aria-labelledby="sp-upnext-h">
      <div className="sp-section-head">
        <h2 id="sp-upnext-h">Up Next</h2>
        <span className="sp-count">{entries.length} on the line</span>
      </div>
      {entries.length === 0 ? (
        <p className="sp-empty">No teams queued right now. Check back soon.</p>
      ) : (
        <div className="sp-upnext-grid">
          {entries.map((e, i) => (
            <article
              key={e.key}
              className={`sp-card sp-upnext-card${e.onDeck ? ' sp-ondeck' : ''}`}
              style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}
            >
              <div className="sp-upnext-top">
                <span className="sp-team-no">#{e.team.teamNumber}</span>
                {e.onDeck ? (
                  <span className="sp-ondeck-tag">On Deck</span>
                ) : e.position != null ? (
                  <span className="sp-queue-pos">Queue {e.position}</span>
                ) : null}
              </div>
              <h3 className="sp-team-name">{e.team.teamName}</h3>
              <p className="sp-uni">{e.team.universityName}</p>
              <div className="sp-upnext-meta">
                <div className="sp-stat">
                  <span className="sp-stat-label">Target</span>
                  <span className="sp-stat-value">{altText(e.rocket)}</span>
                </div>
                <div className="sp-stat">
                  <span className="sp-stat-label">Pad</span>
                  <span className="sp-stat-value">{e.padLabel ?? '—'}</span>
                </div>
              </div>
              <StatusChip status={e.status} />
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Section 2 — LAUNCHED leaderboard                                           */
/* -------------------------------------------------------------------------- */

function flightAltActual(f: Flight): string {
  return (
    f.officialAltitude ||
    f.actualAltitude ||
    (f.officialAltitudeFt ?? f.actualAltitudeFt
      ? `${(f.officialAltitudeFt ?? f.actualAltitudeFt)!.toLocaleString()} FT`
      : '—')
  );
}

function flightAltExpected(f: Flight, r?: Rocket): string {
  return (
    f.expectedAltitude ||
    (f.expectedAltitudeFt ? `${f.expectedAltitudeFt.toLocaleString()} FT` : '') ||
    altText(r)
  );
}

function LaunchedSection({ state }: { state: EventState }) {
  const flights = useMemo(() => resultsRanked(state), [state]);

  return (
    <section className="sp-section" aria-labelledby="sp-launched-h">
      <div className="sp-section-head">
        <h2 id="sp-launched-h">Launched</h2>
        <span className="sp-count">{flights.length} flown</span>
      </div>
      {flights.length === 0 ? (
        <p className="sp-empty">No flights yet today. The board fills up as rockets fly.</p>
      ) : (
        <ol className="sp-board">
          {flights.map((f, i) => {
            const team = teamById(state, f.teamId);
            const rocket = rocketForTeam(state, f.teamId);
            const isOfficial = f.officialAltitudeFt != null || !!f.officialAltitude;
            const recovery = f.recoveryStatus;
            return (
              <li
                key={f.id}
                className={`sp-board-row${i < 3 ? ` sp-podium sp-podium-${i + 1}` : ''}`}
              >
                <span className="sp-rank">{i + 1}</span>
                <div className="sp-board-team">
                  <div className="sp-board-name-line">
                    <span className="sp-team-no">#{team?.teamNumber ?? '—'}</span>
                    <span className="sp-team-name-sm">{team?.teamName ?? 'Unknown team'}</span>
                  </div>
                  <p className="sp-uni-sm">{team?.universityName ?? ''}</p>
                </div>
                <div className="sp-board-alts">
                  <div className="sp-stat sp-stat-actual">
                    <span className="sp-stat-label">{isOfficial ? 'Official' : 'Actual'}</span>
                    <span className="sp-stat-value sp-alt-big">{flightAltActual(f)}</span>
                  </div>
                  <div className="sp-stat">
                    <span className="sp-stat-label">Target</span>
                    <span className="sp-stat-value">{flightAltExpected(f, rocket)}</span>
                  </div>
                </div>
                <div className="sp-board-badges">
                  <StatusChip status={f.status} />
                  {recovery && RECOVERY_LABELS[recovery]?.toLowerCase() !== f.status ? (
                    <StatusChip status={recovery} label={RECOVERY_LABELS[recovery]} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Section 3 — LEARN ABOUT A TEAM directory                                   */
/* -------------------------------------------------------------------------- */

/** Spectator-visible teams: approved-for-broadcast if any are flagged, else active. */
function directoryTeams(state: EventState): Team[] {
  const approved = state.teams.filter((t) => t.active && t.approvedForBroadcast);
  const base = approved.length > 0 ? approved : state.teams.filter((t) => t.active);
  return [...base].sort((a, b) => {
    const na = Number(a.teamNumber);
    const nb = Number(b.teamNumber);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.teamNumber.localeCompare(b.teamNumber);
  });
}

/** Resolve a social handle or URL to an absolute link for the given platform. */
function socialHref(kind: 'website' | 'instagram' | 'twitter' | 'tiktok', v: string): string {
  const val = v.trim();
  if (/^https?:\/\//i.test(val)) return val;
  const handle = val.replace(/^@/, '');
  switch (kind) {
    case 'website':
      return `https://${val.replace(/^\/+/, '')}`;
    case 'instagram':
      return `https://instagram.com/${handle}`;
    case 'twitter':
      return `https://x.com/${handle}`;
    case 'tiktok':
      return `https://tiktok.com/@${handle}`;
  }
}

/** Full, broadcast-safe spec sheet for a rocket — prefers the richer numeric
 *  IREC progress-report fields, falling back to the free-text specs. */
function rocketSpecRows(r: Rocket): Array<[string, string]> {
  const exp = altText(r);
  const rows: Array<[string, string | undefined]> = [
    ['Length', r.length],
    ['Diameter', r.airframeDiameterMm != null ? `${r.airframeDiameterMm.toLocaleString()} mm` : r.diameter],
    ['Liftoff Weight', r.liftoffWeightKg != null ? `${r.liftoffWeightKg.toLocaleString()} kg` : r.weight],
    ['Payload Weight', r.payloadWeightKg != null ? `${r.payloadWeightKg.toLocaleString()} kg` : undefined],
    ['Fin Semispan', r.finSemispanMm != null ? `${r.finSemispanMm.toLocaleString()} mm` : undefined],
    ['Propulsion', [r.propulsionType, r.cotsOrSrad].filter(Boolean).join(' · ') || undefined],
    ['Motor', r.motorDesignation || [r.motorClass, r.motorType].filter(Boolean).join(' · ') || undefined],
    ['Motor Manufacturer', r.propulsionManufacturer],
    ['Total Impulse', r.totalImpulseNs != null ? `${Math.round(r.totalImpulseNs).toLocaleString()} N·s` : undefined],
    ['Propellant Mass', r.propellantMass],
    ['Rail Length', r.railLengthM != null ? `${r.railLengthM} m` : undefined],
    ['Exit Velocity', r.exitVelocityMs != null ? `${Math.round(r.exitVelocityMs)} m/s` : undefined],
    ['Static Stability', r.staticStabilityPct != null ? `${r.staticStabilityPct}%` : undefined],
    ['Expected Altitude', exp === '—' ? undefined : exp],
    ['Recovery System', r.recoverySystem],
    ['Drogue Descent', r.drogueDescentMs != null ? `${r.drogueDescentMs} m/s` : undefined],
    ['Main Deploy', r.mainDeployAltitudeFt != null ? `${r.mainDeployAltitudeFt.toLocaleString()} ft` : undefined],
    ['Main Descent', r.mainDescentMs != null ? `${r.mainDescentMs} m/s` : undefined],
    ['Avionics', r.avionics],
    ['Payload', r.payload],
    ['Staging', r.staging],
  ];
  return rows.filter((row): row is [string, string] => !!row[1]);
}

function TeamDetail({ state, team }: { state: EventState; team: Team }) {
  const rocket = rocketForTeam(state, team.id);
  const photo = mediaUrl(state, team.teamPhotoId);
  const logo = mediaUrl(state, team.logoId);
  const rocketPhoto = mediaUrl(state, rocket?.rocketPhotoId ?? team.rocketPhotoId);
  const loc = locationText(team);

  const ork = rocket?.ork;
  const flight = ork?.flight && ork.flight.trajectory.length > 1 ? ork.flight : undefined;
  const specs = rocket ? rocketSpecRows(rocket) : [];

  const social = team.social ?? {};
  const socialLinks: Array<{ kind: 'website' | 'instagram' | 'twitter' | 'tiktok'; label: string; value?: string }> = [
    { kind: 'website', label: 'Website', value: social.website },
    { kind: 'instagram', label: 'Instagram', value: social.instagram },
    { kind: 'twitter', label: 'X / Twitter', value: social.twitter },
    { kind: 'tiktok', label: 'TikTok', value: social.tiktok },
  ];
  const links = socialLinks.filter((l) => !!l.value);

  return (
    <div className="sp-detail">
      <div className="sp-detail-hero">
        <TeamAvatar url={photo} name={team.teamName} size="lg" />
        <div className="sp-detail-headings">
          <span className="sp-team-no">#{team.teamNumber}</span>
          <h3 className="sp-detail-name">{team.teamName}</h3>
          {team.pronunciation ? <span className="sp-pron">/{team.pronunciation}/</span> : null}
          <p className="sp-uni">{team.universityName}</p>
          {loc ? <p className="sp-detail-loc">{loc}</p> : null}
          <div className="sp-detail-tags">
            <span className="sp-division-tag sp-cat-tag">{teamCategoryText(team, rocket)}</span>
          </div>
        </div>
        {logo ? <Photo className="sp-detail-logo" src={logo} alt={`${team.teamName} logo`} /> : null}
      </div>

      <div className="sp-brand-strip" aria-hidden>
        <span className="sp-brand-sw" style={{ background: team.primaryColor }} title="Primary" />
        <span className="sp-brand-sw" style={{ background: team.secondaryColor }} title="Secondary" />
        <span className="sp-brand-sw" style={{ background: team.accentColor }} title="Accent" />
        <span className="sp-brand-label">Team colours</span>
      </div>

      {rocket ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Rocket — {rocket.rocketName}</h4>
          {ork ? (
            <TeamRocketShowcase
              extract={ork}
              primary={team.primaryColor}
              secondary={team.secondaryColor}
              accent={team.accentColor}
              teamName={team.teamName}
              rocketName={rocket.rocketName}
            />
          ) : rocketPhoto ? (
            <Photo className="sp-rocket-photo" src={rocketPhoto} alt={rocket.rocketName} />
          ) : null}

          {specs.length > 0 ? (
            <dl className="sp-rocket-stats">
              {specs.map(([k, v]) => (
                <div key={k} className="sp-rocket-stat">
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}

      {flight ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Planned Flight</h4>
          <SpectatorFlightChart
            flight={flight}
            primary={team.primaryColor}
            secondary={team.secondaryColor}
            accent={team.accentColor}
          />
        </div>
      ) : null}

      {rocket?.payloadNarrative ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Payload</h4>
          <p className="sp-bio">{rocket.payloadNarrative}</p>
        </div>
      ) : null}

      {rocket?.recoveryNarrative ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Recovery</h4>
          <p className="sp-bio">{rocket.recoveryNarrative}</p>
        </div>
      ) : null}

      {team.funFact ? (
        <div className="sp-detail-block sp-funfact">
          <h4 className="sp-detail-sub">Fun Fact</h4>
          <p>{team.funFact}</p>
        </div>
      ) : null}

      {team.bio ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">About</h4>
          <p className="sp-bio">{team.bio}</p>
        </div>
      ) : null}

      {links.length > 0 ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Follow</h4>
          <div className="sp-social">
            {links.map((l) => (
              <a
                key={l.kind}
                className="sp-social-link"
                href={socialHref(l.kind, l.value!)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {l.label}
              </a>
            ))}
          </div>
        </div>
      ) : null}

      {team.members && team.members.length > 0 ? (
        <div className="sp-detail-block">
          <h4 className="sp-detail-sub">Members</h4>
          <ul className="sp-members">
            {team.members.map((m, i) => (
              <li key={`${m.name}-${i}`}>
                <span className="sp-member-name">{m.name}</span>
                {m.role ? <span className="sp-member-role">{m.role}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function TeamsSection({ state }: { state: EventState }) {
  const teams = useMemo(() => directoryTeams(state), [state]);
  const divs = useMemo(() => divisions(state), [state]);
  const [division, setDivision] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const byDivision =
      division === 'all' ? teams : teams.filter((t) => t.division === division);
    return searchTeams(byDivision, query);
  }, [teams, division, query]);

  // Keep selection valid against the current filter; fall back to first match.
  const selected =
    (selectedId && filtered.find((t) => t.id === selectedId)) || filtered[0] || null;

  return (
    <section className="sp-section" aria-labelledby="sp-teams-h">
      <div className="sp-section-head">
        <h2 id="sp-teams-h">Learn About a Team</h2>
        <span className="sp-count">{filtered.length} teams</span>
      </div>

      <div className="sp-teams-controls">
        <input
          className="sp-search"
          type="search"
          placeholder="Search teams or schools…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search teams"
        />
        <div className="sp-filter-row" role="tablist" aria-label="Filter by division">
          <button
            className={`sp-filter${division === 'all' ? ' sp-filter-on' : ''}`}
            onClick={() => setDivision('all')}
          >
            All
          </button>
          {divs.map((d) => (
            <button
              key={d}
              className={`sp-filter${division === d ? ' sp-filter-on' : ''}`}
              onClick={() => setDivision(d)}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <div className={`sp-teams-layout${selectedId ? ' sp-detail-open' : ''}`}>
        <ul className="sp-team-list">
          {filtered.length === 0 ? (
            <li className="sp-empty">No teams match your search.</li>
          ) : (
            filtered.map((t) => (
              <li key={t.id}>
                <button
                  className={`sp-team-row${selected?.id === t.id ? ' sp-team-row-on' : ''}`}
                  onClick={() => setSelectedId(t.id)}
                >
                  <TeamAvatar url={mediaUrl(state, t.teamPhotoId)} name={t.teamName} size="sm" />
                  <span className="sp-team-row-body">
                    <span className="sp-team-row-line">
                      <span className="sp-team-no">#{t.teamNumber}</span>
                      <span className="sp-team-name-sm">{t.teamName}</span>
                    </span>
                    <span className="sp-uni-sm">{t.universityName}</span>
                  </span>
                  {t.division ? <span className="sp-division-tag sp-division-mini">{t.division}</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>

        <div className="sp-detail-panel">
          {selectedId ? (
            <button className="sp-back" onClick={() => setSelectedId(null)}>
              ← Back to all teams
            </button>
          ) : null}
          {selected ? (
            <TeamDetail state={state} team={selected} />
          ) : (
            <p className="sp-empty sp-detail-hint">Select a team to learn more.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function SpectatorPage() {
  const state = useEventState();
  const { meta, range } = state;
  const subtitle = [meta.edition, meta.location].filter(Boolean).join(' · ');

  return (
    <div className="spectator-page">
      <header className="sp-header">
        <div className="sp-header-inner">
          <div className="sp-header-titles">
            <h1 className="sp-event-name">{meta.name}</h1>
            {subtitle ? <p className="sp-event-sub">{subtitle}</p> : null}
          </div>
          <div className="sp-range" aria-live="polite">
            <span className="sp-range-label">Range</span>
            <StatusChip status={range.status} label={RANGE_LABELS[range.status]} />
            {range.message ? <span className="sp-range-msg">{range.message}</span> : null}
          </div>
        </div>
      </header>

      <main className="sp-main">
        <WeatherSection state={state} />
        <RangeMapSection state={state} />
        <UpNextSection state={state} />
        <LaunchedSection state={state} />
        <TeamsSection state={state} />
      </main>

      <footer className="sp-footer">
        <span>Live spectator view · updates automatically</span>
      </footer>
    </div>
  );
}
