/**
 * Checkpoint framework services — admin config (CheckpointService) + team
 * submissions/review (CheckpointSubmissionService), plus prefill, validation,
 * naming-convention and timeliness helpers.
 */
import { teamCategoryId } from '../lib/display';
import { getEventStore, newId, nowISO } from './EventStore';
import { postEntity } from './services';
import { toRocketFields } from '../ork/toRocketRecord';
import type {
  Checkpoint,
  CheckpointFieldValue,
  CheckpointPenalty,
  CheckpointSubmission,
  CheckpointSubmissionStatus,
  FieldDef,
} from './checkpointTypes';
import type { PortalOrkUpload } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

// ---------------------------------------------------------------------------
// Admin config
// ---------------------------------------------------------------------------

export const CheckpointService = {
  list(): Checkpoint[] {
    return [...(store().get().checkpoints ?? [])].sort((a, b) => a.order - b.order);
  },
  create(partial: Partial<Checkpoint>): Checkpoint {
    const list = store().get().checkpoints ?? [];
    const cp: Checkpoint = {
      id: partial.id ?? `cp-${newId()}`,
      eventId: store().get().eventId,
      order: partial.order ?? list.length + 1,
      key: partial.key ?? `cp-${newId()}`,
      name: partial.name ?? 'New checkpoint',
      description: partial.description,
      deadline: partial.deadline,
      submissionType: partial.submissionType ?? 'passfail',
      fields: partial.fields ?? [],
      points: partial.points,
      rubricId: partial.rubricId,
      reviewerRoles: partial.reviewerRoles ?? ['registration'],
      latePenalty: partial.latePenalty,
      namingPenalty: partial.namingPenalty,
      requiresOrk: partial.requiresOrk,
      active: partial.active ?? true,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((s) => {
      (s.checkpoints ??= []).push(cp);
    });
    audit('checkpoint.create', cp.name);
    return cp;
  },
  update(id: string, patch: Partial<Checkpoint>): void {
    store().update((s) => {
      const cp = (s.checkpoints ??= []).find((x) => x.id === id);
      if (cp) Object.assign(cp, patch, { updatedAt: nowISO() });
    });
  },
  remove(id: string): void {
    store().update((s) => {
      s.checkpoints = (s.checkpoints ?? []).filter((x) => x.id !== id);
    });
  },
};

// ---------------------------------------------------------------------------
// Prefill + validation helpers
// ---------------------------------------------------------------------------

/** Initial field values for a team, pulled from prior checkpoints / rocket / team. */
export function prefillValues(teamId: string, checkpoint: Checkpoint): CheckpointFieldValue[] {
  const s = store().get();
  const team = s.teams.find((t) => t.id === teamId);
  const rocket = s.rockets.find((r) => r.teamId === teamId);
  const priorSubs = (s.checkpointSubmissions ?? [])
    .filter((x) => x.teamId === teamId && x.status !== 'draft')
    .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));

  return checkpoint.fields.map((f) => {
    let value: CheckpointFieldValue['value'];
    const pf = f.prefillFrom;
    if (pf?.source === 'priorCheckpoint') {
      for (const sub of priorSubs) {
        const v = sub.values.find((x) => x.key === pf.path)?.value;
        if (v != null) {
          value = v;
          break;
        }
      }
    } else if (pf?.source === 'rocket' && rocket) {
      value = (rocket as unknown as Record<string, unknown>)[pf.path] as CheckpointFieldValue['value'];
    } else if (pf?.source === 'team' && team) {
      value = (team as unknown as Record<string, unknown>)[pf.path] as CheckpointFieldValue['value'];
    }
    // .ork prefill: map from the rocket's stored extract fields if present.
    if (value == null && pf?.source === 'ork' && rocket) {
      value = (rocket as unknown as Record<string, unknown>)[pf.path] as CheckpointFieldValue['value'];
    }
    // What the roster already knows need not be typed again (passing the checkpoint writes these fields back).
    if (value == null && f.mapsTo) {
      const known = f.mapsTo.field === 'category' ? teamCategoryId(team, rocket)
        : ((f.mapsTo.entity === 'team' ? team : rocket) as unknown as Record<string, unknown> | undefined)?.[f.mapsTo.field];
      if (known != null && known !== '' && (f.type !== 'select' || (f.options ?? []).includes(String(known)))) value = known as CheckpointFieldValue['value'];
    }
    return { key: f.key, value };
  });
}

export function validateSubmission(checkpoint: Checkpoint, values: CheckpointFieldValue[]): string[] {
  const errors: string[] = [];
  const byKey = new Map(values.map((v) => [v.key, v]));
  for (const f of checkpoint.fields) {
    const v = byKey.get(f.key);
    const empty = v == null || v.value == null || v.value === '' || (f.type === 'file' && !v.fileKey && !v.fileUrl);
    if (f.required && empty) errors.push(`${f.label} is required`);
    if (!empty && f.pattern && typeof v!.value === 'string' && !new RegExp(f.pattern).test(v!.value)) {
      errors.push(`${f.label} is not in the expected format`);
    }
    if (!empty && f.type === 'number' && typeof v!.value === 'number') {
      if (f.min != null && v!.value < f.min) errors.push(`${f.label} below minimum ${f.min}`);
      if (f.max != null && v!.value > f.max) errors.push(`${f.label} above maximum ${f.max}`);
    }
  }
  return errors;
}

/** Expand a naming-convention token string and check a filename against it. */
export function checkNaming(def: FieldDef, fileName: string, ctx: { teamNumber?: string; university?: string; checkpoint?: string }): boolean {
  if (!def.namingConvention) return true;
  const expected = def.namingConvention
    .replace('{teamNumber}', ctx.teamNumber ?? '')
    .replace('{university}', ctx.university ?? '')
    .replace('{checkpoint}', ctx.checkpoint ?? '')
    .toLowerCase();
  const base = fileName.toLowerCase().replace(/\.[a-z0-9]+$/, '');
  // Loose match: the expected prefix tokens should appear in the filename.
  return expected.split('_').every((tok) => tok.trim() === '' || base.includes(tok.trim()));
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

function findSubmission(teamId: string, checkpointId: string): CheckpointSubmission | undefined {
  return (store().get().checkpointSubmissions ?? []).find((x) => x.teamId === teamId && x.checkpointId === checkpointId);
}

export const CheckpointSubmissionService = {
  find: findSubmission,

  forTeam(teamId: string): CheckpointSubmission[] {
    return (store().get().checkpointSubmissions ?? []).filter((x) => x.teamId === teamId);
  },
  forCheckpoint(checkpointId: string): CheckpointSubmission[] {
    return (store().get().checkpointSubmissions ?? []).filter((x) => x.checkpointId === checkpointId);
  },

  async save(
    teamId: string,
    checkpointId: string,
    values: CheckpointFieldValue[],
    opts: { status?: CheckpointSubmissionStatus; ork?: PortalOrkUpload } = {},
  ): Promise<CheckpointSubmission> {
    const s = store().get();
    const cp = (s.checkpoints ?? []).find((x) => x.id === checkpointId);
    const existing = findSubmission(teamId, checkpointId);
    const now = nowISO();
    const status = opts.status ?? 'draft';

    // Timeliness + naming only matter on a real submit (not a draft).
    let onTime: boolean | undefined;
    let namingOk: boolean | undefined;
    const penalties: CheckpointPenalty[] = [];
    if (status === 'submitted' && cp) {
      onTime = cp.deadline ? now <= cp.deadline : true;
      if (!onTime && cp.latePenalty) penalties.push({ code: 'late', points: cp.latePenalty, note: 'Submitted after the deadline' });
      const team = s.teams.find((t) => t.id === teamId);
      namingOk = cp.fields.every((f) => {
        const v = values.find((x) => x.key === f.key);
        return !v?.fileName || checkNaming(f, v.fileName, { teamNumber: team?.teamNumber, university: team?.universityName, checkpoint: cp.key });
      });
      if (!namingOk && cp.namingPenalty) penalties.push({ code: 'naming', points: cp.namingPenalty, note: 'File naming convention not followed' });
    }

    const submission: CheckpointSubmission = {
      id: existing?.id ?? `cps-${newId()}`,
      eventId: s.eventId,
      checkpointId,
      checkpointKey: cp?.key ?? '',
      teamId,
      status,
      values,
      ork: opts.ork ?? existing?.ork,
      submittedAt: status === 'submitted' ? now : existing?.submittedAt,
      deadline: cp?.deadline,
      onTime: onTime ?? existing?.onTime,
      namingOk: namingOk ?? existing?.namingOk,
      penalties: penalties.length ? penalties : existing?.penalties,
      reviewedBy: existing?.reviewedBy,
      reviewedAt: existing?.reviewedAt,
      reviewNote: existing?.reviewNote,
      scoreSheetId: existing?.scoreSheetId,
      scoreValue: existing?.scoreValue,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    // Team-written → direct POST + local mirror (survives a controller snapshot).
    await postEntity('checkpointSubmissions', submission);
    store().update((st) => {
      const arr = (st.checkpointSubmissions ??= []);
      const i = arr.findIndex((x) => x.id === submission.id);
      if (i >= 0) arr[i] = submission;
      else arr.push(submission);
    }, { persistServer: false });
    return submission;
  },

  /** Staff review of a pass/fail or document checkpoint. */
  review(id: string, decision: 'passed' | 'failed' | 'changes_requested', note?: string, reviewer = 'admin'): void {
    let saved: CheckpointSubmission | undefined;
    store().update((s) => {
      const sub = (s.checkpointSubmissions ??= []).find((x) => x.id === id);
      if (!sub) return;
      const cp = (s.checkpoints ?? []).find((x) => x.id === sub.checkpointId);
      sub.status = decision;
      sub.reviewedBy = reviewer;
      sub.reviewedAt = nowISO();
      sub.reviewNote = note;
      if (decision === 'passed' && cp?.submissionType === 'passfail') {
        const base = cp.points ?? 0;
        const deduction = (sub.penalties ?? []).reduce((sum, p) => (p.points === 'dq' ? sum : sum + (p.points as number)), 0);
        sub.scoreValue = Math.max(0, base - deduction);
      }
      if (decision === 'failed') sub.scoreValue = 0;
      sub.updatedAt = nowISO();
      saved = { ...sub };
    }, { persistServer: false });
    // checkpointSubmissions is PRESERVE — persist the reviewed row per-row so the
    // whole-state PUT can't revert a concurrent team resubmission.
    if (saved) void postEntity('checkpointSubmissions', saved);
    audit('checkpoint.review', `${id} → ${decision}`, reviewer);
  },

  /** Map field values onto the Team/Rocket record (mapsTo) + apply the .ork extract. */
  approveIntoRoster(id: string): void {
    store().update((s) => {
      const sub = (s.checkpointSubmissions ??= []).find((x) => x.id === id);
      if (!sub) return;
      const cp = (s.checkpoints ?? []).find((x) => x.id === sub.checkpointId);
      if (!cp) return;
      const team = s.teams.find((t) => t.id === sub.teamId);
      const rocket = s.rockets.find((r) => r.teamId === sub.teamId);
      for (const fdef of cp.fields) {
        if (!fdef.mapsTo) continue;
        const v = sub.values.find((x) => x.key === fdef.key)?.value;
        if (v == null) continue;
        if (fdef.mapsTo.entity === 'team' && team) (team as unknown as Record<string, unknown>)[fdef.mapsTo.field] = v;
        if (fdef.mapsTo.entity === 'rocket' && rocket) (rocket as unknown as Record<string, unknown>)[fdef.mapsTo.field] = v;
      }
      if (sub.ork && rocket) Object.assign(rocket, toRocketFields(sub.ork.extract), { updatedAt: nowISO() });
      if (team) team.updatedAt = nowISO();
      if (rocket) rocket.updatedAt = nowISO();
    });
    audit('checkpoint.approveIntoRoster', id);
  },
};
