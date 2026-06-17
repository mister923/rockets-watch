import { useMemo } from 'react';
import { applyTeamVars, formatFeet } from '../graphics/format';
import type { FlightData, FlightEvent } from '../ork/orkTypes';

/* Plot drawn in a fixed user-space viewBox; sim values are scaled into it.
   preserveAspectRatio="none" so it stretches to the panel. */
const VB_W = 1000;
const VB_H = 420;
const PAD_L = 18;
const PAD_R = 18;
const PAD_T = 64; // headroom so apogee/drogue node labels don't clip the top edge
const PAD_B = 22;

/** Events surfaced as nodes on the curve, in flight order. */
const KEY_PHASES: Array<{ match: RegExp; emphasis?: boolean }> = [
  { match: /ignition|liftoff/i },
  { match: /burnout/i },
  { match: /apogee/i, emphasis: true },
  { match: /drogue/i },
  { match: /main/i },
  { match: /landing|touchdown|ground/i },
];

function pickKeyEvents(events: FlightEvent[]): Array<FlightEvent & { emphasis: boolean }> {
  const out: Array<FlightEvent & { emphasis: boolean }> = [];
  for (const { match, emphasis } of KEY_PHASES) {
    const ev = events.find((e) => match.test(e.label) || match.test(e.phase));
    if (ev && !out.some((o) => o.t === ev.t)) out.push({ ...ev, emphasis: !!emphasis });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Lean spectator trajectory: the simulated altitude curve with labelled flight
 * events and a few key stats. Same plot math as the broadcast Planned Flight
 * graphic but quieter (no light sweeps / heavy glow), sized for the team panel.
 */
export function SpectatorFlightChart({
  flight,
  primary,
  secondary,
  accent,
}: {
  flight: FlightData;
  primary?: string;
  secondary?: string;
  accent?: string;
}) {
  const { pathD, areaD, nodes, chips } = useMemo(() => {
    const s = flight.summary;
    const flightTimeS = s.flightTimeS > 0 ? s.flightTimeS : 1;
    const apogeeM = s.apogeeM > 0 ? s.apogeeM : 1;

    const sx = (t: number) => PAD_L + (Math.max(0, Math.min(t, flightTimeS)) / flightTimeS) * (VB_W - PAD_L - PAD_R);
    const sy = (altM: number) => VB_H - PAD_B - (Math.max(0, altM) / apogeeM) * (VB_H - PAD_T - PAD_B);

    const pts = flight.trajectory.map((p) => `${sx(p.t).toFixed(1)},${sy(p.altM).toFixed(1)}`);
    const path = pts.length ? `M ${pts.join(' L ')}` : '';
    const area = pts.length
      ? `M ${sx(0).toFixed(1)},${(VB_H - PAD_B).toFixed(1)} L ${pts.join(' L ')} L ${sx(flightTimeS).toFixed(1)},${(VB_H - PAD_B).toFixed(1)} Z`
      : '';

    const evNodes = pickKeyEvents(flight.events).map((ev) => {
      const left = (sx(ev.t) / VB_W) * 100;
      return {
        key: `${ev.phase}-${ev.t}`,
        label: ev.label,
        t: ev.t,
        emphasis: ev.emphasis,
        altFt: ev.altFt,
        left,
        top: (sy(ev.altM ?? 0) / VB_H) * 100,
        // keep labels inside the plot: edge nodes anchor their text inward
        align: left < 14 ? 'l' : left > 86 ? 'r' : 'c',
      };
    });

    const c: Array<{ label: string; value: string }> = [
      { label: 'Apogee', value: formatFeet(s.apogeeFt) },
      { label: 'Max Velocity', value: s.maxMach > 0 ? `M ${s.maxMach.toFixed(2)} · ${Math.round(s.maxVelocityMs)} m/s` : `${Math.round(s.maxVelocityMs)} m/s` },
      { label: 'Time to Apogee', value: `${Math.round(s.timeToApogeeS)} s` },
      { label: 'Flight Time', value: `${Math.round(s.flightTimeS)} s` },
    ];

    return { pathD: path, areaD: area, nodes: evNodes, chips: c };
  }, [flight]);

  return (
    <div className="sp-traj" style={applyTeamVars(primary, secondary, accent)}>
      <div className="sp-traj-plot">
        <svg className="sp-traj-svg" viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="sp-traj-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--team-accent)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--team-primary)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="sp-traj-stroke" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--team-primary)" />
              <stop offset="60%" stopColor="var(--team-secondary)" />
              <stop offset="100%" stopColor="var(--team-accent)" />
            </linearGradient>
          </defs>
          <g className="sp-traj-grid">
            {[0.25, 0.5, 0.75].map((f) => {
              const y = VB_H - PAD_B - f * (VB_H - PAD_T - PAD_B);
              return <line key={f} x1={PAD_L} y1={y} x2={VB_W - PAD_R} y2={y} />;
            })}
          </g>
          <line className="sp-traj-axis" x1={PAD_L} y1={VB_H - PAD_B} x2={VB_W - PAD_R} y2={VB_H - PAD_B} />
          {areaD && <path className="sp-traj-area" d={areaD} fill="url(#sp-traj-fill)" />}
          {pathD && (
            <path
              className="sp-traj-curve"
              d={pathD}
              fill="none"
              stroke="url(#sp-traj-stroke)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        <div className="sp-traj-nodes">
          {nodes.map((n) => (
            <div
              key={n.key}
              className={`sp-traj-node sp-ta-${n.align}${n.emphasis ? ' is-apogee' : ''}`}
              style={{ ['--nx' as string]: `${n.left}%`, ['--ny' as string]: `${n.top}%` }}
            >
              <span className="sp-traj-dot" />
              <span className="sp-traj-node-label">
                <b>{n.label}</b>
                <i>T+{Math.round(n.t)}s</i>
                {n.emphasis && n.altFt != null && <em>{formatFeet(n.altFt)}</em>}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="sp-traj-chips">
        {chips.map((c) => (
          <div key={c.label} className="sp-traj-chip">
            <span className="sp-traj-chip-k">{c.label}</span>
            <span className="sp-traj-chip-v">{c.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
