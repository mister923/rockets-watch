import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  lightSweep,
  panelBuild,
  panelCollapse,
  statPunch,
  wipeIn,
  wipeOut,
} from '../../graphics/animation/animationPrimitives';
import { StatChip, LightSweep, statusStyle, TONE_COLOR } from '../../graphics/primitives';
import type { StatusTone } from '../../graphics/primitives';
import type { EventState, RangeStatus } from '../../eventData/types';
import './eventStatus.css';

export interface EventStatusData {
  status: RangeStatus;
  message?: string;
  windKt?: number;
  temperatureF?: number;
  ceiling?: string;
  accentColor?: string;
}

interface Chip {
  label: string;
  value: string;
}

function chipsFor(d: EventStatusData): Chip[] {
  const chips: Chip[] = [];
  if (d.windKt != null) chips.push({ label: 'WIND', value: `${d.windKt} KT` });
  if (d.temperatureF != null) chips.push({ label: 'TEMP', value: `${d.temperatureF}°F` });
  if (d.ceiling) chips.push({ label: 'CEILING', value: d.ceiling });
  return chips;
}

function EventStatusRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<EventStatusData>) {
  const root = useRef<HTMLDivElement>(null);
  const style = statusStyle(data.status);
  const tone: StatusTone = style.tone;
  const chips = chipsFor(data);
  const isBanner = variant === 'banner';
  const isBug = variant === 'bug';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // alert bar / chip slams in
        panelBuild(tl, q('.evs__shell'), {
          at: 0,
          from: isBug ? 'right' : isBanner ? 'down' : 'left',
          dur: 0.5,
          distance: isBanner ? 90 : 80,
        });
        tl.fromTo(
          q('.evs__edge'),
          { scaleX: 0 },
          { scaleX: 1, duration: 0.5, ease: EASE.out, transformOrigin: isBug ? 'right' : 'left' },
          0.06,
        );
        statPunch(tl, q('.evs__beacon'), { at: 0.16, scaleFrom: 0.3, dur: 0.5 });
        // status label reveals
        tl.fromTo(
          q('.evs__label'),
          { yPercent: 115, opacity: 0, skewX: -8 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam },
          0.24,
        );
        wipeIn(tl, q('.evs__msg'), { at: 0.4, dur: 0.4 });
        statPunch(tl, q('.evs__chip'), { at: 0.5, scaleFrom: 1.4, dur: 0.4 });
        lightSweep(tl, q('.evs__sweep'), { at: 0.55, dur: 0.85 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(3.5);
        // beacon pulse + periodic sweep keep it alive over long holds
        tl.fromTo(
          q('.evs__beacon'),
          { scale: 1, filter: 'brightness(1)' },
          { scale: 1.18, filter: 'brightness(1.5)', duration: 0.8, ease: 'sine.inOut', yoyo: true, repeat: 3 },
          0,
        );
        lightSweep(tl, q('.evs__sweep'), { at: 3.6, dur: 1.1 });
      },
      outro: ({ tl, q }) => {
        tl.to(q('.evs__chip'), { scale: 0.6, opacity: 0, duration: 0.22, ease: EASE.powerIn, stagger: 0.03 }, 0);
        wipeOut(tl, q('.evs__msg, .evs__label'), { at: 0.04, dur: 0.28, dir: isBug ? 'right' : 'left' });
        if (isBanner) panelCollapse(tl, q('.evs__shell'), { at: 0.1, to: 'down', dur: 0.34 });
        else panelCollapse(tl, q('.evs__shell'), { at: 0.1, to: isBug ? 'right' : 'left', dur: 0.34, distance: 90 });
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`evs evs--${variant} evs--${tone}`}
      style={{ ['--tone' as string]: TONE_COLOR[tone] }}
    >
      <div className="evs__shell">
        <span className="evs__edge" aria-hidden />
        <span className="evs__scan" aria-hidden />
        <div className="evs__head">
          <span className="evs__beacon" aria-hidden>
            <span className="evs__beacon-core" />
            <span className="evs__beacon-ring" />
          </span>
          <div className="evs__titles">
            <span className="evs__kicker">RANGE STATUS</span>
            <h1 className="evs__label">{style.label}</h1>
          </div>
        </div>

        {data.message && <p className="evs__msg">{data.message}</p>}

        {chips.length > 0 && (
          <div className="evs__chips">
            {chips.map((c) => (
              <StatChip key={c.label} className="evs__chip" label={c.label} value={c.value} tone={tone} />
            ))}
          </div>
        )}

        <LightSweep className="evs__sweep" />
      </div>
    </div>
  );
}

function resolve(_binding: GraphicBinding, state: EventState): EventStatusData {
  const r = state.range;
  return {
    status: r.status,
    message: r.message,
    windKt: r.windKt,
    temperatureF: r.temperatureF,
    ceiling: r.ceiling,
  };
}

export const EventStatusTemplate = registerTemplate<EventStatusData>({
  id: 'event-status',
  displayName: 'Event / Range Status',
  category: 'status',
  description: 'Range-operations alert graphic with strong status color language and live conditions.',
  variants: [
    { id: 'banner', displayName: 'Full-Width Banner' },
    { id: 'bug', displayName: 'Corner Bug' },
    { id: 'lower-third', displayName: 'Lower Third' },
  ],
  defaultVariant: 'banner',
  requiredData: ['range'],
  optionalData: ['windKt', 'temperatureF', 'ceiling', 'message'],
  defaultDurations: { in: 1.1, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🚦',
  sampleData: () => ({
    status: 'range_open',
    message: 'Range green — Pad A cleared for launch',
    windKt: 11,
    temperatureF: 92,
    ceiling: 'Unlimited',
  }),
  resolve,
  Render: EventStatusRender,
});
