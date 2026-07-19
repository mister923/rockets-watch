import { defineConfig, type Plugin, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'node:http';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleCueHttp } from './server/cueHttp.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleWeatherHttp } from './server/weatherHttp.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { observe as observeState, handleInfoHttp } from './server/stateCache.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleDbHttp, loadState, getUserByEmail, listMembershipsForUser, DEFAULT_EVENT_ID } from './server/db.mjs';
import { handleAuthHttp, authenticate } from './server/auth.mjs';
import { authorizeDbWrite } from './src/eventData/roles';
import type { Membership } from './src/eventData/types';
import { handlePaymentsHttp } from './server/payments.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleFilesHttp } from './server/filesHttp.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleEmailHttp } from './server/emailHttp.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleCertificatesHttp } from './server/certificatesHttp.mjs';
// @ts-expect-error — plain .mjs helper, shared with the standalone server
import { handleVoiceHttp } from './server/voiceHttp.mjs';

/**
 * Attaches a cue relay to the Vite dev + preview servers:
 *  - WebSocket at /cues — rebroadcasts every message to all other clients, so
 *    an OBS Browser Source (a separate process BroadcastChannel can't reach)
 *    receives cues from the controller.
 *  - HTTP at /api/cue — lets Bitfocus Companion / a hardware Stream Deck inject
 *    cues over plain HTTP; they're rebroadcast over the same WebSocket.
 *
 * For production deployments without Vite, run `npm run cue-server`
 * (server/cue-server.mjs) — it serves both endpoints on port 7777.
 */
function cueRelay(): Plugin {
  let wss: WebSocketServer | null = null;

  const ensureWs = (httpServer: HttpServer | null) => {
    if (!httpServer || wss) return;
    wss = new WebSocketServer({ noServer: true });
    httpServer.on('upgrade', (req, socket, head) => {
      if (req.url?.split('?')[0] === '/cues') {
        wss!.handleUpgrade(req, socket, head, (ws) => wss!.emit('connection', ws, req));
      }
    });
    wss.on('connection', (ws) => {
      ws.on('message', (data, isBinary) => {
        if (!isBinary) {
          try {
            observeState(JSON.parse(String(data)));
          } catch {
            /* ignore */
          }
        }
        for (const client of wss!.clients) {
          if (client !== ws && client.readyState === WebSocket.OPEN) {
            client.send(data, { binary: isBinary });
          }
        }
      });
    });
  };

  const broadcast = (envelopeStr: string): number => {
    let n = 0;
    if (!wss) return n;
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(envelopeStr);
        n++;
      }
    }
    return n;
  };

  const httpMiddleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/cue') {
      void handleCueHttp(req, res, url, broadcast);
      return;
    }
    if (url.pathname.startsWith('/api/weather/')) {
      void handleWeatherHttp(req, res, url);
      return;
    }
    if (url.pathname.startsWith('/api/auth/')) {
      void handleAuthHttp(req, res, url);
      return;
    }
    if (url.pathname.startsWith('/api/payments/')) {
      void handlePaymentsHttp(req, res, url);
      return;
    }
    if (url.pathname.startsWith('/api/db/')) {
      const method = (req.method ?? 'GET').toUpperCase();
      // Dev-side mirror of the Worker RBAC. Enabled with AUTHZ_ENFORCE=1; seed a
      // superAdmin (scripts/seed-staff.mjs) BEFORE enabling or writes 403.
      if (method !== 'GET' && method !== 'OPTIONS' && process.env.AUTHZ_ENFORCE) {
        const principal = authenticate(req);
        const entity = url.pathname.slice('/api/db/'.length).split('/')[0];
        const eventId = url.searchParams.get('event') ?? DEFAULT_EVENT_ID;
        let allowed = false;
        let status = 401;
        let error = 'authentication required';
        if (principal) {
          const dbUser = getUserByEmail(principal.email);
          if (dbUser) {
            const mems = listMembershipsForUser(dbUser.id) as Membership[];
            allowed = authorizeDbWrite(mems, eventId, entity);
            if (!allowed) { status = 403; error = `insufficient role to write ${entity}`; }
          } else {
            error = 'unknown user';
          }
        }
        if (!allowed) {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error }));
          return;
        }
      }
      void handleDbHttp(req, res, url);
      return;
    }
    if (url.pathname === '/api/files' || url.pathname.startsWith('/api/files/')) {
      void handleFilesHttp(req, res, url);
      return;
    }
    if (url.pathname === '/api/email') {
      void handleEmailHttp(req, res, url);
      return;
    }
    if (url.pathname === '/api/certificates' || url.pathname.startsWith('/api/certificates/')) {
      void handleCertificatesHttp(req, res, url);
      return;
    }
    if (url.pathname === '/api/voice-commands' || url.pathname.startsWith('/api/voice-commands/')) {
      void handleVoiceHttp(req, res, url, broadcast);
      return;
    }
    if (handleInfoHttp(req, res, url)) return;
    next();
  };

  // prime the in-memory /api/state cache from SQLite so it survives restarts
  const primeFromDb = () => {
    try {
      const s = loadState();
      if (s) observeState({ msg: { type: 'EVENT_STATE_SYNC', payload: { state: s, origin: 'db' } } });
    } catch {
      /* db unavailable */
    }
  };

  return {
    name: 'cue-relay',
    configureServer(server) {
      ensureWs(server.httpServer as HttpServer | null);
      server.middlewares.use(httpMiddleware);
      primeFromDb();
    },
    configurePreviewServer(server) {
      ensureWs(server.httpServer as HttpServer | null);
      server.middlewares.use(httpMiddleware);
      primeFromDb();
    },
  };
}

export default defineConfig({
  plugins: [react(), cueRelay()],
  server: { port: 5173 },
  preview: { port: 5173 },
});
