import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { usePages } from '../../graphics/usePages';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  altitudeCountUp,
  lightSweep,
  rowCascadeIn,
  rowCascadeOut,
} from '../../graphics/animation/animationPrimitives';
import { StatusBadge, LightSweep } from '../../graphics/primitives';
import { applyTeamVars, parseFeet } from '../../graphics/format';
import { achievedAltitude, resultsRanked, teamById } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './results.css';

export interface ResultsRow {
  teamNumber?: string;
  teamName: string;
  university?: string;
  rocketName?: string;
  expectedAltitude?: string;
  actualAltitude?: string;
  status: string;
  recoveryStatus?: string;
  score?: string;
  color?: string;
}
export interface ResultsBoardData {
  title?: string;
  rows: ResultsRow[];
}

const ACHIEVED = new Set(['recovered', 'complete', 'launched']);

function ResultsBoardRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<ResultsBoardData>) {
  const root = useRef<HTMLDivElement>(null);
  const title = data.title ?? 'ALREADY LAUNCHED';
  const isTicker = variant === 'ticker';
  // ticker repeats the rows so the marquee scroll is seamless
  const size = variant === 'compact' ? 8 : 7;
  const board = usePages(data.rows, size);
  const rows = isTicker ? [...data.rows, ...data.rows] : board.rows;

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // header band slams in from the left, then a bevel grows under it
        tl.fromTo(
          q('.results__title > span'),
          { yPercent: 120, opacity: 0, skewX: -10 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.05 },
          0,
        );
        tl.fromTo(
          q('.results__header-bar'),
          { scaleX: 0 },
          { scaleX: 1, duration: 0.55, ease: EASE.out, transformOrigin: 'left' },
          0.05,
        );
        tl.fromTo(
          q('.results__col-head'),
          { opacity: 0, y: -10 },
          { opacity: 1, y: 0, duration: 0.3, ease: EASE.power, stagger: 0.04 },
          0.3,
        );

        if (isTicker) {
          tl.fromTo(
            q('.results__ticker-track .results__row'),
            { opacity: 0 },
            { opacity: 1, duration: 0.4, ease: EASE.out, stagger: 0.03 },
            0.2,
          );
        } else {
          // rows cascade in, bars grow from zero, big actual altitude counts up
          rowCascadeIn(tl, q('.results__row'), { at: 0.4, stagger: 0.08, x: -44, y: 0 });
          tl.fromTo(
            q('.results__bar-fill'),
            { scaleX: 0 },
            { scaleX: 1, duration: 0.7, ease: EASE.out, transformOrigin: 'left', stagger: 0.08 },
            0.5,
          );
          q('.results__actual-num').forEach((el) => {
            const to = Number((el as HTMLElement).dataset.ft);
            if (to > 0) altitudeCountUp(tl, el, { to, at: 0.55, dur: 0.95, suffix: ' FT' });
          });
          tl.fromTo(
            q('.results__badge'),
            { scale: 0.6, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.4, ease: EASE.punch, stagger: 0.08 },
            0.75,
          );
        }
        lightSweep(tl, q('.results__title-sweep'), { at: 0.6, dur: 0.95 });
      },
      hold: ({ tl, q }) => {
        if (isTicker) {
          // seamless marquee: scroll exactly one copy width, then loop
          tl.fromTo(
            q('.results__ticker-track'),
            { xPercent: 0 },
            { xPercent: -50, duration: 22, ease: 'none', repeat: -1 },
            0,
          );
        } else {
          tl.repeat(-1).repeatDelay(5);
          lightSweep(tl, q('.results__title-sweep'), { at: 0.5, dur: 1.1 });
        }
      },
      outro: ({ tl, q }) => {
        if (isTicker) {
          tl.to(q('.results'), { opacity: 0, duration: 0.35, ease: EASE.powerIn }, 0);
        } else {
          rowCascadeOut(tl, q('.results__row'), { at: 0, stagger: 0.03, x: -70 });
          tl.to(
            q('.results__title > span'),
            { yPercent: -120, opacity: 0, skewX: 10, duration: 0.34, ease: EASE.powerIn, stagger: 0.04 },
            0.16,
          );
          tl.to(q('.results__header-bar'), { scaleX: 0, duration: 0.3, ease: EASE.powerIn, transformOrigin: 'right' }, 0.18);
        }
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`results results--${variant}`}
      style={applyTeamVars('#1b54ff', '#cdd6e2', '#00e5ff')}
    >
      <div className="results__head">
        <div className="results__title">
          <span className="results__title-kicker">ROCKETS.WATCH</span>
          <span className="results__title-main">{title}</span>
          <LightSweep className="results__title-sweep" />
        </div>
        <span className="results__header-bar" aria-hidden />
      </div>

      {!isTicker && (
        <div className="results__col-heads">
          <span className="results__col-head results__col-head--rank">#</span>
          <span className="results__col-head results__col-head--team">TEAM</span>
          <span className="results__col-head results__col-head--target">TARGET</span>
          <span className="results__col-head results__col-head--actual">ACHIEVED</span>
          <span className="results__col-head results__col-head--status">STATUS</span>
        </div>
      )}

      <div className={isTicker ? 'results__ticker' : 'results__list'}>
        <div className={isTicker ? 'results__ticker-track' : 'results__list-inner'}>
          {rows.map((r, i) => {
            const actualFt = parseFeet(r.actualAltitude);
            // a place needs a measured altitude
            const rank = actualFt ? (isTicker ? i % data.rows.length : board.page * size + i) + 1 : 0;
            const expectedFt = parseFeet(r.expectedAltitude);
            const pct = actualFt && expectedFt ? Math.min(1.15, actualFt / expectedFt) : 0;
            const hit = actualFt && expectedFt ? actualFt / expectedFt : 0;
            const achieved = ACHIEVED.has(r.status);
            return (
              <div
                key={isTicker ? i : `${board.page}-${i}`}
                className={`results__row results__row--${r.status} ${rank && rank <= 3 && !isTicker ? `results__row--medal-${rank}` : ''}`}
                style={{ ['--row-color' as string]: r.color ?? 'var(--team-accent)' }}
              >
                <span className="results__rank">{rank || '–'}</span>
                <div className="results__team">
                  <span className="results__team-name">{r.teamName}</span>
                  <span className="results__team-sub">
                    {r.teamNumber ? `#${r.teamNumber}` : ''}
                    {r.teamNumber && r.university ? ' · ' : ''}
                    {r.university}
                    {r.rocketName ? ` · ${r.rocketName}` : ''}
                  </span>
                </div>
                <span className="results__target">{r.expectedAltitude ?? '—'}</span>
                <div className="results__actual">
                  <span
                    className={`results__actual-num ${hit >= 1 ? 'is-over' : ''}`}
                    data-ft={actualFt ?? 0}
                  >
                    {r.actualAltitude ?? (achieved ? '—' : '')}
                  </span>
                  {!isTicker && !!actualFt && (
                    <div className="results__bar" aria-hidden>
                      <span className="results__bar-fill" style={{ transform: `scaleX(${pct})` }} />
                    </div>
                  )}
                </div>
                <div className="results__status">
                  <StatusBadge
                    className="results__badge"
                    status={r.recoveryStatus && achieved ? r.recoveryStatus : r.status}
                  />
                  {r.score && <span className="results__score">{r.score}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function resolve(_binding: GraphicBinding, state: EventState): ResultsBoardData | null {
  const rows: ResultsRow[] = resultsRanked(state).map((f) => {
    const team = teamById(state, f.teamId);
    const rocket = state.rockets.find((r) => r.id === f.rocketId);
    return {
      teamNumber: team?.teamNumber,
      teamName: team?.teamName ?? 'TBD',
      university: team?.universityName,
      rocketName: rocket?.rocketName,
      expectedAltitude: f.expectedAltitude ?? rocket?.expectedAltitude,
      actualAltitude: achievedAltitude(f),
      status: f.status,
      recoveryStatus: f.recoveryStatus,
      score: f.score,
      color: team?.primaryColor,
    };
  });
  if (!rows.length) return null; // nothing flown yet
  return { title: 'ALREADY LAUNCHED', rows };
}

const SAMPLE: ResultsRow[] = [
  { teamNumber: '188', teamName: 'MERIDIAN', university: 'TU DELFT', rocketName: 'STRATOS IV', expectedAltitude: '30,000 FT', actualAltitude: '30,412 FT', status: 'recovered', recoveryStatus: 'recovered', score: '948', color: '#00bfa5' },
  { teamNumber: '042', teamName: 'TEAM ASTRA', university: 'WESTERN TECH', rocketName: 'AEGIS MK II', expectedAltitude: '30,000 FT', actualAltitude: '29,640 FT', status: 'complete', score: '921', color: '#ff2a00' },
  { teamNumber: '127', teamName: 'ORBITAL DYNAMICS', university: 'STATE POLY', rocketName: 'VERTEX', expectedAltitude: '30,000 FT', actualAltitude: '27,980 FT', status: 'recovered', recoveryStatus: 'recovered', score: '880', color: '#2979ff' },
  { teamNumber: '073', teamName: 'IRON COMET', university: 'NORTHERN INST', rocketName: 'HALCYON', expectedAltitude: '10,000 FT', actualAltitude: '10,210 FT', status: 'launched', score: '812', color: '#ffb020' },
  { teamNumber: '215', teamName: 'HELIOS', university: 'PACIFIC STATE', rocketName: 'SUNDIVER', expectedAltitude: '10,000 FT', actualAltitude: '9,140 FT', status: 'launched', color: '#ff6f3d' },
  { teamNumber: '301', teamName: 'VANGUARD', university: 'CAPITAL UNI', rocketName: 'LONGBOW', expectedAltitude: '10,000 FT', status: 'scrubbed', color: '#7e8aa3' },
  { teamNumber: '156', teamName: 'APEX AEROSPACE', university: 'GULF TECH', rocketName: 'TALON', expectedAltitude: '30,000 FT', actualAltitude: '—', status: 'failed', color: '#c0392b' },
];

export const ResultsBoardTemplate = registerTemplate<ResultsBoardData>({
  id: 'results-board',
  displayName: 'Results Board',
  category: 'results',
  description: 'Premium scoreboard of teams that have already launched — target vs achieved altitude, recovery + status.',
  variants: [
    { id: 'full', displayName: 'Full Board', description: 'Full-frame ranked results table.' },
    { id: 'compact', displayName: 'Compact Side Board', description: 'Narrow side board for over-footage use.' },
    { id: 'ticker', displayName: 'Ticker', description: 'Single scrolling row of results for the lower edge.' },
  ],
  defaultVariant: 'full',
  requiredData: ['rows'],
  optionalData: ['title'],
  defaultDurations: { in: 1.8, hold: 'infinite', out: 0.7 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🏁',
  sampleData: () => ({ title: 'ALREADY LAUNCHED', rows: SAMPLE }),
  resolve,
  Render: ResultsBoardRender,
});
