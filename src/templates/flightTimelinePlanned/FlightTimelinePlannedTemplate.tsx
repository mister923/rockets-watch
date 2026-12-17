import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  altitudeCountUp,
  panelBuild,
  panelCollapse,
  rowCascadeIn,
  statPunch,
  lightSweep,
} from '../../graphics/animation/animationPrimitives';
import { Kicker, LightSweep, ScanLine, StatChip } from '../../graphics/primitives';
import { applyTeamVars, formatFeet } from '../../graphics/format';
import type { EventState } from '../../eventData/types';
import { resolveRocketGfx, sampleRocketGfx, type RocketGfxData } from '../_rocketGfx';
import type { FlightEvent } from '../../ork/orkTypes';
import './planned.css';

/* The plot is drawn in a fixed user-space viewBox; positions are scaled into it
   from the real sim (time → x, altitude → y). preserveAspectRatio="none" so it
   stretches to fill the panel's plot area regardless of aspect. */
const VB_W = 1000;
const VB_H = 560;
const PAD_L = 28;
const PAD_R = 28;
const PAD_T = 36;
const PAD_B = 30;

/** Broadcast-friendly short label for an event row/node. */
function eventTime(t: number): string {
  return `T+${Math.round(t)}s`;
}

/** Which events we surface as labelled nodes, in flight order, with emphasis. */
const KEY_PHASES: Array<{ match: RegExp; emphasis?: boolean }> = [
  { match: /ignition/i },
  { match: /burnout|engine burnout/i },
  { match: /apogee/i, emphasis: true },
  { match: /drogue/i },
  { match: /main/i },
  { match: /touchdown|landing|ground/i },
];

function pickKeyEvents(events: FlightEvent[]): Array<FlightEvent & { emphasis: boolean }> {
  const span = Math.max(...events.map((e) => e.t), 1);
  const out: Array<FlightEvent & { emphasis: boolean }> = [];
  for (const { match, emphasis } of KEY_PHASES) {
    const ev = events.find((e) => match.test(e.label) || match.test(e.phase));
    if (!ev) continue;
    // events within a second or two share one node (a drogue usually fires at apogee)
    const twin = out.find((o) => Math.abs(o.t - ev.t) < span * 0.04);
    if (twin) {
      twin.label = `${twin.label} + ${ev.label.replace(/^engine | deploy(ment)?$/gi, '')}`;
      twin.emphasis ||= !!emphasis;
    } else out.push({ ...ev, emphasis: !!emphasis });
  }
  return out.sort((a, b) => a.t - b.t);
}

function FlightTimelinePlannedRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<RocketGfxData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'left';
  const fromSide: 'left' | 'right' = layout === 'right' ? 'right' : 'left';

  const flight = data.extract.flight;
  const rocket = data.extract.rocket;
  const rocketName = data.rocketName ?? rocket.name;
  const teamLine = [data.teamName].filter(Boolean).join('  ·  ');

  const hasData = !!flight && flight.trajectory.length > 1;

  // --- derive plot geometry from the real sim (guarded) ---
  const summary = flight?.summary;
  const flightTimeS = summary?.flightTimeS && summary.flightTimeS > 0 ? summary.flightTimeS : 1;
  const apogeeM = summary?.apogeeM && summary.apogeeM > 0 ? summary.apogeeM : 1;
  const apogeeFt = summary?.apogeeFt ?? 0;

  const sx = (t: number) => PAD_L + (Math.max(0, Math.min(t, flightTimeS)) / flightTimeS) * (VB_W - PAD_L - PAD_R);
  const sy = (altM: number) => VB_H - PAD_B - (Math.max(0, altM) / apogeeM) * (VB_H - PAD_T - PAD_B);

  const traj = flight?.trajectory ?? [];
  const linePts = traj.map((p) => `${sx(p.t).toFixed(1)},${sy(p.altM).toFixed(1)}`);
  const pathD = linePts.length ? `M ${linePts.join(' L ')}` : '';
  const areaD = linePts.length
    ? `M ${sx(0).toFixed(1)},${(VB_H - PAD_B).toFixed(1)} L ${linePts.join(' L ')} L ${sx(flightTimeS).toFixed(1)},${(VB_H - PAD_B).toFixed(1)} Z`
    : '';

  const keyEvents = flight ? pickKeyEvents(flight.events) : [];

  const motorLabel = rocket.motor
    ? `${rocket.motor.motorClass ? `${rocket.motor.motorClass} · ` : ''}${rocket.motor.designation}`
    : undefined;
  const machLabel =
    summary && summary.maxMach > 0
      ? `M ${summary.maxMach.toFixed(2)} · ${Math.round(summary.maxVelocityMs)} m/s`
      : summary
        ? `${Math.round(summary.maxVelocityMs)} m/s`
        : undefined;

  const chips: Array<{ label: string; value: string; emphasis?: boolean }> = [];
  if (summary) {
    chips.push({ label: 'APOGEE', value: formatFeet(apogeeFt), emphasis: true });
    if (machLabel) chips.push({ label: 'MAX VELOCITY', value: machLabel });
    chips.push({ label: 'TIME TO APOGEE', value: `${Math.round(summary.timeToApogeeS)}s` });
    chips.push({ label: 'FLIGHT TIME', value: `${Math.round(summary.flightTimeS)}s` });
  }
  if (motorLabel) chips.push({ label: 'MOTOR', value: motorLabel });

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        panelBuild(tl, q('.ftp__panel'), { at: 0, from: fromSide, dur: 0.55, distance: 70 });
        tl.fromTo(
          q('.ftp__edge'),
          { scaleY: 0, opacity: 1 },
          { scaleY: 1, duration: 0.42, ease: EASE.out, transformOrigin: 'center' },
          0.05,
        );
        tl.fromTo(
          q('.ftp__kicker, .ftp__title, .ftp__team'),
          { opacity: 0, x: fromSide === 'right' ? 24 : -24 },
          { opacity: 1, x: 0, duration: 0.4, ease: EASE.power, stagger: 0.07 },
          0.18,
        );

        if (hasData) {
          // axes/grid fade up
          tl.fromTo(q('.ftp__grid line, .ftp__axis'), { opacity: 0 }, { opacity: 1, duration: 0.4, ease: EASE.out, stagger: 0.02 }, 0.3);

          // draw the area fill then scribe the curve
          tl.fromTo(q('.ftp__area'), { opacity: 0 }, { opacity: 1, duration: 0.9, ease: EASE.out }, 0.4);
          const pathEl = q('.ftp__curve')[0] as SVGPathElement | undefined;
          let drawEnd = 1.9;
          if (pathEl) {
            // the stroke does not scale with the drawing, so its dash has to cover the stretched length
            const len = pathEl.getTotalLength() * 2;
            drawEnd = 0.4 + 1.5;
            tl.fromTo(
              pathEl,
              { strokeDasharray: len, strokeDashoffset: len },
              { strokeDashoffset: 0, duration: 1.5, ease: 'power2.inOut' },
              0.4,
            );
          }

          // event nodes statPunch in sequence along the curve, timed to the draw
          const nodes = q('.ftp__node');
          const n = Math.max(nodes.length - 1, 1);
          nodes.forEach((node, i) => {
            const at = 0.55 + (i / n) * 1.3;
            const dot = node.querySelector('.ftp__node-dot');
            const lbl = node.querySelector('.ftp__node-label');
            if (dot) statPunch(tl, dot, { at, scaleFrom: 2.0, dur: 0.4 });
            if (lbl) tl.fromTo(lbl, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3, ease: EASE.power }, at + 0.08);
            if (node.classList.contains('ftp__node--apogee')) {
              tl.fromTo(node.querySelector('.ftp__burst'), { scale: 0, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: 0.7, ease: EASE.out }, at);
            }
          });

          // apogee callout count-up
          const apEl = q('.ftp__apogee-val')[0] ?? null;
          if (apEl && apogeeFt > 0) altitudeCountUp(tl, apEl, { to: Math.round(apogeeFt), at: drawEnd - 0.2, dur: 0.9, suffix: ' FT' });
          tl.fromTo(q('.ftp__apogee-call'), { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.4, ease: EASE.punch }, drawEnd - 0.25);

          rowCascadeIn(tl, q('.ftp__chips .stat-chip'), { at: drawEnd, stagger: 0.08, y: 18 });
          lightSweep(tl, q('.ftp__sweep'), { at: drawEnd + 0.25, dur: 0.8 });
        } else {
          tl.fromTo(q('.ftp__pending'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, ease: EASE.out }, 0.3);
        }
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.ftp__sweep'), { at: 0.4, dur: 1.0 });
        tl.fromTo(q('.ftp__node--apogee .ftp__node-dot'), { filter: 'brightness(1)' }, { scale: 1.12, filter: 'brightness(1.35)', duration: 0.9, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.2);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.ftp__node'), { opacity: 0, scale: 0.8, duration: 0.25, ease: EASE.powerIn, stagger: 0.02 }, 0);
        tl.to(q('.ftp__curve, .ftp__area'), { opacity: 0, duration: 0.3, ease: EASE.powerIn }, 0.05);
        panelCollapse(tl, q('.ftp__panel'), { at: 0.1, to: fromSide, dur: 0.4, distance: 80 });
        tl.to(q('.ftp__edge'), { scaleY: 0, opacity: 0, duration: 0.28, ease: EASE.powerIn, transformOrigin: 'center' }, 0.12);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`ftp ftp--${fromSide}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <div className="ftp__edge" aria-hidden />
      <div className="ftp__panel">
        <ScanLine className="ftp__scan" />
        <header className="ftp__header">
          <Kicker className="ftp__kicker">PLANNED FLIGHT</Kicker>
          <h1 className="ftp__title">
            FLIGHT <span>PLAN</span>
            <LightSweep className="ftp__sweep" />
          </h1>
          <div className="ftp__team">
            {rocketName}
            {teamLine ? `  ·  ${teamLine}` : ''}
          </div>
        </header>

        {hasData ? (
          <>
            <div className="ftp__plot">
              <svg className="ftp__svg" viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none" aria-hidden>
                <defs>
                  <linearGradient id="ftp-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--team-accent)" stopOpacity="0.42" />
                    <stop offset="55%" stopColor="var(--team-primary)" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="var(--team-primary)" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="ftp-stroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="var(--team-primary)" />
                    <stop offset="55%" stopColor="var(--team-secondary)" />
                    <stop offset="100%" stopColor="var(--team-accent)" />
                  </linearGradient>
                </defs>
                <g className="ftp__grid">
                  {[0.25, 0.5, 0.75].map((f) => {
                    const y = (VB_H - PAD_B) - f * (VB_H - PAD_T - PAD_B);
                    return <line key={f} x1={PAD_L} y1={y} x2={VB_W - PAD_R} y2={y} />;
                  })}
                </g>
                <line className="ftp__axis" x1={PAD_L} y1={VB_H - PAD_B} x2={VB_W - PAD_R} y2={VB_H - PAD_B} />
                {areaD && <path className="ftp__area" d={areaD} fill="url(#ftp-fill)" />}
                {pathD && (
                  <path
                    className="ftp__curve"
                    d={pathD}
                    fill="none"
                    stroke="url(#ftp-stroke)"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>

              {/* event nodes positioned in % of the plot area (matching the viewBox) */}
              <div className="ftp__nodes">
                {keyEvents.map((ev, i) => {
                  const altM = ev.altM ?? 0;
                  const left = (sx(ev.t) / VB_W) * 100;
                  const top = (sy(altM) / VB_H) * 100;
                  // labels at the ends open inwards, and one close to the next label sits higher
                  const next = keyEvents[i + 1];
                  const side = ev.emphasis ? 'ftp__node--apogee' : left < 12 ? 'ftp__node--first' : left > 85 ? 'ftp__node--last' : '';
                  const lift = !ev.emphasis && next && (sx(next.t) / VB_W) * 100 - left < 30 && left >= 12 ? 'ftp__node--lift' : '';
                  return (
                    <div
                      key={`${ev.phase}-${ev.t}`}
                      className={`ftp__node ${side} ${lift}`}
                      style={{ ['--nx' as string]: `${left}%`, ['--ny' as string]: `${top}%` }}
                    >
                      <span className="ftp__node-dot">
                        {ev.emphasis && <span className="ftp__burst" aria-hidden />}
                      </span>
                      <span className="ftp__node-label">
                        <b>{ev.label}</b>
                        <i>{eventTime(ev.t)}</i>
                        {ev.emphasis && ev.altFt != null && <em>{formatFeet(ev.altFt)}</em>}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="ftp__apogee-call" aria-hidden>
                <span className="ftp__apogee-tag">APOGEE</span>
                <span className="ftp__apogee-val">{apogeeFt > 0 ? formatFeet(apogeeFt) : '—'}</span>
              </div>
            </div>

            <div className="ftp__chips">
              {chips.map((c) => (
                <StatChip key={c.label} label={c.label} value={c.value} className={c.emphasis ? 'ftp__chip--key' : ''} />
              ))}
            </div>
          </>
        ) : (
          <div className="ftp__pending">
            <span className="ftp__pending-icon" aria-hidden>
              📡
            </span>
            <span className="ftp__pending-title">FLIGHT DATA PENDING</span>
            <span className="ftp__pending-sub">No simulation available for this rocket yet.</span>
          </div>
        )}
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RocketGfxData | null {
  return resolveRocketGfx(binding, state);
}

export const FlightTimelinePlannedTemplate = registerTemplate<RocketGfxData>({
  id: 'flight-timeline-planned',
  displayName: 'Planned Flight Timeline',
  category: 'explainer',
  description:
    'Side panel charting the simulated altitude profile with labelled flight events along the curve and key flight stats.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['left', 'right'],
  defaultLayout: 'left',
  requiredData: ['rocket'],
  optionalData: ['flight'],
  defaultDurations: { in: 3.2, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '📈',
  sampleData: sampleRocketGfx,
  resolve,
  Render: FlightTimelinePlannedRender,
});
