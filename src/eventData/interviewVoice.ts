/**
 * Client side of the interview-manager voice flow. Reads the server's processed
 * command queue (the same /api/voice-commands endpoint as field voice) and
 * applies committed interview actions to the people lower-third via the normal
 * service layer. The Graphics Controller's names panel re-cues the live graphic
 * on every state change, so applied names reach the overlay through one path.
 */
import { getEventStore } from './EventStore';
import { LowerThirdService } from './services';
import { fetchVoiceCommands, patchVoiceCommand, type VoiceCommand, type VoiceDecision } from './voiceCommands';
import type { LowerThirdSlot } from './types';

export type InterviewOp = 'set' | 'clear';

export interface InterviewAction {
  op: InterviewOp;
  slot: LowerThirdSlot | null;
  name: string | null;
  title: string | null;
  confidence: number;
  decision: 'auto_commit' | 'needs_review' | 'rejected';
}

/** A voice command whose actions are interview/people actions (commandType 'interview_names'). */
export interface InterviewCommand extends Omit<VoiceCommand, 'actions'> {
  actions: InterviewAction[];
}

export function isInterviewCommand(cmd: VoiceCommand): boolean {
  return cmd.commandType === 'interview_names' || cmd.operatorRole === 'interview';
}

/** Fetch recent interview commands (filters the shared voice queue client-side). */
export async function fetchInterviewCommands(opts: { committed?: boolean; limit?: number } = {}): Promise<InterviewCommand[]> {
  const all = await fetchVoiceCommands({ committed: opts.committed, limit: opts.limit ?? 100 });
  return all.filter(isInterviewCommand) as unknown as InterviewCommand[];
}

const SLOT_ORDER: LowerThirdSlot[] = ['left', 'center', 'right'];

/** First slot not currently occupied, or 'center' if all are full. */
function firstOpenSlot(): LowerThirdSlot {
  const taken = new Set((getEventStore().get().lowerThirds?.people ?? []).map((p) => p.slot));
  return SLOT_ORDER.find((s) => !taken.has(s)) ?? 'center';
}

/** Apply a single interview action to the people lower-third. */
function applyAction(action: InterviewAction): void {
  if (action.op === 'clear') {
    if (action.slot) LowerThirdService.clearSlot(action.slot);
    else LowerThirdService.clearAll();
    return;
  }
  // set
  if (!action.name) return;
  const slot = action.slot ?? firstOpenSlot();
  LowerThirdService.setPerson(slot, { name: action.name, title: action.title ?? undefined });
}

/**
 * Apply an interview command's actions. By default only auto_commit actions are
 * applied (for the auto-commit loop); pass `{ all: true }` when an operator taps
 * APPLY to also commit review actions. Marks the row committed.
 */
export async function applyInterviewCommand(
  cmd: InterviewCommand,
  opts: { all?: boolean } = {},
): Promise<{ ok: boolean; applied: number }> {
  const targets = cmd.actions.filter((a) =>
    opts.all ? a.decision !== 'rejected' : a.decision === 'auto_commit',
  );
  for (const a of targets) applyAction(a);
  await patchVoiceCommand(cmd.id, { committed: true });
  return { ok: true, applied: targets.length };
}

export async function dismissInterviewCommand(cmd: InterviewCommand, note?: string): Promise<boolean> {
  return patchVoiceCommand(cmd.id, { decision: 'rejected' as VoiceDecision, reviewNote: note ?? 'dismissed' });
}
