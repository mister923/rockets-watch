import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, panelBuild, panelCollapse } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { useWeather, compass } from '../../weather/useWeather';
import { effectiveReading, windDisplay, windUnitLabel, type WeatherGraphicData } from '../../weather/templateData';
import { SAMPLE_READING } from '../../weather/templateData';
import { DEFAULT_WEATHER } from '../../weather/types';
import './weatherBug.css';

function WeatherBugRender({ data, options, phase, onPhaseDone }: TemplateRenderProps<WeatherGraphicData>) {
  const root = useRef<HTMLDivElement>(null);
  const layout = (options.layout as string) ?? 'bottom-right';
  const units = data.units ?? 'mph';
  const { snapshot } = useWeather({ station: data.station, lat: data.lat, lon: data.lon });
  const r = effectiveReading(data, snapshot);

  const [face, setFace] = useState(0); // 0 = temp, 1 = wind
  useEffect(() => {
    const t = setInterval(() => setFace((f) => (f === 0 ? 1 : 0)), 5000);
    return () => clearInterval(t);
  }, []);

  // sweep + flip on face change
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = root.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.wbug__sweep', { xPercent: -160, opacity: 0.9 }, { xPercent: 260, duration: 0.65, ease: EASE.smooth, onComplete: () => gsap.set('.wbug__sweep', { opacity: 0 }) });
      gsap.fromTo('.wbug__value', { rotationX: -70, opacity: 0, transformOrigin: '50% 50% -30px' }, { rotationX: 0, opacity: 1, duration: 0.34, ease: EASE.softPunch });
      gsap.fromTo('.wbug__label, .wbug__sub', { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.3, ease: EASE.out });
    }, el);
    return () => ctx.revert();
  }, [face]);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => panelBuild(tl, q('.wbug__panel'), { at: 0, from: layout.includes('left') ? 'left' : 'right', dur: 0.5 }),
      outro: ({ tl, q }) => panelCollapse(tl, q('.wbug__panel'), { at: 0, to: layout.includes('left') ? 'left' : 'right', dur: 0.4 }),
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className={`wbug wbug--${layout}`} style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <div className="wbug__panel">
        <span className="wbug__icon">{face === 0 ? '🌡️' : '💨'}</span>
        <div className="wbug__body">
          <div className="wbug__loc">{data.locationLabel}</div>
          <div className="wbug__face">
            {face === 0 ? (
              <>
                <div className="wbug__label">TEMPERATURE</div>
                <div className="wbug__value">{r.tempF ?? '--'}°<small>F</small></div>
                <div className="wbug__sub">{r.humidityPct != null ? `${r.humidityPct}% RH` : 'HUMIDITY —'}</div>
              </>
            ) : (
              <>
                <div className="wbug__label">WIND</div>
                <div className="wbug__value">
                  {windDisplay(r.windKt, units)}
                  <small>{windUnitLabel(units)}</small>
                </div>
                <div className="wbug__sub">
                  {compass(r.windDirDeg)} · GUST {windDisplay(r.gustKt ?? r.windKt, units)}
                </div>
              </>
            )}
            <LightSweep className="wbug__sweep" />
          </div>
        </div>
      </div>
    </div>
  );
}

export const WeatherBugTemplate = registerTemplate<WeatherGraphicData>({
  id: 'weather-bug',
  displayName: 'Weather Bug — Temp / Wind',
  category: 'status',
  description: 'Corner bug that sweeps between temperature and live wind for the launch range.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['bottom-right', 'bottom-left', 'top-right', 'top-left'],
  defaultLayout: 'bottom-right',
  requiredData: [],
  defaultDurations: { in: 0.6, hold: 'infinite', out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🌤️',
  sampleData: () => ({
    station: DEFAULT_WEATHER.station,
    lat: DEFAULT_WEATHER.lat,
    lon: DEFAULT_WEATHER.lon,
    locationLabel: DEFAULT_WEATHER.locationLabel,
    units: 'mph',
    fallback: SAMPLE_READING,
    primaryColor: '#ff6d00',
    secondaryColor: '#fff3e0',
    accentColor: '#40c4ff',
  }),
  Render: WeatherBugRender,
});
