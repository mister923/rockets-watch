/**
 * Client side of the field-voice flow: read the server's processed command
 * queue and apply committed actions through the normal service layer (so the
 * client stays the single source of truth for event state). A clip can carry
 * several actions ("A1 ← 135 and B1 ← 120"); each is applied independently and
 * sequenced by the clip's capture time so a delayed clip can't clobber newer state.
 */
import { TeamSelfService, type TeamLaunchStatus } from './services';

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export type VoiceDecision = 'auto_commit' | 'partial' | 'needs_review' | 'rejected';

export interface VoiceResolved {
  teamId: string | null;
  teamName: string | null;
  padId: string | null;
  padLabel: string | null;
  padOpen: boolean | null;
}

export interface VoiceAction {
  teamNumber: number | null;
  padLabel: string | null;
  status: string | null;
  confidence: number;
  commandType: string;
  resolved: VoiceResolved;
  valid: boolean;
  errors: string[];
  inScope: boolean;
  scopeReason: string;
  decision: 'auto_commit' | 'needs_review' | 'rejected';
}

export interface VoiceParse {
  engine: string;
  model: string | null;
  intent: string;
  status: string;
  uncertainties: string[];
}

export interface VoiceCommand {
  id: string;
  receivedAt: string;
  audioKey: string | null;
  clientCommandId: string | null;
  operatorId: string | null;
  operatorRole: string | null;
  eventId: string | null;
  commandType: string;
  /** Capture time on the device — the sequencing key. */
  clientTimestamp: string | null;
  transcript: string;
  sttEngine: string;
  sttModel: string | null;
  parse: VoiceParse;
  actions: VoiceAction[];
  summary: string;
  pipelineErrors: string[];
  decision: VoiceDecision;
  committed: boolean;
  committedAt: string | null;
  reviewNote: string | null;
}

/** Playback URL for a stored clip, or null. */
export function audioUrl(cmd: VoiceCommand): string | null {
  return cmd.audioKey ? `${apiBase()}/api/files/${cmd.audioKey}` : null;
}

export async function fetchVoiceCommands(opts: { decision?: VoiceDecision; committed?: boolean; limit?: number } = {}): Promise<VoiceCommand[]> {
  const qs = new URLSearchParams();
  if (opts.decision) qs.set('decision', opts.decision);
  if (opts.committed != null) qs.set('committed', opts.committed ? '1' : '0');
  if (opts.limit) qs.set('limit', String(opts.limit));
  const r = await fetch(`${apiBase()}/api/voice-commands?${qs.toString()}`);
  if (!r.ok) return [];
  const j = (await r.json().catch(() => ({}))) as { commands?: VoiceCommand[] };
  return j.commands ?? [];
}

export async function patchVoiceCommand(
  id: string,
  patch: Partial<Pick<VoiceCommand, 'committed' | 'reviewNote' | 'decision'>>,
): Promise<boolean> {
  const r = await fetch(`${apiBase()}/api/voice-commands/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return r.ok;
}

const STATUSES: TeamLaunchStatus[] = ['queued', 'on_deck', 'at_pad', 'launched', 'recovered'];

/** Apply one resolved action to event state via TeamSelfService. */
function applyAction(action: VoiceAction, voiceTs: string | null): { ok: boolean; stale?: boolean; error?: string } {
  const { resolved } = action;
  if (!resolved.teamId) return { ok: false, error: 'no resolved team' };
  const status = (action.status ?? '') as TeamLaunchStatus;
  if (!STATUSES.includes(status)) return { ok: false, error: `unsupported status "${action.status}"` };
  return TeamSelfService.setLaunchStatus(resolved.teamId, status, resolved.padId ?? undefined, { voiceTs: voiceTs ?? undefined });
}

/**
 * Apply a command's actions. By default only auto_commit actions are applied
 * (for the auto-commit loop); pass `{ all: true }` when an operator taps APPLY
 * to also commit the valid, in-scope review actions. Marks the row committed.
 */
export async function applyVoiceCommand(
  cmd: VoiceCommand,
  opts: { all?: boolean } = {},
): Promise<{ ok: boolean; applied: number; stale: number; failed: number; error?: string }> {
  const targets = cmd.actions.filter((a) =>
    opts.all ? a.valid && a.inScope && a.resolved.teamId : a.decision === 'auto_commit',
  );
  let applied = 0;
  let stale = 0;
  let failed = 0;
  for (const a of targets) {
    const r = applyAction(a, cmd.clientTimestamp);
    if (r.ok) applied += 1;
    else if (r.stale) stale += 1;
    else failed += 1;
  }
  await patchVoiceCommand(cmd.id, { committed: true });
  return { ok: failed === 0, applied, stale, failed };
}

export async function dismissVoiceCommand(cmd: VoiceCommand, note?: string): Promise<boolean> {
  return patchVoiceCommand(cmd.id, { decision: 'rejected', reviewNote: note ?? 'dismissed' });
}
