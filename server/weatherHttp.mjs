/**
 * Weather proxy for the broadcast overlay. Browsers can't always hit the
 * upstream APIs directly (CORS / rate limits), so the cue relay proxies them
 * with a short server-side cache. Shared by the Vite plugin and cue-server.
 *
 *   GET /api/weather/metar?station=KPEQ
 *     → NOAA Aviation Weather METAR JSON for the station (default near Saragosa TX)
 *   GET /api/weather/forecast?lat=31.05&lon=-103.65
 *     → Open-Meteo current + hourly wind/temp forecast (knots / °F)
 *
 * Both are free, key-less public APIs. Responses are cached 60s per URL.
 */

const cache = new Map();
const TTL_MS = 60_000;

async function proxyJson(upstreamUrl) {
  const now = Date.now();
  const hit = cache.get(upstreamUrl);
  if (hit && now - hit.at < TTL_MS) return hit;
  const res = await fetch(upstreamUrl, {
    headers: { 'User-Agent': 'rocket-broadcast-graphics/1.0 (broadcast overlay)', Accept: 'application/json' },
  });
  const body = await res.text();
  const entry = { at: now, status: res.status, body };
  cache.set(upstreamUrl, entry);
  return entry;
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
}

/** Returns true if it handled the request (path under /api/weather/...). */
export async function handleWeatherHttp(req, res, url) {
  if (!url.pathname.startsWith('/api/weather/')) return false;
  cors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }

  try {
    if (url.pathname === '/api/weather/metar') {
      const station = (url.searchParams.get('station') || 'KPEQ').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
      const upstream = `https://aviationweather.gov/api/data/metar?ids=${station}&format=json&taf=false`;
      const r = await proxyJson(upstream);
      send(res, r.status === 200 ? 200 : 502, r.body || '[]');
      return true;
    }
    if (url.pathname === '/api/weather/forecast') {
      const lat = Number(url.searchParams.get('lat'));
      const lon = Number(url.searchParams.get('lon'));
      if (!isFinite(lat) || !isFinite(lon)) {
        send(res, 400, { ok: false, error: 'lat/lon required' });
        return true;
      }
      const upstream =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
        `&forecast_hours=12&wind_speed_unit=kn&temperature_unit=fahrenheit&timezone=auto`;
      const r = await proxyJson(upstream);
      send(res, r.status === 200 ? 200 : 502, r.body || '{}');
      return true;
    }
  } catch (err) {
    send(res, 502, { ok: false, error: String(err && err.message ? err.message : err) });
    return true;
  }

  send(res, 404, { ok: false, error: 'unknown weather endpoint' });
  return true;
}
