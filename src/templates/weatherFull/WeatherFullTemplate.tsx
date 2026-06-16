import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, altitudeCountUp, rowCascadeIn, wipeIn } from '../../graphics/animation/animationPrimitives';
import { Kicker, StatChip, HudGrid } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { useWeather, compass } from '../../weather/useWeather';
import { WindCompass } from '../../weather/WindCompass';
import {
  effectiveReading,
  skySummary,
  windDisplay,
  windUnitLabel,
  SAMPLE_READING,
  SAMPLE_FORECAST,
  type WeatherGraphicData,
} from '../../weather/templateData';
import { DEFAULT_WEATHER } from '../../weather/types';
import type { WindForecastPoint } from '../../weather/types';
import './weatherFull.css';

function obsLabel(ms?: number): string {
  if (!ms) return 'LIVE';
  try {
    const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
    return `OBS ${t.replace(':', '')}Z`;
  } catch {
    return 'LIVE';
  }
}

function WeatherFullRender({ data, phase, onPhaseDone }: TemplateRenderProps<WeatherGraphicData>) {
  const root = useRef<HTMLDivElement>(null);
  const units = data.units ?? 'mph';
  const { snapshot } = useWeather({ station: data.station, lat: data.lat, lon: data.lon });
  const r = effectiveReading(data, snapshot);

  const forecast: WindForecastPoint[] = (snapshot?.forecast.length ? snapshot.forecast : SAMPLE_FORECAST).slice(0, 10);
  const maxKt = Math.max(1, ...forecast.map((p) => p.gustKt ?? p.windKt ?? 0)) * 1.1;

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        wipeIn(tl, q('.wfull__head .kicker'), { at: 0, dur: 0.34 });
        tl.fromTo(q('.wfull__title'), { yPercent: 60, opacity: 0, skewX: -8 }, { yPercent: 0, opacity: 1, skewX: 0, duration: 0.5, ease: EASE.slam }, 0.1);
        wipeIn(tl, q('.wfull__station'), { at: 0.3, dur: 0.3 });
        tl.fromTo(q('.wfull__temp .big'), { opacity: 0, scale: 1.2 }, { opacity: 1, scale: 1, duration: 0.5, ease: EASE.punch }, 0.35);
        if (r.tempF != null) altitudeCountUp(tl, q('.wfull__temp .big')[0] ?? null, { to: r.tempF, at: 0.35, dur: 0.9 });
        wipeIn(tl, q('.wfull__cond'), { at: 0.55, dur: 0.3 });
        rowCascadeIn(tl, q('.wfull__chips .stat-chip'), { at: 0.6, stagger: 0.07, y: 16 });
        tl.fromTo(q('.wfull__wind-col'), { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.55, ease: EASE.punch }, 0.5);
        tl.fromTo(q('.wfull__fc-h'), { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.34, ease: EASE.out }, 0.8);
        tl.fromTo(q('.wfull__bar-fill'), { height: 0 }, { height: (i: number) => `${((forecast[i]?.windKt ?? 0) / maxKt) * 100}%`, duration: 0.6, ease: EASE.out, stagger: 0.05 }, 0.9);
        rowCascadeIn(tl, q('.wfull__bar-spd, .wfull__bar-hr, .wfull__bar-dir'), { at: 1.0, stagger: 0.02, y: 12 });
        wipeIn(tl, q('.wfull__raw'), { at: 1.2, dur: 0.4 });
      },
      outro: ({ tl, q }) => {
        tl.to(q('.wfull__head, .wfull__main, .wfull__forecast, .wfull__raw'), { opacity: 0, y: -30, duration: 0.4, ease: EASE.powerIn, stagger: 0.05 }, 0);
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className="wfull" style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <HudGrid intensity={0.28} />
      <div className="wfull__head">
        <Kicker>RANGE WEATHER · LIVE</Kicker>
        <h1 className="wfull__title">{data.locationLabel}</h1>
        <div className="wfull__station">
          {r.stationId}
          {r.stationName ? ` · ${r.stationName}` : ''} · {obsLabel(r.observedAtMs)}
          {snapshot ? '' : ' · SAMPLE'}
        </div>
      </div>

      <div className="wfull__main">
        <div className="wfull__temp-col">
          <div className="wfull__temp">
            <span className="big">{r.tempF ?? '--'}</span>
            <span className="deg">°F</span>
          </div>
          <div className="wfull__cond">{skySummary(r)}</div>
          <div className="wfull__chips">
            <StatChip label="GUST" value={r.gustKt != null ? `${windDisplay(r.gustKt, units)} ${windUnitLabel(units)}` : '—'} tone="warn" />
            <StatChip label="HUMIDITY" value={r.humidityPct != null ? `${r.humidityPct}%` : '—'} />
            <StatChip label="DEWPOINT" value={r.dewpointF != null ? `${r.dewpointF}°F` : '—'} />
            <StatChip label="VISIBILITY" value={r.visibilityMi != null ? `${r.visibilityMi} MI` : '—'} />
          </div>
        </div>

        <div className="wfull__wind-col">
          <WindCompass dirDeg={r.windDirDeg} speed={windDisplay(r.windKt, units)} unit={windUnitLabel(units)} size={300} />
          <div className="wfull__wind-meta">
            <div className="l1">WIND {compass(r.windDirDeg)} {windDisplay(r.windKt, units)} {windUnitLabel(units)}</div>
            <div className="l2">GUSTING {windDisplay(r.gustKt ?? r.windKt, units)} {windUnitLabel(units)}</div>
          </div>
        </div>
      </div>

      <div className="wfull__forecast">
        <div className="wfull__fc-h">WIND FORECAST · NEXT HOURS</div>
        <div className="wfull__bars">
          {forecast.map((p, i) => {
            const gustH = ((p.gustKt ?? p.windKt ?? 0) / maxKt) * 100;
            return (
              <div className="wfull__bar" key={i}>
                <span className="wfull__bar-spd">{windDisplay(p.windKt, units)}</span>
                <div className="wfull__bar-track">
                  <div className="wfull__bar-gust" style={{ bottom: `${gustH}%` }} />
                  <div className="wfull__bar-fill" />
                </div>
                <span className="wfull__bar-dir" style={{ display: 'inline-block', transform: `rotate(${(p.dirDeg ?? 0) + 180}deg)` }}>
                  ↑
                </span>
                <span className="wfull__bar-hr">{p.time.slice(11, 16) || `+${i}`}</span>
              </div>
            );
          })}
        </div>
      </div>

      {r.rawMetar && (
        <div className="wfull__raw">
          <b>METAR </b>
          {r.rawMetar}
        </div>
      )}
    </div>
  );
}

export const WeatherFullTemplate = registerTemplate<WeatherGraphicData>({
  id: 'weather-full',
  displayName: 'Weather — Full Report',
  category: 'status',
  description: 'Full-screen broadcast weather: temp, wind compass, conditions and a live wind forecast strip.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  requiredData: [],
  defaultDurations: { in: 1.8, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🌪️',
  sampleData: () => ({
    station: DEFAULT_WEATHER.station,
    lat: DEFAULT_WEATHER.lat,
    lon: DEFAULT_WEATHER.lon,
    locationLabel: DEFAULT_WEATHER.locationLabel,
    units: 'mph',
    fallback: SAMPLE_READING,
    primaryColor: '#ff6d00',
    secondaryColor: '#ffd180',
    accentColor: '#40c4ff',
  }),
  Render: WeatherFullRender,
});
