import { useEffect, useState } from 'react';
import type { WeatherConfig, WeatherSnapshot } from './types';
import { fetchWeather } from './weatherService';

/**
 * Polls live weather for a station/coords. Returns the latest snapshot (or null
 * before the first successful fetch / on error). Weather graphics fall back to
 * their sample readings when this is null, so they always render something —
 * even offline or in the dev gallery.
 */
export function useWeather(
  config: WeatherConfig,
  pollMs = 120_000,
): { snapshot: WeatherSnapshot | null; error: string | null; loading: boolean } {
  const [snapshot, setSnapshot] = useState<WeatherSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const station = config.station;
  const lat = config.lat;
  const lon = config.lon;

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const snap = await fetchWeather({ station, lat, lon });
        if (!cancelled) {
          setSnapshot(snap);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    const t = setInterval(run, pollMs);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [station, lat, lon, pollMs]);

  return { snapshot, error, loading };
}

/** Compass label from degrees (16-point). */
export function compass(deg?: number): string {
  if (deg == null) return 'VAR';
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return pts[Math.round(deg / 22.5) % 16];
}
