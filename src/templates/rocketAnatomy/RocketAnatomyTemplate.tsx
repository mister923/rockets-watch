import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE } from '../../graphics/animation/animationPrimitives';
import { Kicker } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './rocketAnatomy.css';

export interface RocketAnatomySections {
  noseCone?: string;
  avionics?: string;
  payload?: string;
  recovery?: string;
  motor?: string;
  fins?: string;
}

export interface RocketAnatomyData {
  rocketName?: string;
  teamName?: string;
  expectedAltitude?: string;
  sections: RocketAnatomySections;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

const DEFAULTS: Required<RocketAnatomySections> = {
  noseCone: 'Aerodynamic fairing — protects the payload through max-Q',
  avionics: 'Redundant flight computers, GPS + barometric telemetry',
  payload: 'Scientific payload deployed at the competition altitude',
  recovery: 'Dual-deploy: drogue at apogee, main near the ground',
  motor: 'High-power solid motor — the propulsion stage',
  fins: 'Stabilizing fins keep the vehicle on a true trajectory',
};

interface Callout {
  key: keyof RocketAnatomySections;
  label: string;
  /** Vertical anchor on the rocket, 0 (nose) .. 1 (nozzle), in SVG coords. */
  y: number;
  side: 'left' | 'right';
}

// Anchor points along the 1000-tall rocket viewBox. The rocket is drawn in a
// 360 x 1000 viewBox and centered horizontally at x=180.
const CALLOUTS: Callout[] = [
  { key: 'noseCone', label: 'NOSE CONE', y: 120, side: 'left' },
  { key: 'avionics', label: 'AVIONICS BAY', y: 300, side: 'right' },
  { key: 'payload', label: 'PAYLOAD', y: 470, side: 'left' },
  { key: 'recovery', label: 'RECOVERY SYSTEM', y: 620, side: 'right' },
  { key: 'motor', label: 'MOTOR', y: 800, side: 'left' },
  { key: 'fins', label: 'FINS', y: 900, side: 'right' },
];

function RocketSVG() {
  return (
    <svg className="ranat__svg" viewBox="0 0 360 1000" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <defs>
        <linearGradient id="ranat-body" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9fb0cc" />
          <stop offset="32%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#d4deee" />
          <stop offset="100%" stopColor="#6f7f9c" />
        </linearGradient>
        {/* stop colours are themed via CSS (:nth-child) — these are fallbacks */}
        <linearGradient id="ranat-nose" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#7a2412" />
          <stop offset="50%" stopColor="#ff2a00" />
          <stop offset="100%" stopColor="#5a1808" />
        </linearGradient>
        <linearGradient id="ranat-fin" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#00e5ff" />
          <stop offset="100%" stopColor="#0c4858" />
        </linearGradient>
        <linearGradient id="ranat-flame" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd166" />
          <stop offset="60%" stopColor="#ff2a00" />
          <stop offset="100%" stopColor="transparent" />
        </linearGradient>
        <filter id="ranat-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* fin glow underlay */}
      <g className="ranat__fins" filter="url(#ranat-glow)">
        <path d="M120 760 L40 920 L40 980 L120 905 Z" fill="url(#ranat-fin)" />
        <path d="M240 760 L320 920 L320 980 L240 905 Z" fill="url(#ranat-fin)" />
      </g>

      {/* motor nozzle */}
      <path className="ranat__part" d="M150 905 L210 905 L196 975 L164 975 Z" fill="#39414f" stroke="#aeb9cd" strokeWidth="2" />
      {/* exhaust flame */}
      <path className="ranat__flame" d="M164 975 L196 975 L180 1000 Z" fill="url(#ranat-flame)" />

      {/* body tube */}
      <rect className="ranat__part" x="120" y="170" width="120" height="740" rx="14" fill="url(#ranat-body)" stroke="#62718c" strokeWidth="2" />
      {/* body section seams */}
      <g className="ranat__seams" stroke="#5a6884" strokeWidth="1.5" opacity="0.7">
        <line x1="120" y1="240" x2="240" y2="240" />
        <line x1="120" y1="400" x2="240" y2="400" />
        <line x1="120" y1="540" x2="240" y2="540" />
        <line x1="120" y1="700" x2="240" y2="700" />
      </g>
      {/* avionics window detail */}
      <rect className="ranat__detail" x="150" y="270" width="60" height="58" rx="6" fill="none" stroke="var(--team-accent)" strokeWidth="2" opacity="0.85" />

      {/* nose cone */}
      <path className="ranat__part" d="M120 170 Q180 -36 240 170 Z" fill="url(#ranat-nose)" stroke="#8895ad" strokeWidth="2" />
      {/* spec highlight */}
      <path className="ranat__shine" d="M150 150 Q172 30 176 16" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}

function RocketAnatomyRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<RocketAnatomyData>) {
  const root = useRef<HTMLDivElement>(null);
  const isHalf = variant === 'half';
  const s = { ...DEFAULTS, ...data.sections };

  // half-screen stacks every callout on the right; full keeps the left/right split
  const callouts = isHalf ? CALLOUTS.map((c) => ({ ...c, side: 'right' as const })) : CALLOUTS;

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // 0. measurement frame ticks scribe in
        tl.fromTo(q('.ranat__ruler'), { scaleY: 0, opacity: 1 }, { scaleY: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'top' }, 0);
        tl.fromTo(q('.ranat__tick'), { opacity: 0, scaleX: 0 }, { opacity: 1, scaleX: 1, duration: 0.3, ease: EASE.out, stagger: 0.04, transformOrigin: 'right' }, 0.1);

        // 1. rocket reveals from the bottom (ignition feel) + flame flickers on
        tl.fromTo(q('.ranat__rocket'), { yPercent: 16, opacity: 0, filter: 'blur(8px)' }, { yPercent: 0, opacity: 1, filter: 'blur(0px)', duration: 0.7, ease: EASE.out }, 0.15);
        tl.fromTo(q('.ranat__flame'), { scaleY: 0, opacity: 0, transformOrigin: '50% 0%' }, { scaleY: 1, opacity: 1, duration: 0.4, ease: EASE.out }, 0.5);

        // 2. title + apogee badge
        tl.fromTo(q('.ranat__title > span'), { yPercent: 120, opacity: 0, skewX: -8 }, { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.06 }, 0.3);
        tl.fromTo(q('.ranat__kicker'), { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.34, ease: EASE.power }, 0.32);
        tl.fromTo(q('.ranat__apogee'), { yPercent: -120, opacity: 0, scale: 0.9 }, { yPercent: 0, opacity: 1, scale: 1, duration: 0.5, ease: EASE.punch }, 0.45);

        // 3. callouts reveal ONE BY ONE — connector line draws then label fades up
        const items = q('.ranat__callout');
        items.forEach((el, i) => {
          const at = 0.85 + i * 0.26;
          const connector = el.querySelector('.ranat__line');
          const dot = el.querySelector('.ranat__dot');
          const card = el.querySelector('.ranat__card');
          if (dot) tl.fromTo(dot, { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.22, ease: EASE.punch }, at);
          if (connector) tl.fromTo(connector, { scaleX: 0 }, { scaleX: 1, duration: 0.3, ease: EASE.out }, at + 0.04);
          if (card) tl.fromTo(card, { opacity: 0, x: el.classList.contains('ranat__callout--left') ? -28 : 28, y: 8 }, { opacity: 1, x: 0, y: 0, duration: 0.34, ease: EASE.power }, at + 0.12);
        });
      },
      hold: ({ tl, q }) => {
        // gentle living detail: flame flicker + accent window pulse
        tl.repeat(-1).yoyo(true);
        tl.to(q('.ranat__flame'), { scaleY: 1.18, opacity: 0.82, duration: 0.4, ease: 'sine.inOut', transformOrigin: '50% 0%' }, 0);
        tl.to(q('.ranat__detail'), { opacity: 0.45, duration: 0.9, ease: 'sine.inOut' }, 0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.ranat__callout'), { opacity: 0, x: (i: number) => (i % 2 ? 40 : -40), duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0);
        tl.to(q('.ranat__apogee, .ranat__title > span'), { opacity: 0, yPercent: -60, duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0.05);
        tl.to(q('.ranat__rocket'), { yPercent: 12, opacity: 0, filter: 'blur(6px)', duration: 0.34, ease: EASE.powerIn }, 0.1);
        tl.to(q('.ranat__ruler, .ranat__tick'), { opacity: 0, duration: 0.2, ease: EASE.powerIn }, 0.06);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`ranat ranat--${variant}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <div className="ranat__header">
        <Kicker className="ranat__kicker">ANATOMY OF FLIGHT</Kicker>
        <h1 className="ranat__title">
          <span>{data.rocketName ?? 'THE ROCKET'}</span>
          {data.teamName && <span className="ranat__title-team">{data.teamName}</span>}
        </h1>
      </div>

      {/* the rocket diagram stage */}
      <div className="ranat__stage">
        {/* expected apogee marker at the very top */}
        <div className="ranat__apogee">
          <span className="ranat__apogee-label">EXPECTED APOGEE</span>
          <span className="ranat__apogee-value">{data.expectedAltitude ?? 'TBD'}</span>
          <span className="ranat__apogee-line" aria-hidden />
        </div>

        <div className="ranat__rocket">
          {/* measurement ruler down the side */}
          <div className="ranat__ruler" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <span className="ranat__tick" key={i} />
            ))}
          </div>
          <RocketSVG />
        </div>

        {/* callouts overlay — positioned over the rocket via percentage anchors */}
        <div className="ranat__callouts">
          {callouts.map((c) => (
            <div
              key={c.key}
              className={`ranat__callout ranat__callout--${c.side}`}
              style={{ ['--cy' as string]: `${(c.y / 1000) * 100}%` }}
            >
              <span className="ranat__dot" aria-hidden />
              <span className="ranat__line" aria-hidden />
              <div className="ranat__card">
                <span className="ranat__card-label">{c.label}</span>
                <span className="ranat__card-desc">{s[c.key]}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RocketAnatomyData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  const motor = rocket?.motorClass
    ? `${rocket.motorClass}-class ${rocket.motorType ?? 'solid motor'}`.trim()
    : rocket?.motorType;
  return {
    rocketName: rocket?.rocketName,
    teamName: team.teamName,
    expectedAltitude: rocket?.expectedAltitude,
    sections: {
      motor: motor || undefined,
      avionics: rocket?.avionics || undefined,
      payload: rocket?.payload || undefined,
      recovery: rocket?.recoverySystem || undefined,
    },
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<RocketAnatomyData>),
  };
}

export const RocketAnatomyTemplate = registerTemplate<RocketAnatomyData>({
  id: 'rocket-anatomy',
  displayName: 'Rocket Anatomy',
  category: 'explainer',
  description: 'Labeled rocket cutaway diagram — callouts reveal one-by-one with drawing connector lines.',
  variants: [
    { id: 'full', displayName: 'Full Screen', description: 'Centered rocket, labels both sides.' },
    { id: 'half', displayName: 'Half Screen', description: 'Rocket on the left, labels stacked on the right.' },
  ],
  defaultVariant: 'full',
  requiredData: ['rocket'],
  optionalData: ['sections', 'expectedAltitude'],
  defaultDurations: { in: 2.6, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🚀',
  sampleData: () => ({
    rocketName: 'AEGIS MK II',
    teamName: 'TEAM ASTRA',
    expectedAltitude: '30,000 FT',
    sections: {
      noseCone: 'Carbon-fiber ogive fairing tuned for transonic stability',
      avionics: 'Dual redundant flight computers, GPS + barometric telemetry',
      payload: '4 kg CubeSat demonstrator deployed at apogee',
      recovery: 'Dual-deploy — drogue at apogee, main at 1,500 ft AGL',
      motor: 'O-class solid APCP — 14.2 kg propellant',
      fins: 'Four trapezoidal carbon fins, locked-in canted alignment',
    },
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: RocketAnatomyRender,
});
