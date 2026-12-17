/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { cueAccess, cueCredential } from './cueAccess';

/** What an OBS overlay says about itself. It needs no account; everything else does. */
const REPORTS = new Set(['STATE_REPORT', 'GRAPHIC_REPORT', 'PING']);
/** An open connection is checked again this often, so removing a role takes effect mid-show. */
const RECHECK_MS = 60_000;

interface Peer {
  credential: string | null;
  allowed: boolean;
  checkedAt: number;
}

/**
 * Cue-relay WebSocket fan-out as a Durable Object (one global instance). The
 * Cloudflare equivalent of the dev server's WS relay: a cue from one client is
 * rebroadcast to all the others. Anyone may listen, which is how OBS works, but
 * only an account or button key with graphics.control may send a cue. Uses the hibernatable WebSocket API
 * so idle connections cost nothing. Also sniffs CATALOG_ANNOUNCE / GRAPHIC_REPORT
 * to answer /catalog and /status without a database round-trip.
 *
 * Internal HTTP routes (called by the Worker, never by clients directly):
 *   GET  (Upgrade: websocket)  → accept a /cues client
 *   POST /inject   body=envelope JSON → broadcast a cue (from HTTP /api/cue)
 *   GET  /catalog  → cached template catalog
 *   GET  /status   → cached live overlay layers
 */
export class CueRelay {
  private state: DurableObjectState;
  private catalog: unknown[] = [];
  private layers: unknown[] = [];
  private env: Env;
  private checking = new WeakMap<WebSocket, Promise<boolean>>();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (req.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      const peer: Peer = { credential: cueCredential(req, url), allowed: false, checkedAt: 0 };
      server.serializeAttachment(peer);
      const named = req.headers.get('sec-websocket-protocol')?.split(',')[0].trim() === 'rw-cues';
      return new Response(null, { status: 101, webSocket: client, headers: named ? { 'Sec-WebSocket-Protocol': 'rw-cues' } : {} });
    }

    if (url.pathname === '/inject' && req.method === 'POST') {
      const envelope = await req.text();
      this.observe(envelope);
      const delivered = this.broadcast(envelope);
      return Response.json({ ok: true, delivered });
    }
    if (url.pathname === '/catalog') return Response.json({ ok: true, catalog: this.catalog });
    if (url.pathname === '/status') return Response.json({ ok: true, layers: this.layers });
    return new Response('rocket-broadcast cue relay (DO)');
  }

  /** May this connection send cues? Messages that arrive during a check share it, so they stay in order. */
  private maySend(ws: WebSocket): Promise<boolean> {
    const peer = ws.deserializeAttachment() as Peer | null;
    if (!peer?.credential) return Promise.resolve(false);
    const running = this.checking.get(ws);
    if (running) return running;
    if (Date.now() - peer.checkedAt < RECHECK_MS) return Promise.resolve(peer.allowed);
    const check = cueAccess(this.env, peer.credential)
      .then((access) => access === 'ok')
      // The database did not answer. Somebody already approved keeps working; nobody new is let in.
      .catch(() => peer.allowed)
      .then((allowed) => {
        ws.serializeAttachment({ ...peer, allowed, checkedAt: Date.now() } satisfies Peer);
        return allowed;
      })
      .finally(() => this.checking.delete(ws));
    this.checking.set(ws, check);
    return check;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const str = typeof message === 'string' ? message : new TextDecoder().decode(message);
    let type: unknown;
    try {
      type = (JSON.parse(str) as { msg?: { type?: unknown } } | null)?.msg?.type;
    } catch {
      return;
    }
    // Whole events used to travel this way. They hold contact details and everybody can listen here.
    if (typeof type !== 'string' || type.startsWith('EVENT_STATE_')) return;
    if (!REPORTS.has(type) && !(await this.maySend(ws))) {
      try {
        ws.send(JSON.stringify({ denied: type }));
      } catch {
        /* dropped peer */
      }
      return;
    }
    this.observe(str);
    for (const peer of this.state.getWebSockets()) {
      if (peer !== ws && peer.readyState === WebSocket.READY_STATE_OPEN) {
        try {
          peer.send(str);
        } catch {
          /* dropped peer */
        }
      }
    }
  }

  webSocketClose(ws: WebSocket): void {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }

  private broadcast(str: string): number {
    let n = 0;
    for (const peer of this.state.getWebSockets()) {
      if (peer.readyState === WebSocket.READY_STATE_OPEN) {
        try {
          peer.send(str);
          n++;
        } catch {
          /* dropped */
        }
      }
    }
    return n;
  }

  private observe(str: string): void {
    try {
      const env = JSON.parse(str) as { msg?: { type?: string; payload?: Record<string, unknown> } };
      const msg = env?.msg;
      if (!msg?.type) return;
      if (msg.type === 'CATALOG_ANNOUNCE' && Array.isArray(msg.payload?.catalog)) this.catalog = msg.payload!.catalog as unknown[];
      else if (msg.type === 'GRAPHIC_REPORT' && Array.isArray(msg.payload?.layers)) this.layers = msg.payload!.layers as unknown[];
    } catch {
      /* ignore non-JSON frames */
    }
  }
}
