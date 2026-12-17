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
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars, formatFeet, parseFeet } from '../../graphics/format';
import { leaderboard } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './leaderboard.css';

export interface LeaderboardRow {
  rank: number;
  teamNumber?: string;
  teamName: string;
  university?: string;
  expectedAltitude?: string;
  actualAltitude?: string;
  flights?: number;
  score?: string;
  color?: string;
}
export interface DivisionLeaderboardData {
  division?: string;
  metricLabel?: string;
  rows: LeaderboardRow[];
}

const MEDAL = ['', 'gold', 'silver', 'bronze'];

function DivisionLeaderboardRender({
  data,
  variant,
  phase,
  onPhaseDone,
}: TemplateRenderProps<DivisionLeaderboardData>) {
  const root = useRef<HTMLDivElement>(null);
  const board = usePages(data.rows, 8);
  const byScore = variant === 'score';
  const metricLabel = data.metricLabel ?? (byScore ? 'SCORE' : 'ACHIEVED');
  const lastCol = byScore ? 'SCORE' : 'FLIGHTS';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // strong header band builds
        tl.fromTo(q('.lb__band'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'left' }, 0);
        tl.fromTo(
          q('.lb__title > span'),
          { yPercent: 120, opacity: 0, skewX: -8 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.05 },
          0.12,
        );
        tl.fromTo(q('.lb__division'), { opacity: 0, x: 30 }, { opacity: 1, x: 0, duration: 0.4, ease: EASE.out }, 0.3);
        tl.fromTo(
          q('.lb__col-head'),
          { opacity: 0, y: -10 },
          { opacity: 1, y: 0, duration: 0.3, ease: EASE.power, stagger: 0.04 },
          0.34,
        );
        // rows cascade
        rowCascadeIn(tl, q('.lb__row'), { at: 0.45, stagger: 0.08, x: -40, y: 0 });
        // medal chips pop for the podium
        tl.fromTo(
          q('.lb__rank--medal'),
          { scale: 0.5, opacity: 0, rotate: -12 },
          { scale: 1, opacity: 1, rotate: 0, duration: 0.45, ease: EASE.punch, stagger: 0.1 },
          0.6,
        );
        // highlighted metric counts up
        q('.lb__metric-num').forEach((el) => {
          const to = Number((el as HTMLElement).dataset.ft);
          if (to > 0) altitudeCountUp(tl, el, { to, at: 0.55, dur: 0.95, suffix: ' FT' });
        });
        lightSweep(tl, q('.lb__title-sweep'), { at: 0.7, dur: 0.95 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.lb__title-sweep'), { at: 0.5, dur: 1.1 });
      },
      outro: ({ tl, q }) => {
        rowCascadeOut(tl, q('.lb__row'), { at: 0, stagger: 0.03, x: -70 });
        tl.to(q('.lb__title > span'), { yPercent: -120, opacity: 0, duration: 0.32, ease: EASE.powerIn, stagger: 0.04 }, 0.16);
        tl.to(q('.lb__band'), { scaleX: 0, duration: 0.3, ease: EASE.powerIn, transformOrigin: 'right' }, 0.2);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`lb lb--${variant}`}
      style={applyTeamVars('#1b54ff', '#cdd6e2', '#00e5ff')}
    >
      <div className="lb__header">
        <span className="lb__band" aria-hidden />
        <div className="lb__title">
          <span className="lb__title-kicker">LEADERBOARD</span>
          <span className="lb__title-main">{data.division ?? 'OVERALL'}</span>
          <LightSweep className="lb__title-sweep" />
        </div>
        <div className="lb__division">
          <span className="lb__division-metric">{metricLabel}</span>
          <span className="lb__division-rank">RANKED</span>
        </div>
      </div>

      <div className="lb__col-heads">
        <span className="lb__col-head lb__col-head--rank">RANK</span>
        <span className="lb__col-head lb__col-head--team">TEAM</span>
        <span className="lb__col-head lb__col-head--uni">UNIVERSITY</span>
        <span className="lb__col-head lb__col-head--exp">EXPECTED</span>
        <span className={`lb__col-head lb__col-head--ach ${!byScore ? 'is-hot' : ''}`}>ACHIEVED</span>
        <span className={`lb__col-head lb__col-head--last ${byScore ? 'is-hot' : ''}`}>{lastCol}</span>
      </div>

      <div className="lb__rows">
        {board.rows.map((r, i) => {
          const medal = r.rank <= 3 ? MEDAL[r.rank] : '';
          const achFt = parseFeet(r.actualAltitude);
          const highlightFt = byScore ? undefined : achFt;
          return (
            <div
              key={`${board.page}-${i}`}
              className={`lb__row ${medal ? `lb__row--${medal}` : ''}`}
              style={{ ['--row-color' as string]: r.color ?? 'var(--team-accent)' }}
            >
              <span className={`lb__rank ${medal ? 'lb__rank--medal' : ''}`}>{r.rank}</span>
              <div className="lb__team">
                <span className="lb__team-name">{r.teamName}</span>
                {r.teamNumber && <span className="lb__team-num">#{r.teamNumber}</span>}
              </div>
              <span className="lb__uni">{r.university ?? '—'}</span>
              <span className="lb__exp">{r.expectedAltitude ?? '—'}</span>
              <span className={`lb__ach ${!byScore ? 'is-hot' : ''}`}>
                {highlightFt ? (
                  <span className="lb__metric-num" data-ft={highlightFt}>{r.actualAltitude}</span>
                ) : (
                  r.actualAltitude ?? '—'
                )}
              </span>
              <span className={`lb__last ${byScore ? 'is-hot' : ''}`}>
                {byScore ? r.score ?? '—' : r.flights != null ? `${r.flights}` : '—'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): DivisionLeaderboardData | null {
  const variantScore = binding.metric === 'score';
  const metric = binding.metric ?? (variantScore ? 'score' : 'actual');
  const rows: LeaderboardRow[] = leaderboard(state, { division: binding.division, metric, ranked: true }).map((row) => ({
    rank: row.rank,
    teamNumber: row.team.teamNumber,
    teamName: row.team.teamName,
    university: row.team.universityName,
    expectedAltitude: row.expectedFt != null ? formatFeet(row.expectedFt) : row.rocket?.expectedAltitude,
    actualAltitude: row.actualFt != null ? formatFeet(row.actualFt) : undefined,
    flights: row.flight && ['launched', 'recovered', 'complete'].includes(row.flight.status) ? 1 : 0,
    score: row.scoreValue != null ? String(Math.round(row.scoreValue)) : row.flight?.score,
    color: row.team.primaryColor,
  }));
  if (!rows.length) return null; // nobody to rank yet
  return {
    division: binding.division,
    metricLabel: metric === 'score' ? 'SCORE' : 'ALTITUDE',
    rows,
  };
}

const SAMPLE: LeaderboardRow[] = [
  { rank: 1, teamNumber: '188', teamName: 'MERIDIAN', university: 'TU DELFT', expectedAltitude: '30,000 FT', actualAltitude: '30,412 FT', flights: 1, score: '948', color: '#00bfa5' },
  { rank: 2, teamNumber: '042', teamName: 'TEAM ASTRA', university: 'WESTERN TECH', expectedAltitude: '30,000 FT', actualAltitude: '29,640 FT', flights: 1, score: '921', color: '#ff2a00' },
  { rank: 3, teamNumber: '127', teamName: 'ORBITAL DYNAMICS', university: 'STATE POLY', expectedAltitude: '30,000 FT', actualAltitude: '27,980 FT', flights: 1, score: '880', color: '#2979ff' },
  { rank: 4, teamNumber: '073', teamName: 'IRON COMET', university: 'NORTHERN INST', expectedAltitude: '10,000 FT', actualAltitude: '10,210 FT', flights: 1, score: '812', color: '#ffb020' },
  { rank: 5, teamNumber: '215', teamName: 'HELIOS', university: 'PACIFIC STATE', expectedAltitude: '10,000 FT', actualAltitude: '9,140 FT', flights: 1, score: '764', color: '#ff6f3d' },
  { rank: 6, teamNumber: '301', teamName: 'VANGUARD', university: 'CAPITAL UNI', expectedAltitude: '10,000 FT', actualAltitude: '8,420 FT', flights: 1, score: '690', color: '#9b59b6' },
];

export const DivisionLeaderboardTemplate = registerTemplate<DivisionLeaderboardData>({
  id: 'division-leaderboard',
  displayName: 'Division Leaderboard',
  category: 'comparison',
  description: 'Olympic-style division rankings — rank, team, university, expected, achieved + flights/score, with medal accents.',
  variants: [
    { id: 'altitude', displayName: 'By Altitude', description: 'Highlights the achieved-altitude column.' },
    { id: 'score', displayName: 'By Score', description: 'Highlights the score column.' },
  ],
  defaultVariant: 'altitude',
  requiredData: ['rows'],
  optionalData: ['division', 'metricLabel'],
  defaultDurations: { in: 1.7, hold: 'infinite', out: 0.7 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🥇',
  sampleData: () => ({ division: '30K COTS', metricLabel: 'ALTITUDE', rows: SAMPLE }),
  resolve,
  Render: DivisionLeaderboardRender,
});
