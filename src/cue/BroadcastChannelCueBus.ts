import { CUE_CHANNEL_NAME, type CueMessage } from './cueTypes';

interface Envelope {
  id: string;
  msg: CueMessage;
}

/** Same-browser transport — instant, zero setup, used between normal tabs. */
export class BroadcastChannelCueBus {
  private channel: BroadcastChannel;

  constructor(onMessage: (msg: CueMessage, id: string) => void) {
    this.channel = new BroadcastChannel(CUE_CHANNEL_NAME);
    this.channel.onmessage = (ev: MessageEvent<Envelope>) => {
      if (ev.data && typeof ev.data === 'object' && 'msg' in ev.data) {
        onMessage(ev.data.msg, ev.data.id);
      }
    };
  }

  send(msg: CueMessage, id: string): void {
    const envelope: Envelope = { id, msg };
    this.channel.postMessage(envelope);
  }

  dispose(): void {
    this.channel.close();
  }
}
