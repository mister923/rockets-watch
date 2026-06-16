/**
 * recorder.ts — minimal MediaRecorder wrapper for the Field Voice PTT client.
 *
 * One mic stream, one recorder per capture. Mono, low-bitrate, with the
 * usual phone-audio cleanup (echo cancel / noise suppress / auto gain).
 * start()/stop() are promise-based so the UI can `await` a finished clip.
 */

/** MIME candidates, best-first; first one the browser supports wins. */
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
] as const;

const AUDIO_BITS_PER_SECOND = 16000;

/** Result of a finished capture. */
export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
}

/** Thrown when the user/OS denies or has no microphone. */
export class MicBlockedError extends Error {
  constructor(message = 'microphone permission denied or unavailable') {
    super(message);
    this.name = 'MicBlockedError';
  }
}

/** Pick the first supported MIME type, or '' to let the browser decide. */
function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const candidate of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return '';
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private mimeType = '';

  /** True while a capture is in progress. */
  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  /**
   * Acquire the mic (if needed) and begin recording.
   * Rejects with MicBlockedError if permission fails.
   */
  async start(): Promise<void> {
    if (this.isRecording()) return;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      throw new MicBlockedError('media capture not supported in this browser');
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      this.stream = null;
      throw new MicBlockedError(err instanceof Error ? err.message : undefined);
    }

    this.mimeType = pickMimeType();
    const options: MediaRecorderOptions = {
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    };
    if (this.mimeType) options.mimeType = this.mimeType;

    this.chunks = [];
    try {
      this.recorder = new MediaRecorder(this.stream, options);
    } catch {
      // Some browsers reject the options bag; retry bare.
      this.recorder = new MediaRecorder(this.stream);
    }

    this.recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };

    this.startedAt = Date.now();
    this.recorder.start();
  }

  /**
   * Stop the current capture and resolve with the assembled clip.
   * Releases the mic stream. Rejects if no capture is active.
   */
  stop(): Promise<RecordingResult> {
    return new Promise<RecordingResult>((resolve, reject) => {
      const rec = this.recorder;
      if (!rec || rec.state === 'inactive') {
        this.releaseStream();
        reject(new Error('no active recording'));
        return;
      }

      rec.onstop = () => {
        const durationMs = Date.now() - this.startedAt;
        const effectiveType = this.mimeType || rec.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: effectiveType });
        this.chunks = [];
        this.recorder = null;
        this.releaseStream();
        resolve({ blob, mimeType: effectiveType, durationMs });
      };

      try {
        rec.stop();
      } catch (err) {
        this.recorder = null;
        this.releaseStream();
        reject(err instanceof Error ? err : new Error('stop failed'));
      }
    });
  }

  /**
   * Abort any in-progress capture without producing a result.
   * Safe to call from pointercancel / unmount cleanup.
   */
  cancel(): void {
    const rec = this.recorder;
    if (rec && rec.state !== 'inactive') {
      rec.ondataavailable = null;
      rec.onstop = null;
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    }
    this.recorder = null;
    this.chunks = [];
    this.releaseStream();
  }

  /** Stop and forget the mic tracks. */
  private releaseStream(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
