import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  lightSweep,
  panelBuild,
  panelCollapse,
  rowCascadeIn,
  slashIn,
  statPunch,
  wipeIn,
} from '../../graphics/animation/animationPrimitives';
import { ImageFrame, LightSweep, initialsFromName } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './lowerThird.css';

export interface LowerThirdData {
  teamNumber?: string;
  teamName: string;
  universityName?: string;
  rocketName?: string;
  division?: string;
  expectedAltitude?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  teamPhotoUrl?: string;
  rocketPhotoUrl?: string;
}

function LowerThirdRender({ data, variant, options, phase, onPhaseDone }: TemplateRenderProps<LowerThirdData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'left';
  const showPhoto = variant === 'photo';
  const photoUrl = data.teamPhotoUrl ?? data.rocketPhotoUrl;

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        slashIn(tl, q('.lt__slash'), { at: 0, from: layout === 'right' ? 'right' : 'left', dur: 0.45 });
        if (showPhoto) {
          tl.fromTo(
            q('.lt__photo'),
            { xPercent: layout === 'right' ? 40 : -40, opacity: 0 },
            { xPercent: 0, opacity: 1, duration: 0.4, ease: EASE.out },
            0.12,
          );
        }
        panelBuild(tl, q('.lt__bar'), { at: 0.16, from: layout === 'right' ? 'right' : 'left', dur: 0.5, distance: 60 });
        statPunch(tl, q('.lt__num'), { at: 0.32, scaleFrom: 1.6 });
        wipeIn(tl, q('.lt__school'), { at: 0.34, dur: 0.34 });
        tl.fromTo(
          q('.lt__team > span:first-child'),
          { yPercent: 110, opacity: 0, skewX: -8 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam },
          0.4,
        );
        wipeIn(tl, q('.lt__rocket'), { at: 0.52, dur: 0.3 });
        rowCascadeIn(tl, q('.lt__meta > div'), { at: 0.58, stagger: 0.08, y: 16 });
        lightSweep(tl, q('.lt__sweep'), { at: 0.7, dur: 0.7 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(4.5);
        lightSweep(tl, q('.lt__sweep'), { at: 0.6, dur: 0.95 });
      },
      outro: ({ tl, q }) => {
        slashIn(tl, q('.lt__slash'), { at: 0, from: layout === 'right' ? 'left' : 'right', dur: 0.4 });
        panelCollapse(tl, q('.lt__bar'), { at: 0.08, to: layout === 'right' ? 'right' : 'left', dur: 0.4 });
        if (showPhoto) tl.to(q('.lt__photo'), { opacity: 0, xPercent: layout === 'right' ? 40 : -40, duration: 0.3 }, 0.08);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`lt lt--${variant} lt--${layout}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="lt__slash" aria-hidden />
      {showPhoto && (
        <ImageFrame
          className="lt__photo"
          src={photoUrl}
          initials={initialsFromName(data.teamName)}
          alt={data.teamName}
        />
      )}
      <div className="lt__bar">
        {data.teamNumber && <div className="lt__num">#{data.teamNumber}</div>}
        <div className="lt__main">
          {data.universityName && <div className="lt__school">{data.universityName}</div>}
          <h1 className="lt__team">
            <span>{data.teamName}</span>
            <LightSweep className="lt__sweep" />
          </h1>
          {variant !== 'compact' && data.rocketName && <div className="lt__rocket">{data.rocketName}</div>}
        </div>
        {variant !== 'compact' && (data.expectedAltitude || data.division) && (
          <div className="lt__meta">
            {data.expectedAltitude && <div>{data.expectedAltitude}</div>}
            {data.division && <div>{data.division}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): LowerThirdData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  return {
    teamNumber: team.teamNumber,
    teamName: team.teamName,
    universityName: team.universityName,
    rocketName: rocket?.rocketName,
    division: team.division,
    expectedAltitude: rocket?.expectedAltitude,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    teamPhotoUrl: view.teamPhotoUrl,
    rocketPhotoUrl: view.rocketPhotoUrl,
    ...(binding.overrides as Partial<LowerThirdData>),
  };
}

export const LowerThirdTeamTemplate = registerTemplate<LowerThirdData>({
  id: 'lower-third-team',
  displayName: 'Lower Third — Team ID',
  category: 'lower-third',
  description: 'Identify the team on camera: number, university, team, rocket, division, altitude.',
  variants: [
    { id: 'full', displayName: 'Full', description: 'Number + identity + meta' },
    { id: 'compact', displayName: 'Compact', description: 'Number + team only' },
    { id: 'photo', displayName: 'With Photo', description: 'Adds a team/rocket photo' },
  ],
  defaultVariant: 'full',
  layoutModes: ['left', 'right'],
  defaultLayout: 'left',
  requiredData: ['team'],
  optionalData: ['rocket', 'teamPhotoUrl'],
  defaultDurations: { in: 1.2, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🏷️',
  sampleData: () => ({
    teamNumber: '042',
    teamName: 'TEAM ASTRA',
    universityName: 'WESTERN TECH',
    rocketName: 'AEGIS MK II',
    division: '30K SRAD',
    expectedAltitude: '30,000 FT',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: LowerThirdRender,
});
