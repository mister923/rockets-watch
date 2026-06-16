import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, rowCascadeIn, statPunch, wipeIn } from '../../graphics/animation/animationPrimitives';
import { BroadcastPanel, Kicker, StatRow } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { useWeather } from '../../weather/useWeather';
import { WindCompass } from '../../weather/WindCompass';
import {
  effectiveReading,
  skySummary,
  windDisplay,
  windUnitLabel,
  SAMPLE_READING,
  type WeatherGraphicData,
} from '../../weather/templateData';
import { DEFAULT_WEATHER } from '../../weather/types';
import './weatherThird.css';

function obsLabel(ms?: number): string {
  if (!ms) return 'LIVE';
  try {
    const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).format(ms);
    return `OBS ${t.replace(':', '')}Z`;
  } catch {
    return 'LIVE';
  }
}

function WeatherThirdRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<WeatherGraphicData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'right';
  const units = data.units ?? 'mph';
  const { snapshot } = useWeather({ station: data.station, lat: data.lat, lon: data.lon });
  const r = effectiveReading(data, snapshot);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        tl.fromTo(q('.wthird__panel'), { xPercent: layout === 'left' ? -60 : 60, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.55, ease: EASE.out }, 0);
        wipeIn(tl, q('.wthird__head .kicker'), { at: 0.2, dur: 0.34 });
        wipeIn(tl, q('.wthird__loc'), { at: 0.28, dur: 0.36 });
        statPunch(tl, q('.wthird__temp .big'), { at: 0.4, scaleFrom: 1.3, dur: 0.5 });
        tl.fromTo(q('.wind-compass'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.5, ease: EASE.punch }, 0.5);
        rowCascadeIn(tl, q('.wthird__rows .stat-row'), { at: 0.6, stagger: 0.08, y: 18 });
      },
      outro: ({ tl, q }) => {
        tl.to(q('.wthird__panel'), { xPercent: layout === 'left' ? -70 : 70, opacity: 0, duration: 0.42, ease: EASE.powerIn }, 0);
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className={`wthird wthird--${layout}`} style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <BroadcastPanel className="wthird__panel" edge scan={false}>
        <div className="wthird__head">
          <Kicker>RANGE WEATHER</Kicker>
          <div className="wthird__loc">{data.locationLabel}</div>
          <div className="wthird__station">
            {r.stationId}
            {r.stationName ? ` · ${r.stationName}` : ''} · {obsLabel(r.observedAtMs)}
          </div>
        </div>
        <div className="wthird__main">
          <div>
            <div className="wthird__temp">
              <span className="big">{r.tempF ?? '--'}°</span>
              <span className="unit">F</span>
            </div>
            <div className="wthird__cond">{skySummary(r)}</div>
          </div>
          <WindCompass dirDeg={r.windDirDeg} speed={windDisplay(r.windKt, units)} unit={windUnitLabel(units)} size={170} />
        </div>
        <div className="wthird__rows">
          <StatRow label="GUST" value={r.gustKt != null ? `${windDisplay(r.gustKt, units)} ${windUnitLabel(units)}` : '—'} emphasis />
          <StatRow label="VISIBILITY" value={r.visibilityMi != null ? `${r.visibilityMi} MI` : '—'} />
          <StatRow label="HUMIDITY" value={r.humidityPct != null ? `${r.humidityPct}%` : '—'} />
          <StatRow label="DEWPOINT" value={r.dewpointF != null ? `${r.dewpointF}°F` : '—'} />
        </div>
      </BroadcastPanel>
    </div>
  );
}

export const WeatherThirdTemplate = registerTemplate<WeatherGraphicData>({
  id: 'weather-third',
  displayName: 'Weather — 1/3 View',
  category: 'status',
  description: 'Side panel: temperature, wind compass, gust, visibility and conditions for the range.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['left', 'right'],
  defaultLayout: 'right',
  requiredData: [],
  defaultDurations: { in: 1.2, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🌦️',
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
  Render: WeatherThirdRender,
});
