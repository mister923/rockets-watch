import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, altitudeCountUp, lightSweep } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { leaderboard } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './altCompare.css';

export interface AltCompareRow {
  teamName: string;
  university?: string;
  expectedFt?: number;
  actualFt?: number;
  rank?: number;
  division?: string;
  color?: string;
}
export interface AltCompareData {
  title?: string;
  maxFt?: number;
  rows: AltCompareRow[];
}

/** Round a max altitude up to a clean scale top. */
function niceMax(ft: number): number {
  if (ft <= 0) return 10000;
  const step = ft > 30000 ? 10000 : ft > 12000 ? 5000 : 2000;
  return Math.ceil((ft * 1.08) / step) * step;
}

function AltCompareRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<AltCompareData>) {
  const root = useRef<HTMLDivElement>(null);
  const isRanking = variant === 'ranking';
  const title = data.title ?? (isRanking ? 'TARGET RANKING' : 'EXPECTED VS ACHIEVED');

  let rows = data.rows;
  if (isRanking) {
    rows = [...data.rows].sort((a, b) => (b.actualFt ?? b.expectedFt ?? 0) - (a.actualFt ?? a.expectedFt ?? 0));
  }

  const dataMax = Math.max(
    1,
    ...data.rows.flatMap((r) => [r.expectedFt ?? 0, r.actualFt ?? 0]),
  );
  const maxFt = data.maxFt ?? niceMax(dataMax);
  const ticks = 5;
  const scale = Array.from({ length: ticks + 1 }, (_, i) => Math.round((maxFt * (ticks - i)) / ticks));

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        tl.fromTo(
          q('.altc__title > span'),
          { yPercent: 120, opacity: 0, skewX: -8 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam, stagger: 0.05 },
          0,
        );
        tl.fromTo(q('.altc__title-bar'), { scaleX: 0 }, { scaleX: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'left' }, 0.1);
        // scale lines draw in
        tl.fromTo(
          q('.altc__scale-row'),
          { opacity: 0, x: -16 },
          { opacity: 1, x: 0, duration: 0.3, ease: EASE.power, stagger: 0.04 },
          0.2,
        );
        // columns rise
        tl.fromTo(
          q('.altc__col'),
          { yPercent: 24, opacity: 0 },
          { yPercent: 0, opacity: 1, duration: 0.45, ease: EASE.out, stagger: 0.08 },
          0.3,
        );
        // bars grow from 0 height
        tl.fromTo(
          q('.altc__bar'),
          { scaleY: 0 },
          { scaleY: 1, duration: 0.85, ease: EASE.out, transformOrigin: 'bottom', stagger: 0.07 },
          0.45,
        );
        // rockets ride to the top of each bar
        tl.fromTo(
          q('.altc__rocket'),
          { opacity: 0, yPercent: 60 },
          { opacity: 1, yPercent: 0, duration: 0.6, ease: EASE.out, stagger: 0.07 },
          0.55,
        );
        // readouts count up
        q('.altc__readout-num').forEach((el) => {
          const to = Number((el as HTMLElement).dataset.ft);
          if (to > 0) altitudeCountUp(tl, el, { to, at: 0.5, dur: 0.95, suffix: ' FT' });
        });
        tl.fromTo(
          q('.altc__label'),
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.34, ease: EASE.power, stagger: 0.06 },
          0.7,
        );
        lightSweep(tl, q('.altc__title-sweep'), { at: 0.7, dur: 0.95 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.altc__title-sweep'), { at: 0.5, dur: 1.1 });
        tl.to(q('.altc__rocket'), { yPercent: -8, duration: 1.4, ease: 'sine.inOut', yoyo: true, repeat: 1, stagger: 0.12 }, 0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.altc__bar'), { scaleY: 0, duration: 0.35, ease: EASE.powerIn, transformOrigin: 'bottom', stagger: 0.03 }, 0);
        tl.to(q('.altc__col'), { yPercent: 24, opacity: 0, duration: 0.3, ease: EASE.powerIn, stagger: 0.03 }, 0.12);
        tl.to(q('.altc__title > span'), { yPercent: -120, opacity: 0, duration: 0.32, ease: EASE.powerIn, stagger: 0.04 }, 0.22);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`altc altc--${variant}`}
      style={applyTeamVars('#1b54ff', '#cdd6e2', '#00e5ff')}
    >
      <div className="altc__title">
        <span className="altc__title-kicker">ALTITUDE</span>
        <span className="altc__title-main">{title}</span>
        <LightSweep className="altc__title-sweep" />
        <span className="altc__title-bar" aria-hidden />
      </div>

      {!isRanking && (
        <div className="altc__legend">
          <span className="altc__legend-item altc__legend-item--expected">TARGET</span>
          <span className="altc__legend-item altc__legend-item--actual">ACHIEVED</span>
        </div>
      )}

      <div className="altc__plot">
        <div className="altc__scale" aria-hidden>
          {scale.map((v, i) => (
            <div className="altc__scale-row" key={i}>
              <span className="altc__scale-num">{v.toLocaleString()}</span>
              <span className="altc__scale-line" />
            </div>
          ))}
        </div>

        <div className="altc__cols">
          {rows.map((r, i) => {
            const expPct = r.expectedFt ? Math.min(1, r.expectedFt / maxFt) : 0;
            const actPct = r.actualFt ? Math.min(1, r.actualFt / maxFt) : 0;
            const over = r.actualFt && r.expectedFt ? r.actualFt >= r.expectedFt : false;
            return (
              <div
                className="altc__col"
                key={i}
                style={{ ['--bar-color' as string]: r.color ?? 'var(--team-accent)' }}
              >
                <div className="altc__bars">
                  {!isRanking && (
                    <div className="altc__bar-wrap">
                      <div className="altc__bar altc__bar--expected" style={{ height: `${expPct * 100}%` }}>
                        <span className="altc__rocket" aria-hidden>🎯</span>
                      </div>
                    </div>
                  )}
                  <div className="altc__bar-wrap">
                    <div
                      className={`altc__bar altc__bar--actual ${over ? 'is-over' : ''}`}
                      style={{ height: `${(isRanking ? Math.max(actPct, expPct) : actPct) * 100}%` }}
                    >
                      <span className="altc__rocket" aria-hidden>🚀</span>
                      <span className="altc__readout">
                        <span
                          className="altc__readout-num"
                          data-ft={(isRanking ? r.actualFt ?? r.expectedFt : r.actualFt) ?? 0}
                        >
                          0 FT
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="altc__label">
                  {isRanking && r.rank != null && <span className="altc__rank">{i + 1}</span>}
                  <span className="altc__team">{r.teamName}</span>
                  {r.university && <span className="altc__uni">{r.university}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): AltCompareData | null {
  const metric = binding.metric ?? 'actual';
  const rows: AltCompareRow[] = leaderboard(state, { division: binding.division, metric, ranked: true }).slice(0, 7).map((row) => ({
    teamName: row.team.teamName,
    university: row.team.universityName,
    expectedFt: row.expectedFt,
    actualFt: row.actualFt,
    rank: row.rank,
    division: row.team.division,
    color: row.team.primaryColor,
  }));
  if (!rows.length) return null; // nothing flown yet
  return { title: binding.division ? `${binding.division} · ALTITUDE` : undefined, rows };
}

const SAMPLE: AltCompareRow[] = [
  { teamName: 'MERIDIAN', university: 'TU DELFT', expectedFt: 30000, actualFt: 30412, rank: 1, color: '#00bfa5' },
  { teamName: 'ASTRA', university: 'WESTERN TECH', expectedFt: 30000, actualFt: 29640, rank: 2, color: '#ff2a00' },
  { teamName: 'ORBITAL', university: 'STATE POLY', expectedFt: 30000, actualFt: 27980, rank: 3, color: '#2979ff' },
  { teamName: 'IRON COMET', university: 'NORTHERN', expectedFt: 10000, actualFt: 10210, rank: 4, color: '#ffb020' },
  { teamName: 'HELIOS', university: 'PACIFIC', expectedFt: 10000, actualFt: 9140, rank: 5, color: '#ff6f3d' },
];

export const AltitudeComparisonTemplate = registerTemplate<AltCompareData>({
  id: 'altitude-comparison',
  displayName: 'Altitude Comparison',
  category: 'comparison',
  description: 'Animated altitude bars comparing target vs achieved (or a target ranking) with rocket icons + count-ups.',
  variants: [
    { id: 'expected-vs-actual', displayName: 'Expected vs Actual', description: 'Paired target/achieved bars per team.' },
    { id: 'ranking', displayName: 'Target Ranking', description: 'Single bar per team, sorted tallest first.' },
  ],
  defaultVariant: 'expected-vs-actual',
  requiredData: ['rows'],
  optionalData: ['title', 'maxFt'],
  defaultDurations: { in: 1.9, hold: 'infinite', out: 0.7 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '📊',
  sampleData: () => ({ rows: SAMPLE }),
  resolve,
  Render: AltCompareRender,
});
