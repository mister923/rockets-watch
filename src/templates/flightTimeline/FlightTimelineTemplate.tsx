import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, statPunch } from '../../graphics/animation/animationPrimitives';
import { Kicker } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './flightTimeline.css';

export interface FlightPhase {
  key: string;
  label: string;
  desc: string;
  icon: string;
}

export interface FlightTimelineData {
  teamName?: string;
  rocketName?: string;
  apogee?: string;
  phases?: FlightPhase[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

const DEFAULT_PHASES: FlightPhase[] = [
  { key: 'ignition', label: 'IGNITION', desc: 'Motor lights — full thrust off the rail', icon: '🔥' },
  { key: 'boost', label: 'BOOST', desc: 'Powered ascent through max-Q', icon: '🚀' },
  { key: 'coast', label: 'COAST', desc: 'Burnout — momentum carries it skyward', icon: '🌤️' },
  { key: 'apogee', label: 'APOGEE', desc: 'Peak altitude — zero vertical velocity', icon: '⭐' },
  { key: 'deployment', label: 'DEPLOYMENT', desc: 'Recovery charges fire, chutes blossom', icon: '🪂' },
  { key: 'recovery', label: 'RECOVERY', desc: 'Controlled descent and touchdown', icon: '📍' },
];

// Parabolic trajectory geometry for the arc variant. Lays N nodes across a
// 1600 x 560 viewBox; the path peaks at APOGEE (the middle node).
const ARC_W = 1600;
const ARC_H = 560;
function arcPoint(t: number): { x: number; y: number } {
  // t in 0..1 across the span; parabola peaking at t=0.5 (apogee at centre)
  const x = 60 + t * (ARC_W - 120);
  const peak = 60;
  const ground = ARC_H - 70;
  // height fraction follows 1 - (2t-1)^2 → 0 at ends, 1 at the centre
  const h = 1 - (2 * t - 1) * (2 * t - 1);
  return { x, y: ground - h * (ground - peak) };
}

function FlightTimelineRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<FlightTimelineData>) {
  const root = useRef<HTMLDivElement>(null);
  const isArc = variant !== 'bar';
  const phases = (data.phases && data.phases.length ? data.phases : DEFAULT_PHASES).map((p) => ({
    ...p,
    isApogee: p.key === 'apogee' || /apogee/i.test(p.label),
  }));

  const n = phases.length;
  const pts = phases.map((_, i) => arcPoint(n === 1 ? 0.5 : i / (n - 1)));
  // smooth-ish polyline through the points for the SVG path
  const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q, root: rootEl }) => {
        // title slam
        tl.fromTo(q('.ftl__title > span'), { yPercent: 120, opacity: 0, skewX: -8 }, { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.06 }, 0);
        tl.fromTo(q('.ftl__kicker, .ftl__sub'), { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.34, ease: EASE.power, stagger: 0.08 }, 0.1);

        if (isArc) {
          // draw the trajectory path
          const pathEl = q('.ftl__path')[0] as SVGPathElement | undefined;
          if (pathEl) {
            // the stroke does not scale with the drawing, so its dash has to cover the stretched length
            const len = pathEl.getTotalLength() * 1.5;
            tl.fromTo(pathEl, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.5, ease: 'power2.inOut' }, 0.35);
          }
          // a rocket marker rides the path as it draws
          tl.fromTo(q('.ftl__marker'), { opacity: 0 }, { opacity: 1, duration: 0.2 }, 0.4);
          // peak glow eases up to its rest level
          tl.fromTo(q('.ftl__glow'), { opacity: 0 }, { opacity: 0.4, duration: 0.6, ease: EASE.out }, 1.4);
        } else {
          // bar: empty track fades in, then the progress line scribes across
          tl.fromTo(q('.ftl__rail'), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: EASE.out }, 0.3);
          tl.fromTo(q('.ftl__rail-fill'), { scaleX: 0 }, { scaleX: 1, duration: 1.5, ease: 'power2.inOut', transformOrigin: 'left' }, 0.35);
        }

        // nodes pop in one after another, timed to the line drawing
        const nodes = q('.ftl__node');
        nodes.forEach((node, i) => {
          const at = 0.5 + (i / Math.max(n - 1, 1)) * 1.35;
          const dot = node.querySelector('.ftl__node-dot');
          const card = node.querySelector('.ftl__node-card');
          if (dot) statPunch(tl, dot, { at, scaleFrom: 1.8, dur: 0.42 });
          if (card) tl.fromTo(card, { opacity: 0, y: node.classList.contains('ftl__node--down') ? -18 : 18, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.38, ease: EASE.power }, at + 0.08);
          if (node.classList.contains('ftl__node--apogee')) {
            tl.fromTo(node.querySelector('.ftl__apogee-burst'), { scale: 0, opacity: 0.9 }, { scale: 2.4, opacity: 0, duration: 0.7, ease: EASE.out }, at);
          }
        });

        // move the marker to the apogee/peak as the path completes (arc only)
        if (isArc) {
          const marker = q('.ftl__marker')[0] as HTMLElement | undefined;
          const pathEl = q('.ftl__path')[0] as SVGPathElement | undefined;
          if (marker && pathEl) {
            const len = pathEl.getTotalLength();
            const proxy = { d: 0 };
            const stage = rootEl.querySelector('.ftl__svg') as SVGSVGElement | null;
            tl.to(proxy, {
              d: len,
              duration: 1.5,
              ease: 'power2.inOut',
              onUpdate: () => {
                if (!stage) return;
                const pt = pathEl.getPointAtLength(proxy.d);
                // SVG user units → percentage of the 1600x560 viewBox
                marker.style.left = `${(pt.x / ARC_W) * 100}%`;
                marker.style.top = `${(pt.y / ARC_H) * 100}%`;
              },
            }, 0.35);
            tl.to(q('.ftl__marker'), { opacity: 0, duration: 0.3, ease: EASE.powerIn }, 1.75);
          }
        }
      },
      hold: ({ tl, q }) => {
        // apogee node breathes; emphasises the peak
        tl.repeat(-1).yoyo(true);
        tl.fromTo(q('.ftl__node--apogee .ftl__node-dot'), { filter: 'brightness(1)' }, { scale: 1.1, filter: 'brightness(1.3)', duration: 0.9, ease: 'sine.inOut' }, 0);
        tl.to(q('.ftl__glow'), { opacity: 0.85, duration: 1.1, ease: 'sine.inOut' }, 0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.ftl__node'), { opacity: 0, y: 24, scale: 0.9, duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0);
        if (isArc) tl.to(q('.ftl__path'), { opacity: 0, duration: 0.3, ease: EASE.powerIn }, 0.05);
        else tl.to(q('.ftl__rail-fill, .ftl__rail'), { opacity: 0, duration: 0.3, ease: EASE.powerIn }, 0.05);
        tl.to(q('.ftl__title > span, .ftl__kicker, .ftl__sub'), { opacity: 0, yPercent: -50, duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0.08);
      },
    },
    onPhaseDone,
  );

  const sub = [data.rocketName, data.teamName].filter(Boolean).join('  ·  ');

  return (
    <div
      ref={root}
      className={`ftl ftl--${isArc ? 'arc' : 'bar'}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <div className="ftl__header">
        <Kicker className="ftl__kicker">FLIGHT PROFILE</Kicker>
        <h1 className="ftl__title">
          <span>FLIGHT</span>
          <span>TIMELINE</span>
        </h1>
        {sub && <div className="ftl__sub">{sub}</div>}
      </div>

      {isArc ? (
        <div className="ftl__arc-stage">
          <svg className="ftl__svg" viewBox={`0 0 ${ARC_W} ${ARC_H}`} preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="ftl-path" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#ff2a00" />
                <stop offset="50%" stopColor="#ffd166" />
                <stop offset="100%" stopColor="#00e5ff" />
              </linearGradient>
            </defs>
            <path className="ftl__path" d={pathD} fill="none" stroke="url(#ftl-path)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="ftl__marker" aria-hidden>🚀</span>
          <div className="ftl__nodes">
            {phases.map((p, i) => {
              const pt = pts[i];
              const down = i % 2 === 1 && !p.isApogee; // alternate card sides, keep apogee up
              return (
                <div
                  key={p.key}
                  className={`ftl__node ${p.isApogee ? 'ftl__node--apogee' : ''} ${down ? 'ftl__node--down' : 'ftl__node--up'}`}
                  style={{ ['--nx' as string]: `${(pt.x / ARC_W) * 100}%`, ['--ny' as string]: `${(pt.y / ARC_H) * 100}%` }}
                >
                  <span className="ftl__node-dot">
                    {p.isApogee && <span className="ftl__apogee-burst" aria-hidden />}
                    <span className="ftl__node-icon">{p.icon}</span>
                  </span>
                  <div className="ftl__node-card">
                    <span className="ftl__node-label">{p.label}</span>
                    {p.isApogee && data.apogee && <span className="ftl__node-peak">{data.apogee}</span>}
                    <span className="ftl__node-desc">{p.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <span className="ftl__glow" aria-hidden />
        </div>
      ) : (
        <div className="ftl__bar-stage">
          <div className="ftl__rail" aria-hidden />
          <div className="ftl__rail-fill" aria-hidden />
          <div className="ftl__nodes ftl__nodes--bar">
            {phases.map((p) => (
              <div key={p.key} className={`ftl__node ftl__node--up ${p.isApogee ? 'ftl__node--apogee' : ''}`}>
                <div className="ftl__node-card">
                  <span className="ftl__node-label">{p.label}</span>
                  {p.isApogee && data.apogee && <span className="ftl__node-peak">{data.apogee}</span>}
                  <span className="ftl__node-desc">{p.desc}</span>
                </div>
                <span className="ftl__node-dot">
                  {p.isApogee && <span className="ftl__apogee-burst" aria-hidden />}
                  <span className="ftl__node-icon">{p.icon}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): FlightTimelineData {
  const view = teamView(state, binding.teamId, binding.rocketId);
  return {
    teamName: view?.team.teamName,
    rocketName: view?.rocket?.rocketName,
    apogee: view?.rocket?.expectedAltitude,
    primaryColor: view?.team.primaryColor ?? '#ff2a00',
    secondaryColor: view?.team.secondaryColor ?? '#ffd166',
    accentColor: view?.team.accentColor ?? '#00e5ff',
    ...(binding.overrides as Partial<FlightTimelineData>),
  };
}

export const FlightTimelineTemplate = registerTemplate<FlightTimelineData>({
  id: 'flight-timeline',
  displayName: 'Flight Timeline',
  category: 'explainer',
  description: 'Ignition → boost → coast → apogee → deployment → recovery, drawn across a trajectory.',
  variants: [
    { id: 'arc', displayName: 'Trajectory Arc', description: 'Nodes along a drawn parabolic trajectory; apogee at the peak.' },
    { id: 'bar', displayName: 'Straight Timeline', description: 'Horizontal line with evenly spaced nodes.' },
  ],
  defaultVariant: 'arc',
  requiredData: [],
  optionalData: ['team', 'rocket', 'apogee', 'phases'],
  defaultDurations: { in: 2.4, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '📈',
  sampleData: () => ({
    teamName: 'TEAM ASTRA',
    rocketName: 'AEGIS MK II',
    apogee: '30,000 FT',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: FlightTimelineRender,
});
