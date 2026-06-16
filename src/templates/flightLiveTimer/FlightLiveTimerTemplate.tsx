import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, impactFlash, numberFlip } from '../../graphics/animation/animationPrimitives';
import { Kicker } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import type { EventState } from '../../eventData/types';
import { resolveRocketGfx, sampleRocketGfx, type RocketGfxData } from '../_rocketGfx';
import type { FlightEvent, TrajectoryPoint } from '../../ork/orkTypes';
import './liveTimer.css';

/** The event strip shows these phases in flight order; the active one lights up. */
const STRIP: Array<{ match: RegExp; short: string }> = [
  { match: /ignition/i, short: 'IGNITION' },
  { match: /liftoff/i, short: 'LIFTOFF' },
  { match: /burnout|engine burnout/i, short: 'BURNOUT' },
  { match: /apogee/i, short: 'APOGEE' },
  { match: /drogue/i, short: 'DROGUE' },
  { match: /main/i, short: 'MAIN' },
  { match: /touchdown|landing|ground/i, short: 'TOUCHDOWN' },
];

interface StripItem {
  short: string;
  event?: FlightEvent;
}

function buildStrip(events: FlightEvent[]): StripItem[] {
  return STRIP.map(({ match, short }) => ({
    short,
    event: events.find((e) => match.test(e.label) || match.test(e.phase)),
  }));
}

/** Linear interpolation of a trajectory field at time `t` (clamped to range). */
function sampleTraj(traj: TrajectoryPoint[], t: number): { altFt: number; velMs: number; altM: number } {
  if (traj.length === 0) return { altFt: 0, velMs: 0, altM: 0 };
  if (t <= traj[0].t) return { altFt: traj[0].altFt, velMs: traj[0].velMs, altM: traj[0].altM };
  const last = traj[traj.length - 1];
  if (t >= last.t) return { altFt: last.altFt, velMs: last.velMs, altM: last.altM };
  // binary-ish linear scan (trajectories are small + sorted)
  for (let i = 1; i < traj.length; i++) {
    const b = traj[i];
    if (b.t >= t) {
      const a = traj[i - 1];
      const span = b.t - a.t || 1;
      const f = (t - a.t) / span;
      return {
        altFt: a.altFt + (b.altFt - a.altFt) * f,
        velMs: a.velMs + (b.velMs - a.velMs) * f,
        altM: a.altM + (b.altM - a.altM) * f,
      };
    }
  }
  return { altFt: last.altFt, velMs: last.velMs, altM: last.altM };
}

function formatMet(met: number): string {
  const sign = met < 0 ? '-' : '+';
  const a = Math.abs(met);
  const m = Math.floor(a / 60);
  const s = Math.floor(a % 60);
  return `T${sign} ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Headline callout text for an event (e.g. "APOGEE — 9,000 FT"). */
function calloutFor(item: StripItem): string {
  const ev = item.event;
  if (!ev) return item.short;
  if (/apogee/i.test(item.short) && ev.altFt != null) {
    return `APOGEE — ${Math.round(ev.altFt).toLocaleString()} FT`;
  }
  return ev.label.toUpperCase();
}

function FlightLiveTimerRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<RocketGfxData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'lower-third';
  const timeScale = typeof options.timeScale === 'number' && options.timeScale > 0 ? options.timeScale : 1;

  const flight = data.extract.flight;
  const hasData = !!flight && flight.trajectory.length > 1;
  const rocketName = data.extract.rocket.name;
  const teamLine = [data.teamName, data.university].filter(Boolean).join('  ·  ');

  const traj = useMemo(() => flight?.trajectory ?? [], [flight]);
  const strip = useMemo(() => (flight ? buildStrip(flight.events) : []), [flight]);
  const flightTimeS = flight?.summary.flightTimeS && flight.summary.flightTimeS > 0 ? flight.summary.flightTimeS : 1;
  const apogeeFt = flight?.summary.apogeeFt ?? 1;
  const apogeeM = flight?.summary.apogeeM && flight.summary.apogeeM > 0 ? flight.summary.apogeeM : 1;

  // live readouts driven imperatively via refs (avoids re-rendering 60x/s)
  const metRef = useRef<HTMLDivElement>(null);
  const altRef = useRef<HTMLDivElement>(null);
  const velRef = useRef<HTMLDivElement>(null);
  const tapeFillRef = useRef<HTMLDivElement>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  // active strip index drives which chip is lit (React-managed for class toggling)
  const [activeIdx, setActiveIdx] = useState(-1);
  const activeIdxRef = useRef(-1);
  const introDoneRef = useRef(false);

  // playback clock — rAF, performance.now() deltas, scaled, clamped to flight end
  useEffect(() => {
    if (!hasData) return;
    let raf = 0;
    let last = performance.now();
    let met = 0;

    const tick = (now: number) => {
      const dt = ((now - last) / 1000) * timeScale;
      last = now;
      // hold the timeline until the slam-in intro has played, so numbers don't
      // race ahead during the entrance
      if (introDoneRef.current) met = Math.min(met + dt, flightTimeS);

      const sample = sampleTraj(traj, met);
      if (metRef.current) metRef.current.textContent = formatMet(met);
      if (altRef.current) altRef.current.textContent = `${Math.round(sample.altFt).toLocaleString()}`;
      if (velRef.current) velRef.current.textContent = `${Math.round(sample.velMs)}`;
      if (tapeFillRef.current) {
        const frac = Math.max(0, Math.min(1, sample.altM / apogeeM));
        tapeFillRef.current.style.setProperty('--tape', String(frac));
      }

      // latest event whose t <= met
      let idx = -1;
      for (let i = 0; i < strip.length; i++) {
        const ev = strip[i].event;
        if (ev && ev.t <= met) idx = i;
      }
      if (idx !== activeIdxRef.current) {
        activeIdxRef.current = idx;
        setActiveIdx(idx);
        const item = strip[idx];
        if (item) {
          if (calloutRef.current) numberFlip(calloutRef.current, calloutFor(item));
          // flash the freshly-activated event
          const chip = root.current?.querySelectorAll('.flt__chip')[idx] as HTMLElement | undefined;
          if (chip) {
            gsap.fromTo(
              chip,
              { scale: 1.35, filter: 'brightness(2)' },
              { scale: 1, filter: 'brightness(1)', duration: 0.5, ease: EASE.punch },
            );
          }
          const fx = root.current?.querySelector('.flt__flash');
          if (fx) gsap.fromTo(fx, { opacity: 0 }, { opacity: 0.6, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.in' });
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData, traj, strip, flightTimeS, apogeeM, timeScale]);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        impactFlash(tl, q('.flt__flash'), { at: 0.1, peak: 0.5 });
        // slam in the main bar
        tl.fromTo(
          q('.flt__bar'),
          { yPercent: 120, opacity: 0, skewX: -4 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.55, ease: EASE.slam },
          0,
        );
        tl.fromTo(q('.flt__edge'), { scaleX: 0, opacity: 1 }, { scaleX: 1, duration: 0.4, ease: EASE.out, transformOrigin: 'left' }, 0.05);
        tl.fromTo(q('.flt__kicker, .flt__team'), { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.34, ease: EASE.power, stagger: 0.06 }, 0.18);
        tl.fromTo(q('.flt__met'), { opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1, duration: 0.45, ease: EASE.punch }, 0.22);
        tl.fromTo(q('.flt__readout'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35, ease: EASE.out, stagger: 0.08 }, 0.34);
        tl.fromTo(q('.flt__chip'), { opacity: 0, y: 14, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.32, ease: EASE.power, stagger: 0.05 }, 0.42);
        tl.fromTo(q('.flt__tape'), { opacity: 0 }, { opacity: 1, duration: 0.4, ease: EASE.out }, 0.4);
        tl.fromTo(q('.flt__callout'), { opacity: 0, x: -12 }, { opacity: 1, x: 0, duration: 0.35, ease: EASE.out }, 0.5);
        tl.add(() => {
          introDoneRef.current = true;
        });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).yoyo(true);
        tl.to(q('.flt__met'), { textShadow: '0 0 26px color-mix(in srgb, var(--team-accent) 70%, transparent)', duration: 1.1, ease: 'sine.inOut' }, 0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.flt__chip'), { opacity: 0, y: 16, scale: 0.9, duration: 0.25, ease: EASE.powerIn, stagger: 0.03 }, 0);
        tl.to(q('.flt__bar'), { yPercent: 120, opacity: 0, duration: 0.4, ease: EASE.powerIn }, 0.1);
        tl.to(q('.flt__edge'), { scaleX: 0, opacity: 0, duration: 0.28, ease: EASE.powerIn, transformOrigin: 'left' }, 0.12);
      },
    },
    onPhaseDone,
  );

  if (!hasData) {
    return (
      <div
        ref={root}
        className={`flt flt--${layout}`}
        style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
      >
        <span className="flt__flash" aria-hidden />
        <div className="flt__bar flt__bar--pending">
          <span className="flt__edge" aria-hidden />
          <Kicker className="flt__kicker">FLIGHT TELEMETRY</Kicker>
          <div className="flt__pending">FLIGHT DATA PENDING</div>
          <div className="flt__team">{[rocketName, teamLine].filter(Boolean).join('  ·  ')}</div>
        </div>
      </div>
    );
  }

  const initialCallout = strip[0]?.short ?? 'STANDING BY';

  return (
    <div
      ref={root}
      className={`flt flt--${layout}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="flt__flash" aria-hidden />
      <div className="flt__bar">
        <span className="flt__edge" aria-hidden />

        {/* left block: identity + MET */}
        <div className="flt__lead">
          <Kicker className="flt__kicker">LIVE TELEMETRY</Kicker>
          <div className="flt__met" ref={metRef}>
            {formatMet(0)}
          </div>
          <div className="flt__team">{[rocketName, teamLine].filter(Boolean).join('  ·  ')}</div>
        </div>

        {/* readouts: altitude + velocity */}
        <div className="flt__readouts">
          <div className="flt__readout">
            <span className="flt__readout-label">ALTITUDE</span>
            <span className="flt__readout-row">
              <span className="flt__readout-val" ref={altRef}>
                0
              </span>
              <span className="flt__readout-unit">FT</span>
            </span>
          </div>
          <div className="flt__readout">
            <span className="flt__readout-label">VELOCITY</span>
            <span className="flt__readout-row">
              <span className="flt__readout-val" ref={velRef}>
                0
              </span>
              <span className="flt__readout-unit">M/S</span>
            </span>
          </div>
        </div>

        {/* altitude tape filling toward apogee */}
        <div className="flt__tape" title={`Apogee ${Math.round(apogeeFt).toLocaleString()} ft`}>
          <div className="flt__tape-track">
            <div className="flt__tape-fill" ref={tapeFillRef} />
          </div>
          <span className="flt__tape-cap">APOGEE</span>
        </div>

        {/* event callout + strip */}
        <div className="flt__events">
          <div className="flt__callout" ref={calloutRef}>
            {initialCallout}
          </div>
          <div className="flt__strip">
            {strip.map((item, i) => (
              <span key={item.short} className={`flt__chip ${i === activeIdx ? 'flt__chip--active' : ''} ${i < activeIdx ? 'flt__chip--past' : ''}`}>
                {item.short}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RocketGfxData | null {
  return resolveRocketGfx(binding, state);
}

export const FlightLiveTimerTemplate = registerTemplate<RocketGfxData>({
  id: 'flight-live-timer',
  displayName: 'Live Flight Timer + Events',
  category: 'status',
  description:
    'SpaceX-stream-style MET timer with live altitude/velocity readouts and an event strip that lights up as the simulated flight plays back.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['lower-third', 'banner', 'bug'],
  defaultLayout: 'lower-third',
  requiredData: ['rocket'],
  optionalData: ['flight'],
  defaultDurations: { in: 1.0, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '⏱️',
  sampleData: sampleRocketGfx,
  resolve,
  Render: FlightLiveTimerRender,
});
