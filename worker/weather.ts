/// <reference types="@cloudflare/workers-types" />

const CORS = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };

/** METAR (NOAA) + wind forecast (Open-Meteo) proxy, edge-cached 60s. */
export async function handleWeather(_req: Request, url: URL, ctx: ExecutionContext): Promise<Response> {
  let upstream: string | null = null;
  if (url.pathname === '/api/weather/metar') {
    const station = (url.searchParams.get('station') || 'KPEQ').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
    upstream = `https://aviationweather.gov/api/data/metar?ids=${station}&format=json&taf=false`;
  } else if (url.pathname === '/api/weather/forecast') {
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    if (!isFinite(lat) || !isFinite(lon)) return new Response('{"ok":false,"error":"lat/lon"}', { status: 400, headers: CORS });
    upstream =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&forecast_hours=12&wind_speed_unit=kn&temperature_unit=fahrenheit&timezone=auto`;
  }
  if (!upstream) return new Response('{"ok":false}', { status: 404, headers: CORS });

  const cache = caches.default;
  const cacheKey = new Request(upstream);
  const cached = await cache.match(cacheKey);
  if (cached) return new Response(cached.body, { status: cached.status, headers: CORS });

  const up = await fetch(upstream, { headers: { 'User-Agent': 'rocket-broadcast-graphics/1.0', Accept: 'application/json' } });
  const body = await up.text();
  const toCache = new Response(body, { status: 200, headers: { 'Cache-Control': 'max-age=60' } });
  ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
  return new Response(body, { status: up.status, headers: CORS });
}
