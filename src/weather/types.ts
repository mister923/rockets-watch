/** Normalised weather shapes the weather graphics consume. */

export interface SkyLayer {
  cover: string; // FEW / SCT / BKN / OVC / CLR ...
  baseFt?: number;
}

export interface WeatherReading {
  stationId: string;
  stationName?: string;
  observedAtMs?: number;
  tempF?: number;
  dewpointF?: number;
  humidityPct?: number;
  windDirDeg?: number; // undefined for variable/calm
  windKt?: number;
  gustKt?: number;
  visibilityMi?: number;
  skyConditions?: SkyLayer[];
  wxString?: string;
  rawMetar?: string;
}

export interface WindForecastPoint {
  time: string; // ISO-ish local time string from the forecast API
  windKt?: number;
  gustKt?: number;
  dirDeg?: number;
  tempF?: number;
}

export interface WeatherSnapshot {
  reading: WeatherReading; // best available current reading (METAR preferred)
  forecast: WindForecastPoint[];
  fetchedAtMs: number;
  source: 'metar' | 'forecast' | 'mixed';
}

export interface WeatherConfig {
  station?: string;
  lat?: number;
  lon?: number;
  locationLabel?: string;
}

/** Closest reporting station + coordinates for the Saragosa, TX launch area. */
export const DEFAULT_WEATHER: Required<WeatherConfig> = {
  station: 'KPEQ', // Pecos Municipal — closest METAR to Saragosa, TX
  lat: 31.0357,
  lon: -103.6516,
  locationLabel: 'SARAGOSA · TX',
};
