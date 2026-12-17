import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  altitudeCountUp,
  panelBuild,
  panelCollapse,
  statPunch,
  wipeIn,
} from '../../graphics/animation/animationPrimitives';
import { StatusBadge, statusStyle, TONE_COLOR } from '../../graphics/primitives';
import { applyTeamVars, parseFeet } from '../../graphics/format';
import { achievedAltitude, flightById, teamById } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './recovery.css';

export interface RecoveryData {
  teamNumber?: string;
  teamName: string;
  status: 'in_progress' | 'awaiting_data' | 'recovered' | 'pending';
  altitude?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

/** Variant id → internal status key. */
const VARIANT_STATUS: Record<string, RecoveryData['status']> = {
  'in-progress': 'in_progress',
  'awaiting-data': 'awaiting_data',
  recovered: 'recovered',
  pending: 'pending',
};

function RecoveryRender({ data, variant, options, phase, onPhaseDone }: TemplateRenderProps<RecoveryData>) {
  const root = useRef<HTMLDivElement>(null);
  const side = (options.layout as string) === 'right' ? 'right' : 'left';
  const status = VARIANT_STATUS[variant] ?? data.status ?? 'in_progress';
  const tone = statusStyle(status).tone;
  const scanning = status === 'in_progress' || status === 'awaiting_data';
  const altFt = parseFeet(data.altitude);
  const showAltitude = (status === 'recovered' || status === 'pending') && !!altFt;

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        panelBuild(tl, q('.rec__body'), { at: 0, from: side === 'left' ? 'left' : 'right', dur: 0.5, distance: 70 });
        tl.fromTo(
          q('.rec__edge'),
          { scaleY: 0, opacity: 1 },
          { scaleY: 1, duration: 0.4, ease: EASE.out, transformOrigin: 'center' },
          0.05,
        );
        // radar dish + badge
        statPunch(tl, q('.rec__radar'), { at: 0.18, scaleFrom: 0.4, dur: 0.5 });
        tl.fromTo(
          q('.rec__badge'),
          { opacity: 0, x: side === 'left' ? -20 : 20 },
          { opacity: 1, x: 0, duration: 0.36, ease: EASE.power },
          0.26,
        );
        wipeIn(tl, q('.rec__team'), { at: 0.34, dur: 0.32, dir: side === 'left' ? 'left' : 'right' });
        if (showAltitude) {
          tl.fromTo(
            q('.rec__alt'),
            { opacity: 0, yPercent: 60, scale: 1.1 },
            { opacity: 1, yPercent: 0, scale: 1, duration: 0.5, ease: EASE.slam },
            0.42,
          );
          if (altFt) altitudeCountUp(tl, q('.rec__alt-value')[0] ?? null, { to: altFt, at: 0.46, dur: 0.9, suffix: ' FT' });
        }
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(scanning ? 0 : 4);
        if (scanning) {
          // continuous sweeping radar arm
          tl.fromTo(
            q('.rec__radar-arm'),
            { rotate: 0 },
            { rotate: 360, duration: 2.2, ease: 'none', transformOrigin: '50% 50%', repeat: 2 },
            0,
          );
          tl.fromTo(
            q('.rec__radar-ping'),
            { scale: 0.2, opacity: 0.8 },
            { scale: 1, opacity: 0, duration: 1.1, ease: EASE.out, repeat: 5, transformOrigin: '50% 50%' },
            0,
          );
        } else {
          tl.fromTo(
            q('.rec__dot'),
            { scale: 1, opacity: 1 },
            { scale: 1.5, opacity: 0.4, duration: 0.75, ease: 'sine.inOut', yoyo: true, repeat: 5 },
            0,
          );
        }
      },
      outro: ({ tl, q }) => {
        tl.to(q('.rec__edge'), { scaleY: 0, opacity: 0, duration: 0.22, ease: EASE.powerIn, transformOrigin: 'center' }, 0);
        panelCollapse(tl, q('.rec__body'), { at: 0.04, to: side === 'left' ? 'left' : 'right', dur: 0.36, distance: 80 });
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`rec rec--${side} rec--${tone} ${scanning ? 'rec--scan' : ''}`}
      style={{ ...applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor), ['--tone' as string]: TONE_COLOR[tone] }}
    >
      <span className="rec__edge" aria-hidden />
      <div className="rec__body">
        <div className="rec__radar" aria-hidden>
          <span className="rec__radar-ring" />
          <span className="rec__radar-ring rec__radar-ring--2" />
          <span className="rec__radar-arm" />
          <span className="rec__radar-ping" />
          <span className="rec__radar-core" />
        </div>
        <div className="rec__info">
          <StatusBadge className="rec__badge" status={status} pulse={!scanning} />
          <div className="rec__team">
            {data.teamNumber && <span className="rec__num">#{data.teamNumber}</span>}
            <span className="rec__name">{data.teamName}</span>
            <span className="rec__dot" aria-hidden />
          </div>
          {showAltitude && (
            <div className="rec__alt">
              <span className="rec__alt-value">0 FT</span>
              <span className="rec__alt-label">{status === 'pending' ? 'PENDING OFFICIAL' : 'OFFICIAL ALTITUDE'}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RecoveryData | null {
  // the flight decides whose recovery this is; with only a team picked, use its latest flight
  const flight = flightById(state, binding.flightId) ?? state.flights.filter((f) => f.teamId === binding.teamId).pop();
  if (!flight) return null;
  const team = teamById(state, flight.teamId);
  if (!team) return null;
  const rs = flight.recoveryStatus;
  const status: RecoveryData['status'] =
    rs === 'in_progress'
      ? 'in_progress'
      : rs === 'recovered' || flight.status === 'recovered'
        ? 'recovered'
        : rs === 'awaiting_data'
          ? 'awaiting_data'
          : 'pending';
  return {
    teamNumber: team.teamNumber,
    teamName: team.teamName,
    status,
    altitude: achievedAltitude(flight),
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<RecoveryData>),
  };
}

export const RecoveryStatusTemplate = registerTemplate<RecoveryData>({
  id: 'recovery-status',
  displayName: 'Recovery Status Bug',
  category: 'bug',
  description: 'Post-launch recovery bug — radar-scan motif while in progress, big altitude on recovery.',
  variants: [
    { id: 'in-progress', displayName: 'Recovery In Progress' },
    { id: 'awaiting-data', displayName: 'Awaiting Altitude Data' },
    { id: 'recovered', displayName: 'Rocket Recovered' },
    { id: 'pending', displayName: 'Official Altitude Pending' },
  ],
  defaultVariant: 'in-progress',
  layoutModes: ['bug'],
  defaultLayout: 'bug',
  requiredData: ['flight', 'team'],
  optionalData: ['altitude'],
  defaultDurations: { in: 1.0, hold: 'infinite', out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '📡',
  sampleData: () => ({
    teamNumber: '042',
    teamName: 'TEAM ASTRA',
    status: 'in_progress',
    altitude: '29,418 FT',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: RecoveryRender,
});
