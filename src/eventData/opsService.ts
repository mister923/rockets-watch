/**
 * Launch-day operations state machine. Drives a team through the event's ordered
 * OpsPipeline (check-in → safety → queue → pad → launch → recovery), stamping each
 * step and dispatching the pad/queue/launch/recovery actions. Role gating is
 * applied in the UI via requireRole; here we keep the state transitions.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { rocketForTeam } from './selectors';
import type { LaunchAssignment, OpsPipeline, OpsStep } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

export const OpsService = {
  pipeline(): OpsPipeline | undefined {
    return (store().get().opsPipelines ?? [])[0];
  },
  assignmentFor(teamId: string): LaunchAssignment | undefined {
    return store().get().assignments.find((a) => a.teamId === teamId);
  },
  stepFor(assignment?: LaunchAssignment): OpsStep | undefined {
    const p = this.pipeline();
    return p?.steps.find((s) => s.key === assignment?.opsStepKey) ?? p?.steps[0];
  },

  /** Create the assignment at the first pipeline step (check-in). */
  checkIn(teamId: string): void {
    const p = this.pipeline();
    const rocket = rocketForTeam(store().get(), teamId);
    const first = p?.steps[0];
    store().update((s) => {
      let a = s.assignments.find((x) => x.teamId === teamId);
      if (!a) {
        a = { id: `asn-${newId()}`, teamId, rocketId: rocket?.id ?? '', status: 'waiting', updatedAt: nowISO() };
        s.assignments.push(a);
      }
      a.opsStepKey = first?.key;
      a.opsStamps = { ...(a.opsStamps ?? {}), ...(first?.stampKey ? { [first.stampKey]: nowISO() } : {}) };
      a.updatedAt = nowISO();
    });
    audit('ops.checkIn', teamId);
  },

  /** Advance a team out of its current step to the next one, running its action. */
  advance(assignmentId: string): { ok: boolean; error?: string } {
    const p = this.pipeline();
    if (!p) return { ok: false, error: 'no pipeline configured' };
    const state = store().get();
    const assignment = state.assignments.find((a) => a.id === assignmentId);
    if (!assignment) return { ok: false, error: 'assignment not found' };
    const idx = p.steps.findIndex((s) => s.key === assignment.opsStepKey);
    const next = p.steps[idx + 1];
    if (!next) return { ok: false, error: 'already at the final step' };

    store().update((s) => {
      const a = s.assignments.find((x) => x.id === assignmentId);
      if (!a) return;
      a.opsStepKey = next.key;
      if (next.stampKey) a.opsStamps = { ...(a.opsStamps ?? {}), [next.stampKey]: nowISO() };
      a.updatedAt = nowISO();

      if (next.kind === 'queue') {
        const maxPos = Math.max(0, ...s.assignments.map((x) => x.queuePosition ?? 0));
        a.status = 'queued';
        a.queuePosition = maxPos + 1;
      } else if (next.kind === 'launch') {
        // Launch from the assigned pad: create the flight. The team WAITS in
        // the pits (recoveryStatus 'pending') until Recovery dispatches it —
        // launch itself starts no countdown. The deadline records the 3-hour
        // post-flight window, not a recovery clock.
        const rocket = s.rockets.find((r) => r.id === a.rocketId);
        const timer = p.steps.find((x) => x.kind === 'recovery')?.timerMinutes ?? 180;
        const launchTime = nowISO();
        s.flights.push({
          id: `flt-${newId()}`,
          teamId: a.teamId,
          rocketId: a.rocketId,
          padId: a.padId,
          launchTime,
          status: 'launched',
          expectedAltitudeFt: rocket?.expectedAltitudeFt,
          recoveryStatus: 'pending',
          recoveryDeadline: new Date(new Date(launchTime).getTime() + timer * 60000).toISOString(),
          createdAt: nowISO(),
          updatedAt: nowISO(),
        });
        a.status = 'launched';
        const pad = s.pads.find((pd) => pd.id === a.padId);
        if (pad) pad.status = 'launched';
      } else if (next.kind === 'recovery') {
        a.status = 'complete';
      } else {
        a.status = 'waiting';
      }
    });
    audit('ops.advance', `${assignment.teamId} → ${next.label}`);
    return { ok: true };
  },

  /** Safety-gate decision (flight/final safety reviews). */
  setSafetyDecision(assignmentId: string, decision: 'cleared' | 'hold', note = '', role = 'safetyReviewer'): void {
    if (decision === 'cleared') {
      this.advance(assignmentId);
      return;
    }
    store().update((s) => {
      const a = s.assignments.find((x) => x.id === assignmentId);
      if (!a) return;
      a.opsHolds = [...(a.opsHolds ?? []), { role, note, at: nowISO() }];
      a.status = 'hold';
      a.updatedAt = nowISO();
    });
    audit('ops.hold', `${assignmentId} · ${note}`, role);
  },

  clearHold(assignmentId: string): void {
    store().update((s) => {
      const a = s.assignments.find((x) => x.id === assignmentId);
      if (a) {
        a.opsHolds = [];
        a.status = 'waiting';
        a.updatedAt = nowISO();
      }
    });
  },
};
