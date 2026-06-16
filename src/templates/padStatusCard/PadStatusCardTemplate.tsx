import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  impactFlash,
  lightSweep,
  panelBuild,
  panelCollapse,
  rowCascadeIn,
  slashIn,
  statPunch,
  wipeIn,
} from '../../graphics/animation/animationPrimitives';
import { BroadcastPanel, Kicker, LightSweep, StatusBadge } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { padView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './padStatus.css';

export interface PadStatusCardData {
  padLabel: string;
  status: string;
  teamNumber?: string;
  teamName?: string;
  university?: string;
  rocketName?: string;
  targetAltitude?: string;
  motorClass?: string;
  queueContext?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

const PULSE_STATUSES = new Set(['ready', 'hold', 'launched']);

function PadStatusCardRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<PadStatusCardData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'left';
  const isLowerThird = layout === 'lower-third';
  const fromSide: 'left' | 'right' = layout === 'right' ? 'right' : 'left';
  const hasTeam = Boolean(data.teamName);
  const isLoading = data.status === 'loading';
  const isLaunched = data.status === 'launched';

  const meta: Array<[string, string | undefined]> = [
    ['ROCKET', data.rocketName],
    ['TARGET', data.targetAltitude],
    ['MOTOR', data.motorClass ? `${data.motorClass}-CLASS` : undefined],
  ];
  const shownMeta = meta.filter(([, v]) => v);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        slashIn(tl, q('.padcard__slash'), { at: 0, from: fromSide, dur: 0.42 });
        tl.fromTo(
          q('.padcard__edge'),
          { scaleY: 0, opacity: 1 },
          { scaleY: 1, duration: 0.42, ease: EASE.out, transformOrigin: 'center' },
          0.04,
        );
        panelBuild(tl, q('.padcard__panel'), { at: 0.1, from: fromSide, dur: 0.55, distance: 50 });
        // HUGE pad letter slams in
        statPunch(tl, q('.padcard__letter'), { at: 0.26, scaleFrom: 1.9, dur: 0.55 });
        impactFlash(tl, q('.padcard__flash'), { at: 0.34, peak: 0.55 });
        tl.fromTo(
          q('.padcard__padword, .padcard__kicker'),
          { opacity: 0, x: fromSide === 'right' ? 26 : -26 },
          { opacity: 1, x: 0, duration: 0.34, ease: EASE.power, stagger: 0.06 },
          0.42,
        );
        // status badge punches
        statPunch(tl, q('.padcard__badge'), { at: 0.5, scaleFrom: 1.4, dur: 0.42 });
        // team identity wipes in
        wipeIn(tl, q('.padcard__team'), { at: 0.56, dur: 0.36 });
        tl.fromTo(
          q('.padcard__teamname'),
          { yPercent: 110, opacity: 0, skewX: -7 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam },
          0.62,
        );
        wipeIn(tl, q('.padcard__uni'), { at: 0.74, dur: 0.3 });
        rowCascadeIn(tl, q('.padcard__meta .padcard__chip'), { at: 0.8, stagger: 0.08, y: 18 });
        if (data.queueContext) {
          tl.fromTo(q('.padcard__queue'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.36, ease: EASE.out }, 0.96);
        }
        lightSweep(tl, q('.padcard__sweep'), { at: 0.9, dur: 0.85 });
        if (isLoading) {
          tl.fromTo(q('.padcard__scanbar'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'left' }, 0.7);
        }
        if (isLaunched) {
          tl.fromTo(q('.padcard__streak'), { xPercent: -130, opacity: 0 }, { xPercent: 140, opacity: 1, duration: 0.7, ease: EASE.smooth }, 0.5);
          tl.set(q('.padcard__streak'), { opacity: 0 }, 1.2);
        }
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(4.5);
        lightSweep(tl, q('.padcard__sweep'), { at: 0.4, dur: 1.1 });
      },
      outro: ({ tl, q }) => {
        slashIn(tl, q('.padcard__slash'), { at: 0, from: fromSide === 'right' ? 'left' : 'right', dur: 0.38 });
        panelCollapse(tl, q('.padcard__panel'), { at: 0.06, to: fromSide, dur: 0.4, distance: 60 });
        tl.to(q('.padcard__edge'), { scaleY: 0, opacity: 0, duration: 0.3, ease: EASE.powerIn, transformOrigin: 'center' }, 0.06);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`padcard padcard--${layout}`}
      data-status={data.status}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="padcard__slash" aria-hidden />
      <span className="padcard__edge" aria-hidden />
      <BroadcastPanel className="padcard__panel" cut={fromSide === 'right' ? 'left' : 'right'} edge={false} scan={false}>
        <span className="padcard__flash" aria-hidden />
        {isLaunched && <span className="padcard__streak" aria-hidden />}
        <div className="padcard__anchor">
          <span className="padcard__letter" data-anim="pad-letter">
            {data.padLabel}
          </span>
          <Kicker className="padcard__kicker">{isLowerThird ? 'PAD' : 'LAUNCH PAD'}</Kicker>
          <span className="padcard__padword">PAD {data.padLabel}</span>
          {isLoading && <span className="padcard__scanbar" aria-hidden />}
        </div>

        <div className="padcard__info">
          <div className="padcard__statusline">
            <StatusBadge className="padcard__badge" status={data.status} pulse={PULSE_STATUSES.has(data.status)} />
          </div>

          {hasTeam ? (
            <div className="padcard__team">
              {data.teamNumber && <span className="padcard__num">#{data.teamNumber}</span>}
              <h1 className="padcard__teamname">
                {data.teamName}
                <LightSweep className="padcard__sweep" />
              </h1>
              {data.university && <div className="padcard__uni">{data.university}</div>}
              {shownMeta.length > 0 && (
                <div className="padcard__meta">
                  {shownMeta.map(([label, value]) => (
                    <span key={label} className="padcard__chip">
                      <span className="padcard__chip-label">{label}</span>
                      <span className="padcard__chip-value">{value}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="padcard__empty">
              <span className="padcard__empty-line">AWAITING ASSIGNMENT</span>
              <span className="padcard__empty-sub">No team currently on this pad</span>
            </div>
          )}

          {data.queueContext && <div className="padcard__queue">{data.queueContext}</div>}
        </div>
      </BroadcastPanel>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): PadStatusCardData | null {
  const view = padView(state, binding.padId);
  if (!view) return null;
  const { pad, team, rocket } = view;
  return {
    padLabel: pad.label,
    status: pad.status,
    teamNumber: team?.teamNumber,
    teamName: team?.teamName,
    university: team?.universityName,
    rocketName: rocket?.rocketName,
    targetAltitude: rocket?.expectedAltitude,
    motorClass: rocket?.motorClass,
    queueContext: pad.note,
    primaryColor: team?.primaryColor ?? '#36b3ff',
    secondaryColor: team?.secondaryColor ?? '#ffd166',
    accentColor: team?.accentColor ?? '#00e5ff',
    ...(binding.overrides as Partial<PadStatusCardData>),
  };
}

export const PadStatusCardTemplate = registerTemplate<PadStatusCardData>({
  id: 'pad-status-card',
  displayName: 'Pad Status Card',
  category: 'pad',
  description: 'Single-pad launch-control feature card: huge pad letter, status-tinted treatment, and the team on the pad.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['left', 'right', 'lower-third'],
  defaultLayout: 'left',
  requiredData: ['pad'],
  optionalData: ['team', 'rocket'],
  defaultDurations: { in: 1.4, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🅰️',
  sampleData: () => ({
    padLabel: 'A',
    status: 'ready',
    teamNumber: '042',
    teamName: 'TEAM ASTRA',
    university: 'WESTERN TECH',
    rocketName: 'AEGIS MK II',
    targetAltitude: '30,000 FT',
    motorClass: 'O',
    queueContext: 'On deck next: NOVA · Pacific State',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: PadStatusCardRender,
});
