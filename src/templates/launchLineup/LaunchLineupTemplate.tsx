import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { DEFAULT_SPATIAL } from '../../graphics/registry/graphicTypes';
import type { SpatialTransform } from '../../cue/cueTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  lightSweep,
  rowCascadeIn,
  rowCascadeOut,
} from '../../graphics/animation/animationPrimitives';
import { PerspectiveFrame, StatusBadge, LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { achievedAltitude, allPadViews, queueAssignments, launchedFlights, teamById } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './lineup.css';

export interface LineupPad {
  label: string;
  status: string;
  teamNumber?: string;
  teamName?: string;
  university?: string;
  rocketName?: string;
  targetAltitude?: string;
  padColor?: string;
}
export interface LineupRow {
  position?: number;
  teamNumber?: string;
  teamName: string;
  university?: string;
  altitude?: string;
  status?: string;
  rowColor?: string;
}
export interface LineupData {
  title?: [string, string];
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  pads: LineupPad[];
  queue: LineupRow[];
  launched: LineupRow[];
}

function LineupBoard({ data, variant, options, phase, onPhaseDone }: TemplateRenderProps<LineupData>) {
  const root = useRef<HTMLDivElement>(null);
  const [t1, t2] = data.title ?? ['LAUNCH', 'LINEUP'];
  // two rows of pads leave less height for the lists
  const listSize = data.pads.length > 4 ? 4 : 8;
  const queue = data.queue.slice(0, listSize); // who is next
  const launched = data.launched.slice(-listSize).reverse(); // latest first

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // 1. title slams in
        tl.fromTo(
          q('.lineup__title > span'),
          { yPercent: 120, opacity: 0, skewX: -10 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.06 },
          0,
        );
        tl.fromTo(q('.lineup__title-edge'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'left' }, 0.2);
        // 2. pad cards build on
        tl.fromTo(
          q('.lineup__pad'),
          { yPercent: 30, opacity: 0, scale: 0.96 },
          { yPercent: 0, opacity: 1, scale: 1, duration: 0.5, ease: EASE.out, stagger: 0.1 },
          0.35,
        );
        // 3. team assignments reveal one by one
        tl.fromTo(
          q('.lineup__pad-team, .lineup__pad-foot'),
          { opacity: 0, x: -14 },
          { opacity: 1, x: 0, duration: 0.34, ease: EASE.power, stagger: 0.05 },
          0.6,
        );
        // 4 + 5. queue + launched cascade
        rowCascadeIn(tl, q('.lineup__queue .lineup__row'), { at: 0.95, stagger: 0.08, x: -40, y: 0 });
        rowCascadeIn(tl, q('.lineup__launched .lineup__row'), { at: 1.15, stagger: 0.08, x: 40, y: 0 });
        lightSweep(tl, q('.lineup__title-sweep'), { at: 1.0, dur: 0.9 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.lineup__title-sweep'), { at: 0.5, dur: 1.1 });
      },
      outro: ({ tl, q }) => {
        rowCascadeOut(tl, q('.lineup__launched .lineup__row'), { at: 0, stagger: 0.03, x: 60 });
        rowCascadeOut(tl, q('.lineup__queue .lineup__row'), { at: 0.06, stagger: 0.03, x: -60 });
        tl.to(q('.lineup__pad'), { yPercent: 30, opacity: 0, duration: 0.34, ease: EASE.powerIn, stagger: 0.04 }, 0.12);
        tl.to(q('.lineup__title > span'), { yPercent: -120, opacity: 0, skewX: 10, duration: 0.34, ease: EASE.powerIn, stagger: 0.04 }, 0.24);
      },
    },
    onPhaseDone,
  );

  const board = (
    <div
      ref={root}
      className={`lineup lineup--${variant}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <div className="lineup__title">
        <span>{t1}</span>
        <span>{t2}</span>
        <span className="lineup__title-edge" aria-hidden />
        <LightSweep className="lineup__title-sweep" />
      </div>

      <div className="lineup__pads">
        {data.pads.map((p, i) => (
          <div
            key={i}
            className="lineup__pad"
            data-status={p.status}
            style={{ ['--pad-color' as string]: p.padColor ?? data.accentColor ?? 'var(--team-primary)' }}
          >
            <div className="lineup__pad-head">
              <span className="lineup__pad-label">{p.label}</span>
              <StatusBadge status={p.status} pulse={p.status === 'ready' || p.status === 'hold'} />
            </div>
            {p.teamName ? (
              <>
                <div className="lineup__pad-team">
                  {p.teamNumber && <span className="lineup__pad-num">#{p.teamNumber}</span>}
                  <span className="lineup__pad-name">{p.teamName}</span>
                  {p.university && <span className="lineup__pad-uni">{p.university}</span>}
                </div>
                <div className="lineup__pad-foot">
                  {p.rocketName && <span className="lineup__pad-rocket">{p.rocketName}</span>}
                  {p.targetAltitude && <span className="lineup__pad-alt">{p.targetAltitude}</span>}
                </div>
              </>
            ) : (
              <div className="lineup__pad-empty">PAD OPEN</div>
            )}
          </div>
        ))}
      </div>

      <div className="lineup__lower">
        <div className="lineup__col lineup__queue">
          <div className="lineup__section-h">QUEUE</div>
          {queue.map((r, i) => (
            <div className="lineup__row" key={i} style={{ ['--row-color' as string]: r.rowColor ?? 'var(--team-accent)' }}>
              <span className="lineup__row-pos">{r.position ?? i + 1}</span>
              {r.teamNumber && <span className="lineup__row-num">#{r.teamNumber}</span>}
              <span className="lineup__row-name">{r.teamName}</span>
              {r.altitude && <span className="lineup__row-alt">{r.altitude}</span>}
            </div>
          ))}
        </div>
        <div className="lineup__col lineup__launched">
          <div className="lineup__section-h">LAUNCHED</div>
          {launched.map((r, i) => (
            <div className="lineup__row" key={i} style={{ ['--row-color' as string]: r.rowColor ?? 'var(--team-secondary)' }}>
              {r.teamNumber && <span className="lineup__row-num">#{r.teamNumber}</span>}
              <span className="lineup__row-name">{r.teamName}</span>
              <span className="lineup__row-alt">{r.altitude ?? '—'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  if (variant === 'spatial') {
    const spatial = (options.spatial as SpatialTransform) ?? DEFAULT_SPATIAL;
    return <PerspectiveFrame spatial={spatial}>{board}</PerspectiveFrame>;
  }
  return board;
}

function resolve(_binding: GraphicBinding, state: EventState): LineupData {
  // with banks of pads, only show the active ones (a team on the pad) — the salvo
  const pads: LineupPad[] = allPadViews(state)
    .filter((pv) => pv.team && pv.pad.status !== 'open')
    .slice(0, 6)
    .map((pv) => ({
    label: pv.pad.label,
    status: pv.pad.status,
    teamNumber: pv.team?.teamNumber,
    teamName: pv.team?.teamName,
    university: pv.team?.universityName,
    rocketName: pv.rocket?.rocketName,
    targetAltitude: pv.rocket?.expectedAltitude,
    padColor: pv.team?.primaryColor,
  }));

  const queue: LineupRow[] = queueAssignments(state).map((a, i) => {
    const team = teamById(state, a.teamId);
    const rocket = state.rockets.find((r) => r.id === a.rocketId);
    return {
      position: a.queuePosition ?? i + 1,
      teamNumber: team?.teamNumber,
      teamName: team?.teamName ?? 'TBD',
      university: team?.universityName,
      altitude: rocket?.expectedAltitude,
      status: a.status,
      rowColor: team?.accentColor,
    };
  });

  const launched: LineupRow[] = launchedFlights(state).map((f) => {
    const team = teamById(state, f.teamId);
    return {
      teamNumber: team?.teamNumber,
      teamName: team?.teamName ?? 'TBD',
      university: team?.universityName,
      altitude: achievedAltitude(f) ?? '—',
      status: f.status,
      rowColor: team?.secondaryColor,
    };
  });

  return { pads, queue, launched };
}

function sampleData(): LineupData {
  return {
    pads: [
      { label: 'A', status: 'ready', teamNumber: '042', teamName: 'TEAM ASTRA', university: 'WESTERN TECH', rocketName: 'AEGIS MK II', targetAltitude: '30,000 FT', padColor: '#ff2a00' },
      { label: 'B', status: 'loading', teamNumber: '108', teamName: 'NOVA', university: 'PACIFIC STATE', rocketName: 'HYPERION', targetAltitude: '30,000 FT', padColor: '#2979ff' },
      { label: 'C', status: 'hold', teamNumber: '215', teamName: 'HELIOS', university: 'TU DELFT', rocketName: 'STRATOS IV', targetAltitude: '30,000 FT', padColor: '#00bfa5' },
      { label: 'D', status: 'open' },
    ],
    queue: [
      { position: 1, teamNumber: '073', teamName: 'IRON COMET', altitude: '10,000 FT' },
      { position: 2, teamNumber: '156', teamName: 'VANGUARD', altitude: '10,000 FT' },
      { position: 3, teamNumber: '091', teamName: 'APEX AEROSPACE', altitude: '10,000 FT' },
    ],
    launched: [
      { teamNumber: '127', teamName: 'ORBITAL DYNAMICS', altitude: '10,412 FT' },
      { teamNumber: '188', teamName: 'MERIDIAN', altitude: '28,740 FT' },
    ],
  };
}

const variants = [
  { id: 'broadcast', displayName: 'Broadcast Table', description: 'High-energy front-facing lineup table.' },
  { id: 'spatial', displayName: 'Spatial Drone Overlay', description: 'Fake-3D board floating over a drone shot.' },
  { id: 'control-wall', displayName: 'Launch Control Wall', description: 'Cinematic dark-glass mission-control look.' },
];

export const LaunchLineupTemplate = registerTemplate<LineupData>({
  id: 'launch-lineup-board',
  displayName: 'Launch Lineup Board',
  category: 'lineup',
  description: 'Pads, on-deck, queue and launched teams — the tactical board for setting up coverage.',
  variants,
  defaultVariant: 'broadcast',
  requiredData: ['pads', 'queue'],
  optionalData: ['launched'],
  defaultDurations: { in: 1.6, hold: 'infinite', out: 0.7 },
  supportsTransparent: true,
  supportsChromaKey: true,
  supportsSpatial: true,
  thumbnail: '🗂️',
  sampleData,
  resolve,
  Render: LineupBoard,
});
