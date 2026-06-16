/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { handleDbHttp, loadState } from './db';
import { handleWeather } from './weather';
import { handleFiles } from './files';
import { handleEmail } from './email';
import { handleVoice } from './voice';

export { CueRelay } from './CueRelay';

type Json = Record<string, unknown>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}

/** Build a cue envelope from an /api/cue request (?cue=JSON, POST body, or params). */
async function buildEnvelope(req: Request, url: URL): Promise<{ id: string; msg: Json } | null> {
  let msg: Json | null = null;
  const cueParam = url.searchParams.get('cue');
  if (cueParam) {
    try {
      msg = JSON.parse(cueParam);
    } catch {
      msg = null;
    }
  } else if (req.method === 'POST') {
    try {
      const b = (await req.json()) as Json;
      msg = (b.msg as Json) ?? b;
    } catch {
      msg = null;
    }
  } else {
    const type = url.searchParams.get('type');
    if (type) {
      const p = url.searchParams;
      if (type === 'SET_BACKGROUND_MODE') msg = { type, payload: { mode: p.get('mode') || 'transparent' } };
      else if (type === 'TOGGLE_SAFE_GUIDES') msg = { type, payload: { visible: p.get('visible') === 'true' } };
      else if (type === 'RESOLVE_GRAPHIC') {
        const binding: Json = {};
        for (const k of ['teamId', 'rocketId', 'padId', 'flightId', 'division', 'metric']) {
          const v = p.get(k);
          if (v) binding[k] = v;
        }
        msg = { type, payload: { mode: p.get('mode') === 'preview' ? 'preview' : 'take', templateId: p.get('templateId'), variant: p.get('variant') || undefined, binding } };
      } else if (['TAKE_GRAPHIC', 'PREVIEW_GRAPHIC'].includes(type)) {
        msg = { type, payload: { templateId: p.get('templateId'), variant: p.get('variant') || undefined } };
      } else {
        msg = { type };
      }
    }
  }
  if (!msg || !msg.type) return null;
  return { id: `http-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, msg };
}

/** Trim the durable EventState into the entity shape /api/state serves. */
function deriveEntities(s: Json): Json {
  const teams = (s.teams as Json[]) ?? [];
  const pads = (s.pads as Json[]) ?? [];
  const flights = (s.flights as Json[]) ?? [];
  return {
    ok: true,
    teams: teams.map((t) => ({ id: t.id, teamNumber: t.teamNumber, teamName: t.teamName, division: t.division })),
    pads: pads.map((p) => ({ id: p.id, label: p.label, displayName: p.displayName, status: p.status })),
    flights: flights.map((f) => ({ id: f.id, teamId: f.teamId, status: f.status })),
    divisions: Array.from(new Set(teams.map((t) => t.division).filter(Boolean))).sort(),
  };
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const relay = () => env.RELAY.get(env.RELAY.idFromName('global'));

    // CORS preflight for the API
    if (req.method === 'OPTIONS' && path.startsWith('/api/')) {
      return new Response(null, {
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' },
      });
    }

    // WebSocket cue bus → Durable Object
    if (path === '/cues') return relay().fetch(req);

    // HTTP cue injection → DO broadcast
    if (path === '/api/cue') {
      const env_ = await buildEnvelope(req, url);
      if (!env_) return json({ ok: false, error: 'no valid cue' }, 400);
      const r = await relay().fetch(new Request('https://relay/inject', { method: 'POST', body: JSON.stringify(env_) }));
      const data = (await r.json()) as Json;
      return json({ ok: true, delivered: data.delivered, cue: env_.msg.type });
    }

    if (path === '/api/catalog' || path === '/api/status') {
      return relay().fetch(new Request(`https://relay${path === '/api/catalog' ? '/catalog' : '/status'}`));
    }

    // /api/state from the durable DB (survives cold starts)
    if (path === '/api/state') {
      const s = await loadState(env);
      return json(s ? deriveEntities(s) : { ok: true, teams: [], pads: [], flights: [], divisions: [] });
    }

    if (path.startsWith('/api/db/')) return handleDbHttp(req, env, url);
    if (path.startsWith('/api/weather/')) return handleWeather(req, url, ctx);
    if (path === '/api/files' || path.startsWith('/api/files/')) return handleFiles(req, env, url);
    if (path === '/api/email' || path.startsWith('/api/email/')) return handleEmail(req, env, url);
    if (path === '/api/voice-commands' || path.startsWith('/api/voice-commands/')) return handleVoice(req, env, url);

    // everything else → the built SPA (static assets)
    return env.ASSETS.fetch(req);
  },
};
