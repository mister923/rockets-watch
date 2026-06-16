import type { WeatherConfig, WeatherReading, WeatherSnapshot, WindForecastPoint } from './types';
import { DEFAULT_WEATHER } from './types';

/**
 * Fetches live weather through the relay proxy (/api/weather/*). METAR from NOAA
 * Aviation Weather is the preferred current reading; Open-Meteo provides the
 * wind forecast (and a fallback current reading if METAR is unavailable).
 */

const round = (v: unknown): number | undefined =>
  typeof v === 'number' && isFinite(v) ? Math.round(v) : undefined;

const cToF = (c: number): number => Math.round((c * 9) / 5 + 32);

function parseVisibility(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const n = parseFloat(v.replace('+', ''));
    return isFinite(n) ? n : undefined;
  }
  return undefined;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  return res.json();
}

interface MetarRaw {
  icaoId?: string;
  name?: string;
  obsTime?: number;
  temp?: number;
  dewp?: number;
  wdir?: number | string;
  wspd?: number;
  wgst?: number;
  visib?: number | string;
  clouds?: Array<{ cover?: string; base?: number }>;
  wxString?: string;
  rawOb?: string;
}

export async function fetchMetar(station: string): Promise<WeatherReading | undefined> {
  const data = (await getJson(`/api/weather/metar?station=${encodeURIComponent(station)}`)) as MetarRaw[];
  if (!Array.isArray(data) || data.length === 0) return undefined;
  const m = data[0];
  return {
    stationId: m.icaoId ?? station,
    stationName: m.name,
    observedAtMs: typeof m.obsTime === 'number' ? m.obsTime * 1000 : undefined,
    tempF: typeof m.temp === 'number' ? cToF(m.temp) : undefined,
    dewpointF: typeof m.dewp === 'number' ? cToF(m.dewp) : undefined,
    windDirDeg: typeof m.wdir === 'number' ? m.wdir : undefined,
    windKt: round(m.wspd),
    gustKt: round(m.wgst),
    visibilityMi: parseVisibility(m.visib),
    skyConditions: Array.isArray(m.clouds)
      ? m.clouds.filter((c) => c.cover).map((c) => ({ cover: c.cover as string, baseFt: c.base }))
      : undefined,
    wxString: m.wxString,
    rawMetar: m.rawOb,
  };
}

interface ForecastRaw {
  current?: {
    temperature_2m?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    wind_gusts_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    wind_speed_10m?: number[];
    wind_direction_10m?: number[];
    wind_gusts_10m?: number[];
  };
}

export async function fetchForecast(
  lat: number,
  lon: number,
): Promise<{ current?: WeatherReading; points: WindForecastPoint[] }> {
  const j = (await getJson(`/api/weather/forecast?lat=${lat}&lon=${lon}`)) as ForecastRaw;
  const c = j.current;
  const current: WeatherReading | undefined = c
    ? {
        stationId: 'forecast',
        tempF: round(c.temperature_2m),
        humidityPct: round(c.relative_humidity_2m),
        windKt: round(c.wind_speed_10m),
        windDirDeg: round(c.wind_direction_10m),
        gustKt: round(c.wind_gusts_10m),
      }
    : undefined;
  const h = j.hourly;
  const points: WindForecastPoint[] = (h?.time ?? []).map((t, i) => ({
    time: t,
    windKt: round(h?.wind_speed_10m?.[i]),
    gustKt: round(h?.wind_gusts_10m?.[i]),
    dirDeg: round(h?.wind_direction_10m?.[i]),
    tempF: round(h?.temperature_2m?.[i]),
  }));
  return { current, points };
}

/** Combined snapshot: METAR reading (preferred) + wind forecast. */
export async function fetchWeather(config: WeatherConfig = {}): Promise<WeatherSnapshot> {
  const station = config.station ?? DEFAULT_WEATHER.station;
  const lat = config.lat ?? DEFAULT_WEATHER.lat;
  const lon = config.lon ?? DEFAULT_WEATHER.lon;

  const [metar, forecast] = await Promise.allSettled([fetchMetar(station), fetchForecast(lat, lon)]);

  const metarReading = metar.status === 'fulfilled' ? metar.value : undefined;
  const fc = forecast.status === 'fulfilled' ? forecast.value : { current: undefined, points: [] };

  // prefer METAR; backfill missing fields from forecast current
  const reading: WeatherReading = {
    ...(fc.current ?? { stationId: station }),
    ...(metarReading ?? {}),
  };
  // fill individual gaps from forecast current where METAR was missing them
  if (fc.current) {
    reading.tempF ??= fc.current.tempF;
    reading.windKt ??= fc.current.windKt;
    reading.gustKt ??= fc.current.gustKt;
    reading.windDirDeg ??= fc.current.windDirDeg;
    reading.humidityPct ??= fc.current.humidityPct;
  }

  const source: WeatherSnapshot['source'] = metarReading
    ? fc.current
      ? 'mixed'
      : 'metar'
    : 'forecast';

  return { reading, forecast: fc.points, fetchedAtMs: Date.now(), source };
}
