/**
 * Lightweight read-model the relay maintains by sniffing the cue/state messages
 * it already passes through. Lets the Bitfocus Companion module populate its
 * dropdowns (templates + teams/pads/flights/divisions) and feedbacks (live
 * layers) over plain HTTP without holding any event state itself.
 *
 *   GET /api/catalog  → registered graphics templates (from CATALOG_ANNOUNCE)
 *   GET /api/state    → teams / pads / flights / divisions (from EVENT_STATE_SYNC)
 *   GET /api/status   → live overlay layers (from GRAPHIC_REPORT)
 */

let catalog = [];
let catalogAt = 0;
let entities = { teams: [], pads: [], flights: [], divisions: [] };
let entitiesAt = 0;
let layers = [];
let layersAt = 0;

/** Inspect a relayed envelope ({ id, msg }) and update the cache. */
export function observe(envelope) {
  try {
    const msg = envelope && envelope.msg;
    if (!msg || !msg.type) return;
    if (msg.type === 'CATALOG_ANNOUNCE' && Array.isArray(msg.payload?.catalog)) {
      catalog = msg.payload.catalog;
      catalogAt = Date.now();
    } else if (msg.type === 'EVENT_STATE_SYNC' && msg.payload?.state) {
      const s = msg.payload.state;
      entities = {
        teams: (s.teams || []).map((t) => ({ id: t.id, teamNumber: t.teamNumber, teamName: t.teamName, division: t.division })),
        pads: (s.pads || []).map((p) => ({ id: p.id, label: p.label, displayName: p.displayName, status: p.status })),
        flights: (s.flights || []).map((f) => ({ id: f.id, teamId: f.teamId, status: f.status })),
        divisions: Array.from(new Set((s.teams || []).map((t) => t.division).filter(Boolean))).sort(),
      };
      entitiesAt = Date.now();
    } else if (msg.type === 'GRAPHIC_REPORT' && Array.isArray(msg.payload?.layers)) {
      layers = msg.payload.layers;
      layersAt = Date.now();
    }
  } catch {
    /* ignore malformed envelopes */
  }
}

export const getCatalog = () => ({ ok: true, updatedAt: catalogAt, catalog });
export const getState = () => ({ ok: true, updatedAt: entitiesAt, ...entities });
export const getStatus = () => ({ ok: true, updatedAt: layersAt, layers });

/** Returns true if it handled an /api/catalog|state|status request. */
export function handleInfoHttp(req, res, url) {
  if (!['/api/catalog', '/api/state', '/api/status'].includes(url.pathname)) return false;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  const body = url.pathname === '/api/catalog' ? getCatalog() : url.pathname === '/api/state' ? getState() : getStatus();
  res.statusCode = 200;
  res.end(JSON.stringify(body));
  return true;
}
