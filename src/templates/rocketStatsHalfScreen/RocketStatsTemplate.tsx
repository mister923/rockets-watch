import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, altitudeCountUp, rowCascadeIn, statPunch, slashIn } from '../../graphics/animation/animationPrimitives';
import { AltitudeGauge, BroadcastPanel, ImageFrame, Kicker, StatRow, initialsFromName } from '../../graphics/primitives';
import { applyTeamVars, gaugeFill, parseFeet } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './rocketStats.css';

export interface RocketStatsData {
  teamName: string;
  university?: string;
  rocketName: string;
  division?: string;
  expectedAltitude?: string;
  expectedAltitudeFt?: number;
  motorClass?: string;
  motorType?: string;
  length?: string;
  diameter?: string;
  weight?: string;
  propellantMass?: string;
  recoverySystem?: string;
  avionics?: string;
  payload?: string;
  staging?: string;
  funFact?: string;
  photoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

function RocketStatsRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<RocketStatsData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'left';
  const targetFt = data.expectedAltitudeFt ?? parseFeet(data.expectedAltitude);
  const fill = gaugeFill(targetFt);
  const fromX = layout === 'right' ? 80 : -80;

  const rows: Array<[string, string | undefined, boolean?]> = [
    ['MOTOR', data.motorClass ? `${data.motorClass}-CLASS ${data.motorType ?? ''}`.trim() : data.motorType, true],
    ['LENGTH', data.length],
    ['DIAMETER', data.diameter],
    ['MASS', data.weight],
    ['PROPELLANT', data.propellantMass],
    ['RECOVERY', data.recoverySystem],
    ['AVIONICS', data.avionics],
    ['PAYLOAD', data.payload],
    ['STAGING', data.staging],
  ];
  const shown = rows.filter(([, v]) => v);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        slashIn(tl, q('.rstats__edge'), { at: 0, from: layout === 'right' ? 'right' : 'left', dur: 0.4 });
        tl.fromTo(q('.rstats__edge'), { scaleY: 0, opacity: 1 }, { scaleY: 1, duration: 0.4, ease: EASE.out, transformOrigin: 'center' }, 0.0);
        tl.fromTo(q('.rstats__panel'), { xPercent: layout === 'right' ? 60 : -60, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.55, ease: EASE.out }, 0.12);
        tl.fromTo(q('.rstats__photo'), { clipPath: 'inset(0 100% 0 0)', scale: 1.15 }, { clipPath: 'inset(0 0% 0 0)', scale: 1, duration: 0.5, ease: EASE.out }, 0.3);
        tl.fromTo(q('.rstats__rocket'), { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.45, ease: EASE.slam }, 0.36);
        tl.fromTo(q('.rstats__team, .rstats__kicker'), { opacity: 0, x: fromX * 0.3 }, { opacity: 1, x: 0, duration: 0.34, ease: EASE.power }, 0.42);
        rowCascadeIn(tl, q('.rstats__rows .stat-row'), { at: 0.55, stagger: 0.07, x: fromX * 0.4, y: 0 });
        // altitude gauge rises
        tl.fromTo(q('.alt-gauge__fill'), { height: '0%' }, { height: `${fill * 100}%`, duration: 1.0, ease: EASE.out }, 0.7);
        statPunch(tl, q('.alt-gauge__value'), { at: 0.8, scaleFrom: 1.3, dur: 0.4 });
        if (targetFt) altitudeCountUp(tl, q('.alt-gauge__value')[0] ?? null, { to: targetFt, at: 0.7, dur: 1.0, suffix: ' FT' });
        if (data.funFact) tl.fromTo(q('.rstats__fact'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.4, ease: EASE.out }, 1.0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.rstats__panel'), { xPercent: layout === 'right' ? 70 : -70, opacity: 0, duration: 0.45, ease: EASE.powerIn }, 0);
        tl.to(q('.rstats__edge'), { scaleY: 0, opacity: 0, duration: 0.3, ease: EASE.powerIn, transformOrigin: 'center' }, 0.05);
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className={`rstats rstats--${layout}`} style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <div className="rstats__edge" aria-hidden />
      <BroadcastPanel className="rstats__panel" edge={false} scan={false}>
        <div className="rstats__head">
          <ImageFrame className="rstats__photo" src={data.photoUrl} icon="🚀" initials={initialsFromName(data.teamName)} />
          <div>
            <Kicker className="rstats__kicker">ROCKET PROFILE</Kicker>
            <h1 className="rstats__rocket">{data.rocketName}</h1>
            <div className="rstats__team">
              {data.teamName}
              {data.university ? ` · ${data.university}` : ''}
            </div>
          </div>
        </div>
        <div className="rstats__body">
          <div className="rstats__rows">
            {shown.map(([label, value, emph]) => (
              <StatRow key={label} label={label} value={value} emphasis={emph} />
            ))}
          </div>
          <AltitudeGauge fill={0} value={targetFt ? '0 FT' : data.expectedAltitude} label="TARGET ALTITUDE" ticks={7} />
        </div>
        {data.funFact && (
          <div className="rstats__fact">
            <b>FUN FACT — </b>
            {data.funFact}
          </div>
        )}
      </BroadcastPanel>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RocketStatsData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view?.rocket) return null;
  const { team, rocket } = view;
  return {
    teamName: team.teamName,
    university: team.universityName,
    rocketName: rocket.rocketName,
    division: team.division,
    expectedAltitude: rocket.expectedAltitude,
    expectedAltitudeFt: rocket.expectedAltitudeFt,
    motorClass: rocket.motorClass,
    motorType: rocket.motorType,
    length: rocket.length,
    diameter: rocket.diameter,
    weight: rocket.weight,
    propellantMass: rocket.propellantMass,
    recoverySystem: rocket.recoverySystem,
    avionics: rocket.avionics,
    payload: rocket.payload,
    staging: rocket.staging,
    funFact: team.funFact,
    photoUrl: view.rocketPhotoUrl ?? view.teamPhotoUrl,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<RocketStatsData>),
  };
}

export const RocketStatsTemplate = registerTemplate<RocketStatsData>({
  id: 'rocket-stats-half',
  displayName: 'Half-Screen Rocket Stats',
  category: 'stats',
  description: 'Side panel of detailed rocket specs with a rising altitude gauge; leaves camera visible.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['left', 'right'],
  defaultLayout: 'left',
  requiredData: ['team', 'rocket'],
  defaultDurations: { in: 1.6, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '📐',
  sampleData: () => ({
    teamName: 'TEAM ASTRA',
    university: 'WESTERN TECH',
    rocketName: 'AEGIS MK II',
    division: '30K SRAD',
    expectedAltitude: '30,000 FT',
    expectedAltitudeFt: 30000,
    motorClass: 'O',
    motorType: 'Solid / APCP',
    length: '4.1 m',
    diameter: '156 mm',
    weight: '38.5 kg',
    propellantMass: '14.2 kg',
    recoverySystem: 'Dual-deploy · drogue + main',
    avionics: 'Redundant flight computers',
    payload: '4 kg CubeSat demo',
    staging: 'Single stage',
    funFact: 'Carbon-fiber airframe wound in-house by the team.',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: RocketStatsRender,
});
