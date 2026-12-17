import { apiBase } from '../lib/apiBase';
import { authHeader } from '../lib/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import '../styles/fieldVoice.css';
import { MicBlockedError, VoiceRecorder, type RecordingResult } from '../voice/recorder';
import * as outbox from '../voice/outbox';
import type { NewOutboxItem, OutboxItem } from '../voice/outbox';
import {
  disposeFeedback,
  feedbackCaptured,
  feedbackFailed,
  feedbackUploaded,
  primeAudio,
} from '../voice/feedback';
import { VOICE_ROLE_LIST, VOICE_ROLE_LABEL, isVoiceRole, type VoiceRole } from '../voice/roles';

/* ------------------------------------------------------------------ */
/* Field Voice — hold-to-talk appliance for pad operators.            */
/* Hold -> speak -> release -> a tiny clip is queued and uploaded.    */
/* The operator never reviews or corrects; haptics/beeps confirm.     */
/* ------------------------------------------------------------------ */

type AppState =
  | 'loading'
  | 'ready'
  | 'recording'
  | 'saving'
  | 'uploading'
  | 'sent'
  | 'queued'
  | 'error'
  | 'mic_blocked';

/** Hard cap on a single capture so a stuck button can't run forever. */
const MAX_CLIP_MS = 10_000;
/** Server contract version + this client's version, sent with each clip. */
const CONTEXT_VERSION = '1';
const APP_VERSION = 'field-voice/1.0.0';
/** Stop retrying an item after this many failures (poison-clip guard). */
const MAX_RETRIES = 8;

const ROLE_STORAGE_KEY = 'fv-role';

/** Operator identity + routing, read once from the URL query string. */
interface Identity {
  operatorId: string;
  role: VoiceRole | null;
  eventId: string;
  commandType: string;
  contextTag: string;
  token: string;
  apiBase: string;
}

function readIdentity(): Identity {
  const q =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  // role: ?role= wins, else a remembered choice from a prior session
  let role: VoiceRole | null = isVoiceRole(q.get('role')) ? (q.get('role') as VoiceRole) : null;
  if (!role) {
    try {
      const saved = localStorage.getItem(ROLE_STORAGE_KEY);
      if (isVoiceRole(saved)) role = saved;
    } catch {
      /* ignore */
    }
  }
  return {
    operatorId: q.get('op') ?? 'pad_ops_a',
    role,
    eventId: q.get('event') ?? 'rockets_2026',
    commandType: q.get('ctype') ?? 'pad_assignment',
    contextTag: q.get('ctx') ?? 'salvo_1',
    token: q.get('token') ?? '',
    // ?api=https://host overrides; default is same origin.
    apiBase: apiBase(),
  };
}

const STATE_WORD: Record<AppState, string> = {
  loading: 'LOADING',
  ready: 'READY',
  recording: 'RECORDING',
  saving: 'SAVING',
  uploading: 'UPLOADING',
  sent: 'SENT',
  queued: 'QUEUED',
  error: 'ERROR',
  mic_blocked: 'MIC BLOCKED',
};

/** Friendly echo of the server's decision, shown after a clip is processed. */
const ECHO_WORD: Record<string, string> = {
  auto_commit: '✓ applied',
  partial: '◐ partly applied',
  needs_review: '⚠ sent for review',
  rejected: '✕ not understood',
};

const SUBSTATE: Record<AppState, string> = {
  loading: 'starting up…',
  ready: 'hold the button and speak',
  recording: 'speak now — release to send',
  saving: 'saving clip…',
  uploading: 'uploading…',
  sent: 'received',
  queued: 'saved — will retry when online',
  error: 'kept locally — will retry',
  mic_blocked: 'allow microphone, then reload',
};

export function FieldVoicePage() {
  const [state, setState] = useState<AppState>('loading');
  const [pending, setPending] = useState(0);

  const identity = useRef<Identity>(readIdentity());
  const [role, setRole] = useState<VoiceRole | null>(identity.current.role);
  const [lastEcho, setLastEcho] = useState<{ summary?: string; decision?: string } | null>(null);

  const chooseRole = useCallback((r: VoiceRole) => {
    identity.current.role = r;
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, r);
    } catch {
      /* ignore */
    }
    setRole(r);
  }, []);
  const recorder = useRef<VoiceRecorder>(new VoiceRecorder());
  const capTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draining = useRef(false);
  const mounted = useRef(true);

  /** Only update React state while still mounted. */
  const safeSetState = useCallback((s: AppState) => {
    if (mounted.current) setState(s);
  }, []);

  const refreshPending = useCallback(async () => {
    try {
      const n = await outbox.count();
      if (mounted.current) setPending(n);
    } catch {
      /* ignore — indicator is non-critical */
    }
  }, []);

  /** Build the multipart body for one outbox item. */
  const buildForm = useCallback((item: OutboxItem): FormData => {
    const fd = new FormData();
    fd.set('client_command_id', item.clientCommandId);
    fd.set('operator_id', item.operatorId);
    fd.set('operator_role', item.operatorRole);
    fd.set('event_id', item.eventId);
    fd.set('command_type', item.commandType);
    fd.set('client_timestamp', item.clientTimestamp);
    fd.set('context_version', CONTEXT_VERSION);
    fd.set('audio_mime_type', item.mimeType);
    fd.set('clip_duration_ms', String(item.durationMs));
    fd.set('app_version', APP_VERSION);
    // The audio file itself — last so servers that stream see metadata first.
    const ext = item.mimeType.includes('mp4') || item.mimeType.includes('aac') ? 'm4a' : 'webm';
    fd.set('audio_blob', item.blob, `clip-${item.clientCommandId}.${ext}`);
    return fd;
  }, []);

  /** POST one item; returns acceptance + the server's interpretation echo. */
  const uploadItem = useCallback(
    async (item: OutboxItem): Promise<{ ok: boolean; summary?: string; decision?: string }> => {
      const id = identity.current;
      const url = `${id.apiBase}/api/voice-commands`;
      const headers: Record<string, string> = authHeader();
      if (id.token) headers.Authorization = `Bearer ${id.token}`;
      const body = buildForm(item);
      if (id.token) body.set('token', id.token);
      try {
        const res = await fetch(url, { method: 'POST', headers, body });
        if (res.status === 200 || res.status === 202) {
          const j = (await res.json().catch(() => null)) as { summary?: string; decision?: string } | null;
          return { ok: true, summary: j?.summary, decision: j?.decision };
        }
        return { ok: false };
      } catch {
        return { ok: false };
      }
    },
    [buildForm],
  );

  /**
   * Try to flush every pending item once. Accepted items are removed;
   * failures bump retryCount and stay queued for the next trigger.
   * Reentrancy-guarded so 'online' + mount + manual calls don't overlap.
   */
  const drainOutbox = useCallback(async (): Promise<void> => {
    if (draining.current) return;
    draining.current = true;
    try {
      const items = await outbox.all();
      let anyFailed = false;
      let anyAccepted = false;
      for (const item of items) {
        if (item.retryCount >= MAX_RETRIES) continue;
        if (!mounted.current) break;
        safeSetState('uploading');
        const r = await uploadItem(item);
        if (r.ok) {
          await outbox.remove(item.localId);
          anyAccepted = true;
          if (mounted.current && (r.summary || r.decision)) setLastEcho({ summary: r.summary, decision: r.decision });
        } else {
          await outbox.bumpRetry(item.localId);
          anyFailed = true;
        }
      }
      await refreshPending();
      const remaining = await outbox.count();
      if (anyAccepted && remaining === 0) {
        feedbackUploaded();
        safeSetState('sent');
      } else if (remaining > 0) {
        if (anyFailed) feedbackFailed();
        safeSetState(anyFailed ? 'error' : 'queued');
      } else {
        safeSetState('ready');
      }
    } catch {
      safeSetState('error');
    } finally {
      draining.current = false;
    }
  }, [refreshPending, safeSetState, uploadItem]);

  /** Persist a finished clip, then attempt to send it. */
  const enqueueAndSend = useCallback(
    async (rec: RecordingResult): Promise<void> => {
      const id = identity.current;
      const item: NewOutboxItem = {
        clientCommandId:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        operatorId: id.operatorId,
        operatorRole: id.role ?? '',
        eventId: id.eventId,
        commandType: id.commandType,
        clientTimestamp: new Date().toISOString(),
        mimeType: rec.mimeType,
        durationMs: rec.durationMs,
        blob: rec.blob,
        retryCount: 0,
      };
      safeSetState('saving');
      try {
        await outbox.add(item);
        feedbackCaptured();
        await refreshPending();
      } catch {
        // Could not even persist — nothing safely queued.
        feedbackFailed();
        safeSetState('error');
        return;
      }
      await drainOutbox();
    },
    [drainOutbox, refreshPending, safeSetState],
  );

  const clearCapTimer = useCallback(() => {
    if (capTimer.current !== null) {
      clearTimeout(capTimer.current);
      capTimer.current = null;
    }
  }, []);

  /** Stop the recorder and route the clip into the outbox. */
  const finishCapture = useCallback(async () => {
    clearCapTimer();
    if (!recorder.current.isRecording()) return;
    try {
      const result = await recorder.current.stop();
      if (result.blob.size === 0) {
        safeSetState('ready');
        return;
      }
      await enqueueAndSend(result);
    } catch {
      safeSetState('ready');
    }
  }, [clearCapTimer, enqueueAndSend, safeSetState]);

  /** pointerdown — begin capture. */
  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      // Capture the pointer so we still get up/cancel if the finger slides off.
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      primeAudio();
      if (recorder.current.isRecording()) return;
      void (async () => {
        try {
          await recorder.current.start();
          safeSetState('recording');
          clearCapTimer();
          capTimer.current = setTimeout(() => {
            void finishCapture();
          }, MAX_CLIP_MS);
        } catch (err) {
          clearCapTimer();
          if (err instanceof MicBlockedError) safeSetState('mic_blocked');
          else safeSetState('error');
        }
      })();
    },
    [clearCapTimer, finishCapture, safeSetState],
  );

  /** pointerup — stop + upload. */
  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      void finishCapture();
    },
    [finishCapture],
  );

  /** pointercancel / lostpointercapture — safe stop without losing audio. */
  const onPointerCancel = useCallback(() => {
    void finishCapture();
  }, [finishCapture]);

  // Mount: init, flush any clips left over from a prior session, wire 'online'.
  useEffect(() => {
    mounted.current = true;
    const onOnline = () => {
      void drainOutbox();
    };
    void (async () => {
      await refreshPending();
      safeSetState('ready');
      const n = await outbox.count().catch(() => 0);
      if (n > 0) void drainOutbox();
    })();
    window.addEventListener('online', onOnline);

    const rec = recorder.current;
    return () => {
      mounted.current = false;
      window.removeEventListener('online', onOnline);
      if (capTimer.current !== null) clearTimeout(capTimer.current);
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
      rec.cancel();
      disposeFeedback();
    };
  }, [drainOutbox, refreshPending, safeSetState]);

  // Backoff retry: while items are stuck, schedule another drain attempt.
  useEffect(() => {
    if (retryTimer.current !== null) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    if ((state === 'error' || state === 'queued') && pending > 0) {
      // Simple capped backoff keyed off queue depth.
      const delay = Math.min(2000 * pending, 30_000);
      retryTimer.current = setTimeout(() => {
        void drainOutbox();
      }, delay);
    }
    return () => {
      if (retryTimer.current !== null) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
    };
  }, [state, pending, drainOutbox]);

  const id = identity.current;
  const recording = state === 'recording';
  const talkDisabled = state === 'loading' || state === 'mic_blocked';

  // Pick a role before going on air — it scopes what your clips can change.
  if (!role) {
    return (
      <div className="fv-page fv-rolepick">
        <h1 className="fv-rolepick-title">Choose your role</h1>
        <p className="fv-rolepick-sub">Your role decides what your voice updates can change.</p>
        <div className="fv-roles">
          {VOICE_ROLE_LIST.map((r) => (
            <button key={r.id} type="button" className="fv-role" onClick={() => chooseRole(r.id)}>
              <span className="fv-role-label">{r.label}</span>
              <span className="fv-role-blurb">{r.blurb}</span>
              <span className="fv-role-eg">e.g. “{r.examples[0]}”</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="fv-page">
      <div className="fv-topbar">
        <span className="fv-op">
          OP <strong>{id.operatorId}</strong> · {id.eventId}
        </span>
        <span className={`fv-queue${pending > 0 ? ' has-pending' : ''}`}>
          {pending} queued
        </span>
      </div>

      <button type="button" className="fv-rolebar" onClick={() => setRole(null)} title="Tap to change role">
        <span className="fv-rolebar-label">{VOICE_ROLE_LABEL[role]}</span>
        <span className="fv-rolebar-change">change</span>
      </button>

      <div className={`fv-state state-${state}`}>{STATE_WORD[state]}</div>
      <div className="fv-substate">{SUBSTATE[state]}</div>

      {lastEcho && (
        <div className={`fv-echo decision-${lastEcho.decision ?? 'unknown'}`}>
          <span className="fv-echo-action">{lastEcho.summary || '—'}</span>
          <span className="fv-echo-decision">{ECHO_WORD[lastEcho.decision ?? ''] ?? lastEcho.decision}</span>
        </div>
      )}

      <div className="fv-talk-wrap">
        <button
          type="button"
          className={`fv-talk${recording ? ' is-recording' : ''}`}
          disabled={talkDisabled}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onLostPointerCapture={onPointerCancel}
          onContextMenu={(e) => e.preventDefault()}
        >
          {recording ? 'RELEASE TO SEND' : 'HOLD TO TALK'}
          <span className="fv-talk-hint">
            {recording ? 'recording…' : 'press and hold'}
          </span>
        </button>
      </div>

      <div className="fv-footer">{APP_VERSION} · ctx v{CONTEXT_VERSION}</div>
    </div>
  );
}
