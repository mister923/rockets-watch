/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { handleDbHttp, loadState, getUserByEmail, listMembershipsForUser, DEFAULT_EVENT_ID, getEntity, upsertMembership } from './db';
import { handleAuth, authenticate } from './auth';
import { handleAccounts } from './accountAccess';
import { authorizeDbWrite, can } from '../src/eventData/roles';
import type { Membership } from '../src/eventData/types';
import { handlePayments } from './payments';
import { handleWeather } from './weather';
import { handleFiles } from './files';
import { handleEmail } from './email';
import { handleCertificates } from './certificates';
import { handleVoice } from './voice';

export { CueRelay } from './CueRelay';

type Json = Record<string, unknown>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}

/** RBAC decision for a /api/db write: authenticate → load memberships → check
 *  the entity's required permission for the target event. */
async function authorizeDbWriteRequest(
  env: Env,
  principal: { email: string } | null,
  url: URL,
  req: Request,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!principal) return { ok: false, status: 401, error: 'authentication required' };
  const user = await getUserByEmail(env, principal.email);
  if (!user) return { ok: false, status: 401, error: 'unknown user' };
  const memberships = (await listMembershipsForUser(env, user.id as string)) as unknown as Membership[];
  const entity = url.pathname.slice('/api/db/'.length).split('/')[0];
  const id = url.pathname.slice('/api/db/'.length).split('/')[1];
  const eventId = entity === 'events' && id ? id : url.searchParams.get('event') ?? DEFAULT_EVENT_ID;
  if (!authorizeDbWrite(memberships, eventId, entity)) {
    return { ok: false, status: 403, error: `insufficient role to write ${entity}` };
  }
  if (entity === 'state' && req.method === 'PUT' && !can(memberships, eventId, 'event.manage')) {
    const incoming = await req.clone().json<Json>();
    const current = await loadState(env, eventId) ?? {};
    if (req.headers.get('If-Match') !== String(current.version ?? 1)) return { ok: false, status: 409, error: 'Event changed; refresh and reapply your action' };
    for (const key of new Set([...Object.keys(incoming), ...Object.keys(current)])) {
      if (['eventId', 'version', 'audit'].includes(key)) continue;
      if (JSON.stringify(incoming[key] ?? null) === JSON.stringify(current[key] ?? null)) continue;
      if (key === 'assignments' && can(memberships, eventId, 'graphics.control')) {
        const stripMedia = (rows: unknown) => Array.isArray(rows) ? rows.map(({ liveVideoStatus: _video, updatedAt: _at, ...rest }) => rest) : rows;
        if (JSON.stringify(stripMedia(incoming[key])) === JSON.stringify(stripMedia(current[key]))) continue;
      }
      const allowed = key === 'salvoPlan' ? can(memberships, eventId, 'queue.write') || can(memberships, eventId, 'pad.write')
        : key === 'range' ? can(memberships, eventId, 'flight.write')
        : key === 'lowerThirds' ? can(memberships, eventId, 'lowerThirds.write')
        : authorizeDbWrite(memberships, eventId, key);
      if (!allowed) return { ok: false, status: 403, error: `insufficient role to change ${key}` };
    }
  }
  return { ok: true };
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

    // /api/state from the durable DB (survives cold starts). Event-scoped: ?event
    // selects an event; otherwise the active event (the on-air default).
    if (path === '/api/state') {
      const s = await loadState(env, url.searchParams.get('event') ?? undefined);
      return json(s ? deriveEntities(s) : { ok: true, teams: [], pads: [], flights: [], divisions: [] });
    }

    if (path.startsWith('/api/auth/')) return handleAuth(req, env, url);
    if (path.startsWith('/api/payments/')) return handlePayments(req, env, url);
    if (path.startsWith('/api/db/')) {
      const accountResponse = await handleAccounts(req, env, url);
      if (accountResponse) return accountResponse;
      // Per-permission RBAC on writes via the shared roles.authorizeDbWrite.
      // Enforced when AUTHZ_ENFORCE is set; otherwise log-only. Seed a
      // superAdmin (scripts/seed-staff.mjs) BEFORE enabling, or nobody can write.
      if (req.method !== 'GET' && req.method !== 'OPTIONS') {
        const principal = await authenticate(env, req);
        if (env.AUTHZ_ENFORCE) {
          const decision = await authorizeDbWriteRequest(env, principal, url, req);
          if (!decision.ok) return json({ ok: false, error: decision.error }, decision.status);
        } else {
          console.log(`[authz:log-only] ${req.method} ${path} — ${principal ? principal.email : 'ANONYMOUS'}`);
        }
      }
      if (path === '/api/db/events' && req.method === 'POST') {
        const input = await req.clone().json<Json>();
        if (typeof input.id !== 'string' || !input.id) return json({ error: 'Event id required' }, 400);
        if (await getEntity(env, 'events', input.id)) return json({ error: 'Event already exists; choose a different slug' }, 409);
        const principal = await authenticate(env, req);
        const result = await handleDbHttp(req, env, url);
        if (result.ok && principal) await upsertMembership(env, { id: `event-admin-${crypto.randomUUID()}`, userId: principal.userId, role: 'eventAdmin', eventId: input.id, status: 'active', createdAt: new Date().toISOString() });
        return result;
      }
      return handleDbHttp(req, env, url);
    }
    if (path.startsWith('/api/weather/')) return handleWeather(req, url, ctx);
    if (path === '/api/files' || path.startsWith('/api/files/')) return handleFiles(req, env, url);
    if (path === '/api/email' || path.startsWith('/api/email/')) return handleEmail(req, env, url);
    if (path === '/api/certificates' || path.startsWith('/api/certificates/')) return handleCertificates(req, env, url);
    if (path === '/api/voice-commands' || path.startsWith('/api/voice-commands/')) return handleVoice(req, env, url);

    // everything else → the built SPA (static assets)
    return env.ASSETS.fetch(req);
  },
};
