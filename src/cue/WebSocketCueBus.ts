import type { CueMessage } from './cueTypes';
import type { WsStatus } from './CueBus';
import { authClient } from '../lib/auth';

interface Envelope {
  id: string;
  msg: CueMessage;
}

/**
 * Cross-process transport via a relay server (Vite /cues endpoint or
 * server/cue-server.mjs). Reconnects quietly with backoff — an OBS source
 * left open all day must recover from relay restarts on its own.
 */
export class WebSocketCueBus {
  status: WsStatus = 'connecting';

  private socket: WebSocket | null = null;
  private disposed = false;
  private retryDelay = 1000;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** The sign-in this connection was opened with. */
  private token: string | null = null;

  constructor(
    private url: string,
    private onMessage: (msg: CueMessage, id: string) => void,
    private onOpen: () => void = () => {},
  ) {
    this.connect();
  }

  private connect(): void {
    if (this.disposed) return;
    this.status = 'connecting';
    try {
      // The sign-in token only ever goes to this site, never to another relay named in ?ws=.
      this.token = new URL(this.url).host === window.location.host ? authClient.getToken() : null;
      this.socket = this.token ? new WebSocket(this.url, ['rw-cues', this.token]) : new WebSocket(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }

    this.socket.onopen = () => {
      this.status = 'connected';
      this.retryDelay = 1000;
      this.onOpen();
    };

    this.socket.onmessage = (ev: MessageEvent) => {
      try {
        const envelope = JSON.parse(String(ev.data)) as Envelope;
        if (envelope && 'denied' in envelope) {
          this.status = 'signed-out';
          // Signed in again since connecting, for example after a password change.
          if (authClient.getToken() !== this.token) this.socket?.close();
          return;
        }
        if (envelope && typeof envelope === 'object' && 'msg' in envelope) {
          this.onMessage(envelope.msg, envelope.id);
        }
      } catch {
        /* ignore malformed frames */
      }
    };

    this.socket.onclose = () => {
      this.status = 'disconnected';
      this.scheduleRetry();
    };

    this.socket.onerror = () => {
      this.socket?.close();
    };
  }

  private scheduleRetry(): void {
    if (this.disposed || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 1.5, 10_000);
  }

  send(msg: CueMessage, id: string): void {
    // Never queue cues for later delivery — a PLAY/LAUNCH command firing
    // seconds late mid-show is far worse than one that visibly didn't go
    // through (the operator just clicks again; the WS pill shows status).
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ id, msg } satisfies Envelope));
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.socket?.close();
  }
}
