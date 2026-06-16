import type { WeatherReading, WeatherSnapshot, WindForecastPoint } from './types';

/** Common payload for the weather graphics: live config + a sample fallback. */
export interface WeatherGraphicData {
  station?: string;
  lat?: number;
  lon?: number;
  locationLabel: string;
  units?: 'kt' | 'mph';
  /** Used until the live fetch returns (and in the offline dev gallery). */
  fallback: WeatherReading;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

/** Live reading if we have one, else the sample fallback. */
export function effectiveReading(data: WeatherGraphicData, snap: WeatherSnapshot | null): WeatherReading {
  return snap?.reading ?? data.fallback;
}

export function windDisplay(kt: number | undefined, units: 'kt' | 'mph' = 'mph'): string {
  if (kt == null) return '--';
  return units === 'mph' ? String(Math.round(kt * 1.15078)) : String(Math.round(kt));
}

export const windUnitLabel = (units: 'kt' | 'mph' = 'mph'): string => (units === 'mph' ? 'MPH' : 'KT');

export function skySummary(reading: WeatherReading): string {
  const c = reading.skyConditions;
  if (!c || c.length === 0) return reading.wxString || 'CLEAR';
  const top = c[c.length - 1];
  const names: Record<string, string> = {
    CLR: 'CLEAR',
    SKC: 'CLEAR',
    FEW: 'FEW CLOUDS',
    SCT: 'SCATTERED',
    BKN: 'BROKEN',
    OVC: 'OVERCAST',
  };
  return names[top.cover] ?? top.cover;
}

/** A realistic Saragosa-area sample so graphics look right offline. */
export const SAMPLE_READING: WeatherReading = {
  stationId: 'KPEQ',
  stationName: 'PECOS MUNICIPAL',
  observedAtMs: undefined,
  tempF: 94,
  dewpointF: 51,
  humidityPct: 24,
  windDirDeg: 200,
  windKt: 12,
  gustKt: 21,
  visibilityMi: 10,
  skyConditions: [{ cover: 'FEW', baseFt: 12000 }],
  wxString: undefined,
  rawMetar: 'KPEQ 151853Z 20012G21KT 10SM FEW120 34/11 A3002',
};

/** Offline sample wind forecast (next 10 hours) for the dev gallery. */
export const SAMPLE_FORECAST: WindForecastPoint[] = Array.from({ length: 10 }, (_, i) => {
  const hour = (14 + i) % 24;
  return {
    time: `2025-06-15T${String(hour).padStart(2, '0')}:00`,
    windKt: 8 + Math.round(6 * Math.sin(i / 2) + i / 2),
    gustKt: 16 + Math.round(8 * Math.sin(i / 2) + i / 2),
    dirDeg: 190 + i * 6,
    tempF: 94 - i,
  };
});
