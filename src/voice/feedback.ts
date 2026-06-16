/**
 * feedback.ts — non-visual feedback (vibration + WebAudio beeps).
 *
 * The operator is holding a phone to their face at a noisy launch pad and
 * will NOT be watching the screen. Every important transition is confirmed
 * by haptics + a short tone so they can keep their eyes downrange.
 *
 *   captured  -> short buzz + mid beep   (clip recorded)
 *   uploaded  -> short buzz + high beep  (server accepted)
 *   failed    -> long buzz  + low beep   (kept in outbox / try again)
 */

type VibratePattern = number | number[];

function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

function vibrate(pattern: VibratePattern): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* ignore — vibration is best-effort */
  }
}

/** Lazily-created shared AudioContext (created on first user gesture). */
type AudioCtor = typeof AudioContext;
let audioCtx: AudioContext | null = null;

function getAudioCtor(): AudioCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioCtor;
    webkitAudioContext?: AudioCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function getCtx(): AudioContext | null {
  const Ctor = getAudioCtor();
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      audioCtx = null;
    }
  }
  // Mobile browsers suspend the context until a gesture resumes it.
  if (audioCtx && audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {
      /* ignore */
    });
  }
  return audioCtx;
}

/** Play a single short tone. Safe no-op if WebAudio is unavailable. */
function beep(freq: number, durationMs: number, gainValue = 0.15): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = gainValue;
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    const end = now + durationMs / 1000;
    // Quick fade out to avoid a click on stop.
    gain.gain.setValueAtTime(gainValue, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.start(now);
    osc.stop(end);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  } catch {
    /* ignore — audio is best-effort */
  }
}

/**
 * Prime the audio context inside a user gesture (e.g. pointerdown).
 * Calling this early means later beeps aren't blocked by autoplay policy.
 */
export function primeAudio(): void {
  getCtx();
}

/** Clip captured: a confident short cue. */
export function feedbackCaptured(): void {
  vibrate(40);
  beep(660, 90);
}

/** Server accepted the upload: brighter, higher confirmation. */
export function feedbackUploaded(): void {
  vibrate([30, 40, 30]);
  beep(990, 110);
}

/** Upload failed / queued: long buzz + low warning tone. */
export function feedbackFailed(): void {
  vibrate(400);
  beep(220, 260, 0.2);
}

/** Release any audio resources on unmount. */
export function disposeFeedback(): void {
  if (audioCtx) {
    void audioCtx.close().catch(() => {
      /* ignore */
    });
    audioCtx = null;
  }
}
