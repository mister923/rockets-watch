/**
 * Standalone cue relay for production use (when not running Vite).
 *
 *   node server/cue-server.mjs [port]   (default 7777)
 *
 * Serves both:
 *   - WebSocket at ws://host:port/cues  — rebroadcasts every message to all
 *     other connected clients (overlay, controller, OBS Browser Source).
 *   - HTTP at http://host:port/api/cue  — injects a cue from Bitfocus Companion
 *     / a hardware Stream Deck / curl; rebroadcast over the same WebSocket.
 *
 * Point pages at it with ?ws=ws://<host>:<port> and aim Companion's HTTP module
 * at http://<host>:<port>/api/cue.
 */
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { handleCueHttp } from './cueHttp.mjs';
import { handleWeatherHttp } from './weatherHttp.mjs';
import { observe as observeState, handleInfoHttp } from './stateCache.mjs';
import { handleDbHttp, loadState } from './db.mjs';
import { handleAuthHttp } from './auth.mjs';
import { handlePaymentsHttp } from './payments.mjs';
import { handleFilesHttp } from './filesHttp.mjs';
import { handleEmailHttp } from './emailHttp.mjs';
import { handleVoiceHttp } from './voiceHttp.mjs';

const port = Number(process.argv[2] ?? 7777);

const httpServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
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
  if (url.pathname === '/api/voice-commands' || url.pathname.startsWith('/api/voice-commands/')) {
    void handleVoiceHttp(req, res, url, broadcast);
    return;
  }
  if (handleInfoHttp(req, res, url)) return;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/plain');
  res.end('rocket-broadcast cue relay — WS /cues · HTTP /api/cue · /api/weather · /api/catalog · /api/state · /api/status');
});

const wss = new WebSocketServer({ noServer: true });

httpServer.on('upgrade', (req, socket, head) => {
  if ((req.url ?? '').split('?')[0] === '/cues') {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  } else {
    socket.destroy();
  }
});

function broadcast(envelopeStr) {
  let n = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(envelopeStr);
      n++;
    }
  }
  return n;
}

wss.on('connection', (ws, req) => {
  console.log(`[cue-server] WS client connected (${req.socket.remoteAddress}) — ${wss.clients.size} total`);
  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      try {
        observeState(JSON.parse(String(data)));
      } catch {
        /* ignore */
      }
    }
    for (const client of wss.clients) {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(data, { binary: isBinary });
      }
    }
  });
  ws.on('close', () => console.log(`[cue-server] WS client disconnected — ${wss.clients.size} total`));
});

// prime the in-memory /api/state cache from SQLite so it survives restarts
try {
  const seeded = loadState();
  if (seeded) observeState({ msg: { type: 'EVENT_STATE_SYNC', payload: { state: seeded, origin: 'db' } } });
} catch {
  /* db unavailable */
}

httpServer.listen(port, () => {
  console.log(`[cue-server] WS   ws://localhost:${port}/cues`);
  console.log(`[cue-server] HTTP http://localhost:${port}/api/cue  (Companion / Stream Deck)`);
  console.log(`[cue-server] DB   http://localhost:${port}/api/db/state  (SQLite event database)`);
});
