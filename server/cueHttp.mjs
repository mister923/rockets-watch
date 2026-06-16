/**
 * Shared HTTP→cue helpers for the relay (Vite plugin + standalone server).
 *
 * Bitfocus Companion (or curl, or any HTTP client) hits  GET|POST /api/cue  to
 * inject a cue into the broadcast. The relay rebroadcasts it over WebSocket to
 * every connected overlay/controller — exactly like a browser-sent cue.
 *
 * Trigger formats (any one):
 *   GET  /api/cue?cue=<url-encoded CueMessage JSON>          ← what the app exports
 *   POST /api/cue   body = CueMessage JSON (or {id,msg})
 *   GET  /api/cue?type=ANIMATE_OUT
 *   GET  /api/cue?type=TAKE_GRAPHIC&templateId=lower-third-team&variant=full
 *   GET  /api/cue?type=RESOLVE_GRAPHIC&templateId=lower-third-team&teamId=team-astra
 */

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(''));
  });
}

function buildFromParams(p) {
  const type = p.get('type');
  if (!type) return null;
  switch (type) {
    case 'ANIMATE_OUT':
    case 'CLEAR_OVERLAY':
    case 'RESET_OVERLAY':
    case 'PLAY_INTRO':
    case 'HOLD':
    case 'PLAY_LAUNCH_OUT':
    case 'RESET':
    case 'PING':
      return { type };
    case 'SET_BACKGROUND_MODE':
      return { type, payload: { mode: p.get('mode') || 'transparent' } };
    case 'TOGGLE_SAFE_GUIDES':
      return { type, payload: { visible: p.get('visible') === 'true' } };
    case 'TAKE_GRAPHIC':
    case 'PREVIEW_GRAPHIC':
      return { type, payload: { templateId: p.get('templateId'), variant: p.get('variant') || undefined } };
    case 'RESOLVE_GRAPHIC': {
      const binding = {};
      for (const k of ['teamId', 'rocketId', 'padId', 'flightId', 'assignmentId', 'division', 'metric']) {
        const v = p.get(k);
        if (v) binding[k] = v;
      }
      return {
        type,
        payload: {
          mode: p.get('mode') === 'preview' ? 'preview' : 'take',
          templateId: p.get('templateId'),
          variant: p.get('variant') || undefined,
          binding,
        },
      };
    }
    default:
      return null;
  }
}

/** Parse a request into a CueMessage, or null. */
export async function parseCueRequest(req, url) {
  const cueParam = url.searchParams.get('cue');
  if (cueParam) {
    try {
      return JSON.parse(cueParam);
    } catch {
      return null;
    }
  }
  if (req.method === 'POST') {
    const body = await readBody(req);
    if (body) {
      try {
        const parsed = JSON.parse(body);
        return parsed && parsed.msg ? parsed.msg : parsed;
      } catch {
        return null;
      }
    }
  }
  return buildFromParams(url.searchParams);
}

export function makeEnvelope(msg) {
  const id = `http-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, msg };
}

/** Apply permissive CORS so Companion / browser fetches never get blocked. */
export function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

/**
 * Handle an /api/cue request: parse, broadcast via `send(envelopeString)`,
 * reply. Returns true if it handled the request.
 */
export async function handleCueHttp(req, res, url, broadcast) {
  applyCors(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  const msg = await parseCueRequest(req, url);
  if (!msg || !msg.type) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'no valid cue' }));
    return true;
  }
  const envelope = makeEnvelope(msg);
  const n = broadcast(JSON.stringify(envelope));
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: true, delivered: n, cue: msg.type }));
  return true;
}
