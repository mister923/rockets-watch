/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';

/**
 * Cue-relay WebSocket fan-out as a Durable Object (one global instance). The
 * Cloudflare equivalent of the dev server's WS relay: every message a client
 * sends is rebroadcast to all the others. Uses the hibernatable WebSocket API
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

  constructor(state: DurableObjectState, _env: Env) {
    this.state = state;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (req.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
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

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    const str = typeof message === 'string' ? message : new TextDecoder().decode(message);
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
