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
} from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { onDeckAssignment, teamView, padById } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './onDeck.css';

export interface OnDeckData {
  mode?: string;
  teamNumber?: string;
  teamName: string;
  university?: string;
  pad?: string;
  expectedAltitude?: string;
  rocketName?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

/** Variant id → header label shown in the chip. */
const HEADER: Record<string, string> = {
  'on-deck': 'ON DECK',
  'up-next': 'UP NEXT',
  waiting: 'WAITING FOR PAD',
  'at-pad': 'AT PAD',
  ready: 'READY TO LAUNCH',
};

function OnDeckRender({ data, variant, options, phase, onPhaseDone }: TemplateRenderProps<OnDeckData>) {
  const root = useRef<HTMLDivElement>(null);
  // bottom-right by default; layout can flip it to the left side
  const side = (options.layout as string) === 'left' ? 'left' : 'right';
  const header = HEADER[variant] ?? 'ON DECK';
  const isReady = variant === 'ready' || variant === 'at-pad';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // small slam-in of the whole bug body
        panelBuild(tl, q('.odk__body'), { at: 0, from: side === 'left' ? 'left' : 'right', dur: 0.5, distance: 70 });
        tl.fromTo(
          q('.odk__edge'),
          { scaleY: 0, opacity: 1 },
          { scaleY: 1, duration: 0.4, ease: EASE.out, transformOrigin: 'center' },
          0.05,
        );
        // label chip punches in
        statPunch(tl, q('.odk__chip'), { at: 0.18, scaleFrom: 1.5, dur: 0.45 });
        // identity wipes in
        wipeIn(tl, q('.odk__num'), { at: 0.3, dur: 0.3, dir: side === 'left' ? 'left' : 'right' });
        tl.fromTo(
          q('.odk__name'),
          { yPercent: 110, opacity: 0, skewX: -7 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.46, ease: EASE.slam },
          0.34,
        );
        wipeIn(tl, q('.odk__uni'), { at: 0.42, dur: 0.3 });
        tl.fromTo(
          q('.odk__meta > span'),
          { opacity: 0, x: side === 'left' ? -16 : 16 },
          { opacity: 1, x: 0, duration: 0.32, ease: EASE.power, stagger: 0.07 },
          0.5,
        );
        lightSweep(tl, q('.odk__sweep'), { at: 0.55, dur: 0.7 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        // subtle pulsing status dot
        tl.fromTo(
          q('.odk__dot'),
          { scale: 1, opacity: 1 },
          { scale: 1.6, opacity: 0.35, duration: 0.7, ease: 'sine.inOut', yoyo: true, repeat: 5 },
          0,
        );
        lightSweep(tl, q('.odk__sweep'), { at: 5, dur: 0.95 });
      },
      outro: ({ tl, q }) => {
        tl.to(q('.odk__edge'), { scaleY: 0, opacity: 0, duration: 0.22, ease: EASE.powerIn, transformOrigin: 'center' }, 0);
        panelCollapse(tl, q('.odk__body'), { at: 0.04, to: side === 'left' ? 'left' : 'right', dur: 0.36, distance: 80 });
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`odk odk--${side} ${isReady ? 'odk--hot' : ''}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="odk__edge" aria-hidden />
      <div className="odk__body">
        <div className="odk__chip">
          <span className="odk__dot" aria-hidden />
          <span className="odk__chip-label">{header}</span>
        </div>
        <div className="odk__id">
          {data.teamNumber && <div className="odk__num">#{data.teamNumber}</div>}
          <div className="odk__id-text">
            <h2 className="odk__name">{data.teamName}</h2>
            {data.university && <div className="odk__uni">{data.university}</div>}
          </div>
        </div>
        {(data.pad || data.rocketName || data.expectedAltitude) && (
          <div className="odk__meta">
            {data.pad && (
              <span className="odk__meta-pad">
                <em>PAD</em>
                {data.pad}
              </span>
            )}
            {data.rocketName && <span className="odk__meta-rocket">{data.rocketName}</span>}
            {data.expectedAltitude && <span className="odk__meta-alt">{data.expectedAltitude}</span>}
          </div>
        )}
        <LightSweep className="odk__sweep" />
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): OnDeckData | null {
  const assignment =
    (binding.assignmentId && state.assignments.find((a) => a.id === binding.assignmentId)) ||
    onDeckAssignment(state);
  const teamId = binding.teamId ?? assignment?.teamId;
  const view = teamView(state, teamId, binding.rocketId ?? assignment?.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  const pad = padById(state, binding.padId ?? assignment?.padId);
  return {
    teamNumber: team.teamNumber,
    teamName: team.teamName,
    university: team.universityName,
    pad: pad?.label,
    rocketName: rocket?.rocketName,
    expectedAltitude: rocket?.expectedAltitude,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<OnDeckData>),
  };
}

export const OnDeckBugTemplate = registerTemplate<OnDeckData>({
  id: 'on-deck-bug',
  displayName: 'On Deck / Up Next Bug',
  category: 'bug',
  description: 'Compact persistent corner bug showing who is next up — stays on through coverage.',
  variants: [
    { id: 'on-deck', displayName: 'On Deck' },
    { id: 'up-next', displayName: 'Up Next' },
    { id: 'waiting', displayName: 'Waiting For Pad' },
    { id: 'at-pad', displayName: 'At Pad' },
    { id: 'ready', displayName: 'Ready To Launch' },
  ],
  defaultVariant: 'on-deck',
  layoutModes: ['bug'],
  defaultLayout: 'bug',
  requiredData: ['team'],
  optionalData: ['rocket', 'pad'],
  defaultDurations: { in: 1.0, hold: 'infinite', out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '⏭️',
  sampleData: () => ({
    mode: 'on-deck',
    teamNumber: '108',
    teamName: 'NOVA',
    university: 'PACIFIC STATE',
    pad: 'B',
    rocketName: 'HYPERION',
    expectedAltitude: '30,000 FT',
    primaryColor: '#2979ff',
    secondaryColor: '#9ec5ff',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: OnDeckRender,
});
