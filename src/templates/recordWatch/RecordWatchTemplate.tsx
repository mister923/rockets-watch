import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  EASE,
  altitudeCountUp,
  impactFlash,
  lightSweep,
  rowCascadeIn,
  statPunch,
} from '../../graphics/animation/animationPrimitives';
import { Kicker, LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { leaderboard, teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './recordWatch.css';

export interface RecordEntry {
  label: string;
  valueFt: number;
  holder?: string;
}

export interface RecordWatchData {
  teamName: string;
  rocketName?: string;
  targetFt?: number;
  targetLabel?: string;
  records: RecordEntry[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

function fmt(ft: number): string {
  return `${Math.round(ft).toLocaleString()}`;
}

function RecordWatchRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<RecordWatchData>) {
  const root = useRef<HTMLDivElement>(null);
  const isGauge = variant === 'gauge';

  const target = data.targetFt ?? 0;
  const records = data.records ?? [];
  const max = Math.max(target, ...records.map((r) => r.valueFt), 1) * 1.08;

  // headline: does the target beat the top record?
  const topRecord = records.reduce<RecordEntry | undefined>(
    (best, r) => (best == null || r.valueFt > best.valueFt ? r : best),
    undefined,
  );
  const beats = topRecord ? target > topRecord.valueFt : false;
  const approaches = topRecord ? !beats && target >= topRecord.valueFt * 0.92 : false;
  const verdict = beats ? 'RECORD PACE' : approaches ? 'CLOSING IN' : 'CHASING THE RECORD';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        tl.fromTo(q('.rwatch__edge'), { scaleY: 0, opacity: 1 }, { scaleY: 1, duration: 0.4, ease: EASE.out, transformOrigin: 'top' }, 0);
        tl.fromTo(
          q('.rwatch__kicker'),
          { opacity: 0, x: -22 },
          { opacity: 1, x: 0, duration: 0.34, ease: EASE.power },
          0.08,
        );
        tl.fromTo(
          q('.rwatch__team'),
          { yPercent: 110, opacity: 0, skewX: -7 },
          { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam },
          0.16,
        );
        tl.fromTo(q('.rwatch__rocket'), { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.32, ease: EASE.out }, 0.3);

        if (isGauge) {
          // scale + target column rise; record lines settle in
          tl.fromTo(q('.rwatch__scale'), { opacity: 0 }, { opacity: 1, duration: 0.4, ease: EASE.out }, 0.2);
          tl.fromTo(
            q('.rwatch__column-fill'),
            { height: '0%' },
            { height: `${Math.min(1, target / max) * 100}%`, duration: 1.15, ease: EASE.out },
            0.4,
          );
          tl.fromTo(
            q('.rwatch__line'),
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.5, ease: EASE.out, transformOrigin: 'left', stagger: 0.12 },
            0.6,
          );
          tl.fromTo(q('.rwatch__line-label'), { opacity: 0, x: 14 }, { opacity: 1, x: 0, duration: 0.36, ease: EASE.out, stagger: 0.12 }, 0.7);
        } else {
          // horizontal bars grow in
          rowCascadeIn(tl, q('.rwatch__bar-row'), { at: 0.4, stagger: 0.1, x: -30, y: 0 });
          tl.fromTo(
            q('.rwatch__bar-fill'),
            { width: '0%' },
            {
              width: (_i: number, el: Element) => (el as HTMLElement).dataset.fill ?? '0%',
              duration: 1.0,
              ease: EASE.out,
              stagger: 0.1,
            },
            0.5,
          );
        }

        // big numeric readout counts up
        statPunch(tl, q('.rwatch__readout-value'), { at: 0.6, scaleFrom: 1.3, dur: 0.4 });
        altitudeCountUp(tl, q('.rwatch__readout-value')[0] ?? null, { to: target, at: 0.55, dur: 1.1, suffix: ' FT' });
        impactFlash(tl, q('.rwatch__flash'), { at: beats ? 1.6 : 1.4, peak: 0.5 });
        tl.fromTo(q('.rwatch__verdict'), { opacity: 0, scale: 1.2, y: 10 }, { opacity: 1, scale: 1, y: 0, duration: 0.45, ease: EASE.punch }, 1.5);
        lightSweep(tl, q('.rwatch__sweep'), { at: 0.9, dur: 0.95 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(4.5);
        lightSweep(tl, q('.rwatch__sweep'), { at: 0.5, dur: 1.1 });
        if (beats) tl.fromTo(q('.rwatch__verdict'), { filter: 'brightness(1)' }, { filter: 'brightness(1.4)', duration: 0.9, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.rwatch__line, .rwatch__bar-row'), { opacity: 0, x: 40, duration: 0.28, ease: EASE.powerIn, stagger: 0.03 }, 0);
        tl.to(q('.rwatch__panel'), { opacity: 0, xPercent: -8, duration: 0.4, ease: EASE.powerIn }, 0.08);
        tl.to(q('.rwatch__edge'), { scaleY: 0, opacity: 0, duration: 0.3, ease: EASE.powerIn, transformOrigin: 'top' }, 0.1);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`rwatch rwatch--${variant} ${beats ? 'is-record' : ''}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="rwatch__edge" aria-hidden />
      <div className="rwatch__panel">
        <span className="rwatch__flash" aria-hidden />
        <div className="rwatch__head">
          <Kicker className="rwatch__kicker">RECORD WATCH</Kicker>
          <h1 className="rwatch__team">
            {data.teamName}
            <LightSweep className="rwatch__sweep" />
          </h1>
          {data.rocketName && <div className="rwatch__rocket">{data.rocketName}</div>}
        </div>

        <div className="rwatch__readout">
          <span className="rwatch__readout-value" data-anim="readout">
            0 FT
          </span>
          <span className="rwatch__readout-label">{data.targetLabel ?? 'TARGET ALTITUDE'}</span>
          <span className={`rwatch__verdict rwatch__verdict--${beats ? 'beat' : approaches ? 'near' : 'chase'}`}>{verdict}</span>
        </div>

        {isGauge ? (
          <div className="rwatch__gauge">
            <div className="rwatch__column">
              <div className="rwatch__column-fill" data-anim="column">
                <span className="rwatch__column-cap">{fmt(target)}</span>
              </div>
              {records.map((r, i) => {
                const pct = Math.min(1, r.valueFt / max) * 100;
                const exceeded = target >= r.valueFt;
                return (
                  <div
                    key={i}
                    className={`rwatch__line ${exceeded ? 'is-exceeded' : ''}`}
                    style={{ bottom: `${pct}%` }}
                  >
                    <span className="rwatch__line-rule" aria-hidden />
                  </div>
                );
              })}
            </div>
            <div className="rwatch__scale">
              {records.map((r, i) => {
                const pct = Math.min(1, r.valueFt / max) * 100;
                return (
                  <div key={i} className="rwatch__line-label" style={{ bottom: `${pct}%` }}>
                    <span className="rwatch__line-name">{r.label}</span>
                    <span className="rwatch__line-val">
                      {fmt(r.valueFt)} FT{r.holder ? ` · ${r.holder}` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="rwatch__bars">
            <div className="rwatch__bar-row is-target">
              <div className="rwatch__bar-head">
                <span className="rwatch__bar-name">{data.targetLabel ?? 'YOUR TARGET'}</span>
                <span className="rwatch__bar-val">{fmt(target)} FT</span>
              </div>
              <div className="rwatch__bar-track">
                <div className="rwatch__bar-fill is-target" data-fill={`${Math.min(1, target / max) * 100}%`} />
              </div>
            </div>
            {records.map((r, i) => {
              const exceeded = target >= r.valueFt;
              return (
                <div key={i} className={`rwatch__bar-row ${exceeded ? 'is-exceeded' : ''}`}>
                  <div className="rwatch__bar-head">
                    <span className="rwatch__bar-name">
                      {r.label}
                      {r.holder && <span className="rwatch__bar-holder"> · {r.holder}</span>}
                    </span>
                    <span className="rwatch__bar-val">{fmt(r.valueFt)} FT</span>
                  </div>
                  <div className="rwatch__bar-track">
                    <div className="rwatch__bar-fill" data-fill={`${Math.min(1, r.valueFt / max) * 100}%`} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): RecordWatchData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;

  const records: RecordEntry[] = [];
  if (state.meta.eventRecordFt) {
    records.push({
      label: 'EVENT RECORD',
      valueFt: state.meta.eventRecordFt,
      holder: state.meta.eventRecordHolder,
    });
  }
  const leader = leaderboard(state, { division: team.division, metric: 'actual' })[0];
  if (leader?.actualFt) {
    records.push({
      label: 'CATEGORY LEADER',
      valueFt: leader.actualFt,
      holder: leader.team.teamName,
    });
  }

  if (!records.length) return null; // nothing to chase yet

  return {
    teamName: team.teamName,
    rocketName: rocket?.rocketName,
    targetFt: rocket?.expectedAltitudeFt,
    targetLabel: 'TARGET ALTITUDE',
    records,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<RecordWatchData>),
  };
}

export const RecordWatchTemplate = registerTemplate<RecordWatchData>({
  id: 'record-watch',
  displayName: 'Record Watch',
  category: 'comparison',
  description: 'Stakes graphic: the current team\'s target altitude against the event record, category leader and school record.',
  variants: [
    { id: 'gauge', displayName: 'Climb Gauge', description: 'Vertical climb column with record marker lines' },
    { id: 'bars', displayName: 'Bars', description: 'Horizontal bars: target vs each record' },
  ],
  defaultVariant: 'gauge',
  requiredData: ['team', 'records'],
  defaultDurations: { in: 2.0, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🏆',
  sampleData: () => ({
    teamName: 'TEAM ASTRA',
    rocketName: 'AEGIS MK II',
    targetFt: 30000,
    targetLabel: 'TARGET ALTITUDE',
    records: [
      { label: 'EVENT RECORD', valueFt: 47821, holder: 'TEAM ASTRA 2024' },
      { label: 'CATEGORY LEADER', valueFt: 28740, holder: 'MERIDIAN' },
      { label: 'SCHOOL RECORD', valueFt: 31200, holder: 'WESTERN TECH 2023' },
    ],
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: RecordWatchRender,
});
