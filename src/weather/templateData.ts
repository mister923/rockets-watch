import type { WeatherReading, WeatherSnapshot } from './types';

/** Common payload for the weather graphics. */
export interface WeatherGraphicData {
  station?: string;
  lat?: number;
  lon?: number;
  locationLabel: string;
  units?: 'kt' | 'mph';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

/** The live reading, or an empty one (shown as dashes) until the station answers. Never invented numbers: these go on air. */
export function effectiveReading(data: WeatherGraphicData, snap: WeatherSnapshot | null): WeatherReading {
  return snap?.reading ?? { stationId: data.station ?? '' };
}

export function windDisplay(kt: number | undefined, units: 'kt' | 'mph' = 'mph'): string {
  if (kt == null) return '--';
  return units === 'mph' ? String(Math.round(kt * 1.15078)) : String(Math.round(kt));
}

export const windUnitLabel = (units: 'kt' | 'mph' = 'mph'): string => (units === 'mph' ? 'MPH' : 'KT');

export function skySummary(reading: WeatherReading): string {
  if (reading.observedAtMs == null && reading.tempF == null) return '—';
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
