import type { CueMessage } from './cueTypes';
import { BroadcastChannelCueBus } from './BroadcastChannelCueBus';
import { WebSocketCueBus } from './WebSocketCueBus';

export type CueListener = (msg: CueMessage) => void;
export type WsStatus = 'connected' | 'connecting' | 'disconnected' | 'disabled' | 'signed-out';

export interface CueBus {
  send(msg: CueMessage): void;
  subscribe(listener: CueListener): () => void;
  wsStatus(): WsStatus;
  /** Runs each time the relay connects, now if it already is. A message sent before then is lost. */
  onConnect(listener: () => void): () => void;
  dispose(): void;
}

/**
 * Composite cue bus: BroadcastChannel for same-browser tabs (zero setup)
 * plus a WebSocket relay for cross-process delivery (OBS Browser Sources).
 *
 * WebSocket endpoint resolution:
 *   ?ws=0                → disabled
 *   ?ws=ws://host:port   → explicit relay (e.g. standalone cue-server)
 *   default              → ws(s)://<location.host>/cues (Vite dev/preview relay)
 *
 * Messages are de-duplicated by id so a cue arriving on both transports
 * is only handled once.
 */
class CompositeCueBus implements CueBus {
  private bc: BroadcastChannelCueBus;
  private ws: WebSocketCueBus | null = null;
  private listeners = new Set<CueListener>();
  private connectListeners = new Set<() => void>();
  private seenIds: string[] = [];

  constructor() {
    this.bc = new BroadcastChannelCueBus((msg, id) => this.receive(msg, id));

    const params = new URLSearchParams(window.location.search);
    const wsParam = params.get('ws');
    if (wsParam !== '0') {
      const url =
        wsParam && wsParam.startsWith('ws')
          ? wsParam
          : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/cues`;
      this.ws = new WebSocketCueBus(url, (msg, id) => this.receive(msg, id), () => { for (const l of this.connectListeners) l(); });
    }
  }

  private receive(msg: CueMessage, id: string): void {
    if (this.seenIds.includes(id)) return;
    this.seenIds.push(id);
    if (this.seenIds.length > 64) this.seenIds.shift();
    for (const l of this.listeners) l(msg);
  }

  send(msg: CueMessage): void {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // mark as seen so transport echoes can't double-deliver
    this.seenIds.push(id);
    if (this.seenIds.length > 64) this.seenIds.shift();
    this.bc.send(msg, id);
    this.ws?.send(msg, id);
    // local loopback — /dev-preview embeds the overlay in the sending page
    for (const l of this.listeners) l(msg);
  }

  subscribe(listener: CueListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onConnect(listener: () => void): () => void {
    this.connectListeners.add(listener);
    if (this.ws?.status === 'connected') listener();
    return () => this.connectListeners.delete(listener);
  }

  wsStatus(): WsStatus {
    return this.ws ? this.ws.status : 'disabled';
  }

  dispose(): void {
    this.bc.dispose();
    this.ws?.dispose();
    this.listeners.clear();
    this.connectListeners.clear();
  }
}

let shared: CueBus | null = null;

/** Shared bus instance for the page (overlay, control and dev-preview all use one). */
export function getCueBus(): CueBus {
  if (!shared) shared = new CompositeCueBus();
  return shared;
}
