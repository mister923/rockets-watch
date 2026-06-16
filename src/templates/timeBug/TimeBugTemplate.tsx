import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, panelBuild, panelCollapse } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import './timeBug.css';

interface Zone {
  label: string;
  tz?: string; // undefined = local
}

export interface TimeBugData {
  zones?: Zone[];
  cycleMs?: number;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
}

const FIXED: Zone[] = [
  { label: 'LOCAL TIME', tz: undefined },
  { label: 'LOS ANGELES · PT', tz: 'America/Los_Angeles' },
  { label: 'UTC · ZULU', tz: 'UTC' },
];

const GLOBE: Zone[] = [
  { label: 'NEW YORK', tz: 'America/New_York' },
  { label: 'LONDON', tz: 'Europe/London' },
  { label: 'TOKYO', tz: 'Asia/Tokyo' },
  { label: 'SYDNEY', tz: 'Australia/Sydney' },
  { label: 'DUBAI', tz: 'Asia/Dubai' },
  { label: 'SÃO PAULO', tz: 'America/Sao_Paulo' },
  { label: 'MUMBAI', tz: 'Asia/Kolkata' },
  { label: 'BERLIN', tz: 'Europe/Berlin' },
  { label: 'SINGAPORE', tz: 'Asia/Singapore' },
  { label: 'JOHANNESBURG', tz: 'Africa/Johannesburg' },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fmtTime(ts: number, tz?: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(ts);
  } catch {
    return '--:--:--';
  }
}

function fmtSub(ts: number, tz?: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(ts);
  } catch {
    return '';
  }
}

function TimeBugRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<TimeBugData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'bottom-right';
  const cycleMs = data.cycleMs ?? 6000;

  // build the rotation order once: fixed three, then a shuffled tour of the globe
  const zonesRef = useRef<Zone[]>([]);
  if (zonesRef.current.length === 0) {
    zonesRef.current = data.zones ?? [...FIXED, ...shuffle(GLOBE)];
  }
  const zones = zonesRef.current;

  const [idx, setIdx] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const zone = zones[idx % zones.length];

  // tick the clock every second (text only, no animation)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // rotate zones on the cycle interval
  useEffect(() => {
    const t = setInterval(() => setIdx((i) => i + 1), cycleMs);
    return () => clearInterval(t);
  }, [cycleMs]);

  // sweep + flip on every zone change (skip the very first render)
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    const r = root.current;
    if (!r) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.tb__sweep', { xPercent: -160, opacity: 0.9 }, { xPercent: 260, opacity: 0.9, duration: 0.7, ease: EASE.smooth, onComplete: () => gsap.set('.tb__sweep', { opacity: 0 }) });
      gsap.fromTo('.tb__label', { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, ease: EASE.out });
      gsap.fromTo('.tb__time', { rotationX: -70, opacity: 0, transformOrigin: '50% 50% -30px' }, { rotationX: 0, opacity: 1, duration: 0.34, ease: EASE.softPunch });
      gsap.fromTo('.tb__sub', { opacity: 0 }, { opacity: 1, duration: 0.3, ease: EASE.out });
    }, r);
    return () => ctx.revert();
  }, [idx]);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        panelBuild(tl, q('.tb__panel'), { at: 0, from: layout.includes('left') ? 'left' : 'right', dur: 0.5 });
      },
      outro: ({ tl, q }) => {
        panelCollapse(tl, q('.tb__panel'), { at: 0, to: layout.includes('left') ? 'left' : 'right', dur: 0.4 });
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`tb tb--${layout}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <div className="tb__panel">
        <span className="tb__globe">🌐</span>
        <div className="tb__body">
          <div className="tb__label">
            {zone.label}
            <LightSweep className="tb__sweep" />
          </div>
          <div className="tb__time">{fmtTime(now, zone.tz)}</div>
          <div className="tb__sub">{fmtSub(now, zone.tz)}</div>
        </div>
      </div>
    </div>
  );
}

export const TimeBugTemplate = registerTemplate<TimeBugData>({
  id: 'time-bug',
  displayName: 'World Clock / Time Bug',
  category: 'bug',
  description: 'A clock bug that sweeps through local time, PT, UTC, then cities around the globe.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['bottom-right', 'bottom-left', 'top-right', 'top-left'],
  defaultLayout: 'bottom-right',
  requiredData: [],
  defaultDurations: { in: 0.6, hold: 'infinite', out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🕑',
  sampleData: () => ({
    cycleMs: 6000,
    primaryColor: '#2979ff',
    secondaryColor: '#e3f2ff',
    accentColor: '#00e5ff',
  }),
  Render: TimeBugRender,
});
