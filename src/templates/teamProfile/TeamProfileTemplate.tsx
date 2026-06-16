import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  imageReveal,
  lightSweep,
  panelBuild,
  rowCascadeIn,
  slashIn,
  statPunch,
  wipeIn,
} from '../../graphics/animation/animationPrimitives';
import { ImageFrame, Kicker, LightSweep, StatChip, initialsFromName } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './teamProfile.css';

export interface TeamProfileMember {
  name: string;
  role?: string;
}

export interface TeamProfileData {
  teamNumber?: string;
  teamName: string;
  university?: string;
  location?: string;
  rocketName?: string;
  division?: string;
  expectedAltitude?: string;
  motorClass?: string;
  funFact?: string;
  members?: TeamProfileMember[];
  teamPhotoUrl?: string;
  rocketPhotoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

function buildLocation(city?: string, state?: string, country?: string): string | undefined {
  const parts = [city, state, country].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

function TeamProfileRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<TeamProfileData>) {
  const root = useRef<HTMLDivElement>(null);
  const isSplit = variant === 'split';

  const chips: Array<{ label: string; value: string }> = [];
  if (data.division) chips.push({ label: 'DIVISION', value: data.division });
  if (data.expectedAltitude) chips.push({ label: 'TARGET', value: data.expectedAltitude });
  if (data.motorClass) chips.push({ label: 'MOTOR', value: `${data.motorClass}-CLASS` });

  const members = (data.members ?? []).slice(0, 5);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        slashIn(tl, q('.tprof__slash'), { at: 0, from: 'left', dur: 0.45 });
        // glass panel builds in behind the content
        panelBuild(tl, q('.tprof__panel'), { at: 0.06, from: 'left', dur: 0.55, distance: 40 });
        // staggered photo reveals
        imageReveal(tl, q('.tprof__photo--team'), { at: 0.1, dur: 0.62, dir: 'up' });
        if (isSplit) imageReveal(tl, q('.tprof__photo--rocket'), { at: 0.26, dur: 0.6, dir: 'up' });
        // identity slam
        tl.fromTo(
          q('.tprof__kicker'),
          { opacity: 0, x: -24 },
          { opacity: 1, x: 0, duration: 0.34, ease: EASE.power },
          0.34,
        );
        statPunch(tl, q('.tprof__num'), { at: 0.38, scaleFrom: 1.5, dur: 0.45 });
        tl.fromTo(
          q('.tprof__name'),
          { yPercent: 115, opacity: 0, skewX: -8 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.55, ease: EASE.slam },
          0.42,
        );
        wipeIn(tl, q('.tprof__school'), { at: 0.58, dur: 0.36 });
        wipeIn(tl, q('.tprof__loc'), { at: 0.66, dur: 0.34 });
        // rocket line
        if (data.rocketName) {
          tl.fromTo(
            q('.tprof__rocket'),
            { opacity: 0, x: -18 },
            { opacity: 1, x: 0, duration: 0.34, ease: EASE.out },
            0.72,
          );
        }
        // stat chips cascade
        rowCascadeIn(tl, q('.tprof__chips .stat-chip'), { at: 0.78, stagger: 0.09, y: 22 });
        // fun-fact callout
        if (data.funFact) {
          tl.fromTo(q('.tprof__fact'), { opacity: 0, y: 22, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, y: 0, clipPath: 'inset(0 0% 0 0)', duration: 0.5, ease: EASE.out }, 0.94);
        }
        // member chips
        rowCascadeIn(tl, q('.tprof__member'), { at: 1.04, stagger: 0.07, y: 16 });
        lightSweep(tl, q('.tprof__sweep'), { at: 0.95, dur: 0.9 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.tprof__sweep'), { at: 0.5, dur: 1.1 });
      },
      outro: ({ tl, q }) => {
        tl.to(q('.tprof__member'), { opacity: 0, y: 14, duration: 0.24, ease: EASE.powerIn, stagger: 0.03 }, 0);
        tl.to(q('.tprof__fact'), { opacity: 0, clipPath: 'inset(0 0 0 100%)', duration: 0.3, ease: EASE.powerIn }, 0.04);
        tl.to(q('.tprof__chips .stat-chip'), { opacity: 0, y: 16, duration: 0.26, ease: EASE.powerIn, stagger: 0.03 }, 0.08);
        tl.to(q('.tprof__identity > *'), { opacity: 0, x: -40, duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0.12);
        tl.to(q('.tprof__photos'), { opacity: 0, clipPath: 'inset(0 0 100% 0)', duration: 0.4, ease: EASE.powerIn }, 0.16);
        tl.to(q('.tprof__panel'), { opacity: 0, xPercent: -16, skewX: -6, duration: 0.4, ease: EASE.powerIn }, 0.2);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`tprof tprof--${variant}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="tprof__slash" aria-hidden />

      <div className="tprof__photos">
        <ImageFrame
          className="tprof__photo tprof__photo--team"
          src={data.teamPhotoUrl}
          initials={initialsFromName(data.teamName)}
          icon="👥"
          alt={data.teamName}
        />
        {isSplit && (
          <ImageFrame
            className="tprof__photo tprof__photo--rocket"
            src={data.rocketPhotoUrl}
            initials={initialsFromName(data.rocketName ?? data.teamName)}
            icon="🚀"
            alt={data.rocketName ?? 'Rocket'}
          />
        )}
      </div>

      <div className="tprof__panel">
        <div className="tprof__identity">
          <Kicker className="tprof__kicker">TEAM PROFILE</Kicker>
          <div className="tprof__namerow">
            {data.teamNumber && <span className="tprof__num">#{data.teamNumber}</span>}
            <h1 className="tprof__name">
              {data.teamName}
              <LightSweep className="tprof__sweep" />
            </h1>
          </div>
          {data.university && <div className="tprof__school">{data.university}</div>}
          {data.location && <div className="tprof__loc">{data.location}</div>}
          {data.rocketName && (
            <div className="tprof__rocket">
              <span className="tprof__rocket-tag">ROCKET</span>
              {data.rocketName}
            </div>
          )}
        </div>

        {chips.length > 0 && (
          <div className="tprof__chips">
            {chips.map((c) => (
              <StatChip key={c.label} label={c.label} value={c.value} />
            ))}
          </div>
        )}

        {data.funFact && (
          <div className="tprof__fact">
            <span className="tprof__fact-tag">DID YOU KNOW</span>
            <span className="tprof__fact-text">{data.funFact}</span>
          </div>
        )}

        {members.length > 0 && (
          <div className="tprof__members">
            {members.map((m, i) => (
              <span key={i} className="tprof__member">
                <span className="tprof__member-name">{m.name}</span>
                {m.role && <span className="tprof__member-role">{m.role}</span>}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): TeamProfileData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  return {
    teamNumber: team.teamNumber,
    teamName: team.teamName,
    university: team.universityName,
    location: buildLocation(team.city, team.state, team.country),
    rocketName: rocket?.rocketName,
    division: team.division,
    expectedAltitude: rocket?.expectedAltitude,
    motorClass: rocket?.motorClass,
    funFact: team.funFact,
    members: team.members,
    teamPhotoUrl: view.teamPhotoUrl,
    rocketPhotoUrl: view.rocketPhotoUrl,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<TeamProfileData>),
  };
}

export const TeamProfileTemplate = registerTemplate<TeamProfileData>({
  id: 'team-profile',
  displayName: 'Team Profile Card',
  category: 'profile',
  description: 'Photo-driven athlete-profile card: big imagery, identity, stat chips, a fun-fact callout and the roster.',
  variants: [
    { id: 'full', displayName: 'Full Photo', description: 'One big team photo + identity + stats' },
    { id: 'split', displayName: 'Team + Rocket', description: 'Team photo and rocket photo side by side' },
  ],
  defaultVariant: 'full',
  requiredData: ['team'],
  optionalData: ['rocket', 'teamPhotoUrl', 'rocketPhotoUrl', 'members'],
  defaultDurations: { in: 1.6, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🪪',
  sampleData: () => ({
    teamNumber: '042',
    teamName: 'TEAM ASTRA',
    university: 'WESTERN TECH',
    location: 'Boulder · CO · USA',
    rocketName: 'AEGIS MK II',
    division: '30K SRAD',
    expectedAltitude: '30,000 FT',
    motorClass: 'O',
    funFact: 'The AEGIS MK II airframe is a carbon-fiber monocoque wound entirely in-house by the team.',
    members: [
      { name: 'Maya Okafor', role: 'Team Lead' },
      { name: 'Diego Salinas', role: 'Propulsion' },
      { name: 'Priya Raman', role: 'Avionics' },
    ],
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: TeamProfileRender,
});
