/**
 * Salvo-board actions. Thin wrappers that drive the EXISTING launch-day
 * machinery (OpsService pipeline, PadService, QueueService, LaunchService) plus
 * the comms-accountability fields (radios, channels, tracker frequencies) the
 * board introduces. No parallel state machine — every transition lands in the
 * same assignment/pad/flight state the other consoles read.
 *
 * Stakeholder-feedback semantics (July 2026):
 *   · FFSR outcome is pass / FAIL; a failed team leaves the review area and is
 *     recalled out of order by a reviewer when its fix is ready.
 *   · Two-stage + hybrid teams: pad-manager OK → final prep + FFSR at the prep
 *     area → straight ON DECK (never through the queue column).
 *   · The on-deck salvo is built by hand (slot/unslot); it moves through an
 *     explicit build → accept → pads-verified handshake, and ANY change to the
 *     deck resets the acceptance.
 *   · A launch opens the pad immediately (no separate "clear pad" step). The
 *     no-launch exceptions each have a move: stand down on the pad, back to
 *     the queue, back to FFSR, or CATO (launched + pad out of service).
 *   · Launch starts NO clock: crews wait in the pits until dispatched, and an
 *     empty-handed search returns to waiting with frequencies still active.
 */
import { getEventStore, newId, nowISO } from './EventStore';
import { OpsService } from './opsService';
import { LaunchService, PadService, QueueService } from './services';
import { FFSR_START_STAMP, ffsrStepKey, initialSafetyStatus, recoverySections, recoveryRadio } from './salvo';
import { isTwoStage } from './opsCategory';
import { padGroupForTeam, padIsFree, padIsOccupied } from './padAllocation';
import type { EventState, Flight, LaunchAssignment, RocketSection } from './types';

const store = () => getEventStore();

function audit(action: string, detail?: string, actor = 'salvo') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

function patchAssignment(id: string, fn: (a: LaunchAssignment) => void): void {
  store().update((s) => {
    const a = s.assignments.find((x) => x.id === id);
    if (!a) return;
    fn(a);
    a.updatedAt = nowISO();
  });
}

function patchFlight(id: string, fn: (f: Flight) => void): void {
  store().update((s) => {
    const f = s.flights.find((x) => x.id === id);
    if (!f) return;
    fn(f);
    f.updatedAt = nowISO();
  });
}

const groupOf = (s: EventState, teamId?: string) =>
  padGroupForTeam(s, s.teams.find((t) => t.id === teamId), s.rockets.find((r) => r.teamId === teamId));

/** Teams can have panel entries (altitude, radio, video) before they check in. */
function ensureAssignment(teamId: string): LaunchAssignment | undefined {
  if (!OpsService.assignmentFor(teamId)) OpsService.checkIn(teamId);
  return OpsService.assignmentFor(teamId);
}

/** Any change to the deck invalidates the pad manager's acceptance. */
function touchSalvoPlan(): void {
  store().update((s) => {
    const plan = s.salvoPlan ?? { number: 1 };
    if (plan.padsVerifiedAt) {
      // Last salvo went out and was verified — this change starts the next one.
      s.salvoPlan = { number: plan.number + 1, builtAt: nowISO() };
    } else {
      s.salvoPlan = { number: plan.number, builtAt: plan.builtAt ?? nowISO() };
    }
  });
}

export const SalvoService = {
  /**
   * Team reports in for its Final Flight Safety Review: check in if needed,
   * and fast-forward through any earlier gate steps to the FFSR gate. The
   * radio stays NR: a person marks it issued when it is actually handed over.
   */
  reportForFfsr(teamId: string): { ok: boolean; error?: string } {
    // Gate (Jim, round 3): a team can only enter the FFSR line once its IREC
    // initial flight-safety review is NOMINAL. not_started / provisional /
    // denied are all blocked — the REPORT button is disabled in the UI too,
    // this is the belt-and-suspenders enforcement.
    const status = initialSafetyStatus(store().get(), OpsService.assignmentFor(teamId));
    if (status !== 'nominal') {
      return { ok: false, error: 'initial flight-safety review must be Nominal before FFSR' };
    }
    const target = ffsrStepKey(store().get());
    if (!OpsService.assignmentFor(teamId)) OpsService.checkIn(teamId);
    const steps = OpsService.pipeline()?.steps ?? [];
    for (let i = 0; i < steps.length; i++) {
      const a = OpsService.assignmentFor(teamId);
      if (!a || a.opsStepKey === target) break;
      if (!OpsService.advance(a.id).ok) break;
    }
    const a = OpsService.assignmentFor(teamId);
    if (a) {
      patchAssignment(a.id, (x) => {
        if (x.opsStepKey !== target) x.opsStepKey = target; // no-pipeline fallback
      });
    }
    audit('salvo.reportFfsr', teamId);
    return { ok: true };
  },

  /**
   * Two-stage / hybrid: FFSR has checked with the pad manager — the team goes
   * to the prep area, which is its review "table". Going there IS starting the
   * review, so this stamps both the prep area and the review start.
   */
  approvePrepArea(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.prepAreaAt = nowISO();
      a.opsStamps = { ...(a.opsStamps ?? {}), [FFSR_START_STAMP]: nowISO() };
    });
    audit('salvo.prepArea', assignmentId);
  },

  /** Recall a sent-back two-stage/hybrid team straight to its prep-area review. */
  recallToPrep(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.ffsrFailedAt = undefined;
      a.ffsrFailNote = undefined;
      a.prepAreaAt = a.prepAreaAt ?? nowISO();
      a.opsStamps = { ...(a.opsStamps ?? {}), [FFSR_START_STAMP]: nowISO() };
    });
    audit('salvo.recallPrep', assignmentId);
  },

  /** Recall a failed solid straight back into review (no second wait in line). */
  recallToReview(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.ffsrFailedAt = undefined;
      a.ffsrFailNote = undefined;
    });
    this.startFfsr(assignmentId);
  },

  /**
   * Seat the team for its review (Waiting → In Review). Solids take a table;
   * two-stage/hybrid reviews run at the prep area (no table). Works on ANY
   * waiting team — first-come-first-served is the default order, but a
   * reviewer may start a team out of order (e.g. recall after a quick fix).
   */
  startFfsr(assignmentId: string, table?: string): void {
    patchAssignment(assignmentId, (a) => {
      a.opsStamps = { ...(a.opsStamps ?? {}), [FFSR_START_STAMP]: nowISO() };
      a.ffsrTable = table?.trim() || undefined;
    });
    audit('salvo.ffsrStart', `${assignmentId}${table ? ` @ table ${table}` : ' @ prep area'}`);
  },

  /**
   * FFSR PASSED. Solids advance into the launch queue; two-stage + hybrid
   * teams go straight ON DECK (their pad assignment follows) and never appear
   * in the Complete/queue column.
   */
  passFfsr(assignmentId: string): void {
    const s = store().get();
    const a = s.assignments.find((x) => x.id === assignmentId);
    const group = groupOf(s, a?.teamId);
    patchAssignment(assignmentId, (x) => {
      x.ffsrTable = undefined;
      x.ffsrFailedAt = undefined;
      x.ffsrFailNote = undefined;
    });
    OpsService.advance(assignmentId);
    if (group !== 'solid') {
      patchAssignment(assignmentId, (x) => {
        x.status = 'on_deck';
        x.queuePosition = undefined;
      });
      touchSalvoPlan();
    }
    audit('salvo.ffsrPass', `${assignmentId}${group !== 'solid' ? ' → on deck (prep area)' : ' → queue'}`);
  },

  /**
   * FFSR FAILED — the team leaves the review area to fix the finding. It shows
   * in a "sent back" list under Waiting; START REVIEW recalls it out of order.
   */
  failFfsr(assignmentId: string, note = 'FFSR finding'): void {
    patchAssignment(assignmentId, (a) => {
      a.ffsrFailedAt = nowISO();
      a.ffsrFailNote = note;
      a.ffsrTable = undefined;
      if (a.opsStamps) delete a.opsStamps[FFSR_START_STAMP];
    });
    audit('salvo.ffsrFail', `${assignmentId} · ${note}`);
  },

  issueRadio(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.radioIssuedAt = nowISO();
      a.radioReturnedAt = undefined;
      a.radioHistory = [...(a.radioHistory ?? []), { at: nowISO(), action: 'issued', serial: a.radioSerial }];
    });
    audit('salvo.radioIssue', assignmentId);
  },

  /** Returned: back to NR, and the serial comes off the team (it stays in the history). */
  returnRadio(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.radioReturnedAt = nowISO();
      a.radioHistory = [...(a.radioHistory ?? []), { at: nowISO(), action: 'returned', serial: a.radioSerial }];
      a.radioSerial = undefined;
    });
    audit('salvo.radioReturn', assignmentId);
  },

  /** R / NR for any team, including one that has not checked in yet. */
  toggleRadio(teamId: string): void {
    const a = ensureAssignment(teamId);
    if (a) (a.radioIssuedAt && !a.radioReturnedAt ? this.returnRadio(a.id) : this.issueRadio(a.id));
  },

  /** F / NF: transmitter frequencies given to the team. Always set by a person. */
  toggleFreqAssigned(assignmentId: string): void {
    patchAssignment(assignmentId, (a) => {
      a.freqAssignedAt = a.freqAssignedAt ? undefined : nowISO();
    });
    audit('salvo.freqAssigned', assignmentId);
  },

  /** Panel entries on the team's launch record. */
  setLaunchInfo(teamId: string, patch: Partial<Pick<LaunchAssignment, 'flightCardAltitudeFt' | 'radioSerial' | 'liveVideoStatus'>>): void {
    const a = ensureAssignment(teamId);
    if (a) patchAssignment(a.id, (x) => Object.assign(x, patch));
  },

  /** Override the recovery net (Ch 3–6); undefined restores the rotation. */
  setChannel(assignmentId: string, channel?: number): void {
    patchAssignment(assignmentId, (a) => {
      a.radioChannel = channel;
    });
    audit('salvo.channel', `${assignmentId} → ${channel ?? 'auto'}`);
  },

  /**
   * Record the IREC initial flight-safety-check outcome on the hunt list
   * (not started · nominal · provisional · denied). Creates a check-in
   * assignment if the team has none yet.
   */
  setInitialSafety(teamId: string, status: LaunchAssignment['initialSafetyStatus']): void {
    if (!OpsService.assignmentFor(teamId)) OpsService.checkIn(teamId);
    const a = OpsService.assignmentFor(teamId);
    if (a) patchAssignment(a.id, (x) => (x.initialSafetyStatus = status));
    audit('salvo.initialSafety', `${teamId} → ${status}`);
  },

  toggleLock(teamId: string): void {
    const a = ensureAssignment(teamId);
    if (a) this.setLock(a.id, !a.lockConfirmedAt);
  },

  /** Lock confirmed by radio before launch (or cleared). A marker, not a gate. */
  setLock(assignmentId: string, locked: boolean): void {
    patchAssignment(assignmentId, (a) => {
      a.lockConfirmedAt = locked ? nowISO() : undefined;
    });
    audit('salvo.lock', `${assignmentId} → ${locked ? 'CONFIRMED' : 'cleared'}`);
  },

  // -------------------------------------------------------------------------
  // On-deck salvo — hand-built by the queue manager, accepted by the pad
  // manager before the teams travel, then verified once racked.
  // -------------------------------------------------------------------------

  requestSalvo(teamId?: string): void {
    store().update((s) => {
      // The batch is everything slotted on the SOLID pads. A solid rocket on a
      // two-stage or hybrid pad is sent on its own, like the others there.
      const solidPads = new Set(s.pads.filter((p) => p.group === 'solid').map((p) => p.id));
      const requestedTeamIds = s.assignments
        .filter((a) => a.status === 'on_deck' && a.padId && (teamId ? a.teamId === teamId : solidPads.has(a.padId)))
        .map((a) => a.teamId);
      if (!requestedTeamIds.length) return;
      s.salvoPlan = { number: s.salvoPlan?.number ?? 1, requestedAt: nowISO(), requestedTeamIds };
    });
    audit('salvo.request', teamId ?? 'whole salvo');
  },

  acceptRequestedSalvo(): void {
    const plan = store().get().salvoPlan;
    if (!plan?.requestedAt || !plan.requestedTeamIds?.length) return;
    // Validate the complete handoff before moving anyone.
    const s = store().get();
    const assignments = plan.requestedTeamIds.map((id) => s.assignments.find((a) => a.teamId === id));
    const blocked = assignments.map((a) => {
      const pad = s.pads.find((p) => p.id === a?.padId);
      if (!a || a.status !== 'on_deck' || !pad) return 'a team has left the on-deck salvo';
      if (pad.outOfService) return `${pad.label} is out of service`;
      if (padIsOccupied(pad)) return `${pad.label} still holds #${s.teams.find((t) => t.id === pad.currentTeamId)?.teamNumber ?? '?'}`;
      return '';
    }).filter(Boolean);
    if (blocked.length) throw new Error(`Cannot move the salvo yet: ${blocked.join(', ')}.`);
    for (const a of assignments) this.sendToPad(a!.teamId, a!.padId!);
    store().update((st) => { st.salvoPlan = { number: plan.number + 1 }; });
    audit('salvo.acceptAndSend', `${assignments.length} teams`);
  },

  /** Slot a team into an open pad's on-deck slot (resets any acceptance). */
  slotOnDeck(teamId: string, padId: string): void {
    const s = store().get();
    const a = s.assignments.find((x) => x.teamId === teamId);
    if (!a) return;
    const pad = s.pads.find((p) => p.id === padId);
    if (!pad || pad.outOfService || s.assignments.some((x) => x.status === 'on_deck' && x.padId === padId && x.teamId !== teamId)) return;
    patchAssignment(a.id, (x) => {
      x.status = 'on_deck';
      x.padId = padId;
    });
    touchSalvoPlan();
    audit('salvo.slot', `${teamId} → ${padId}`);
  },

  /**
   * Take a team off its slot but keep it on deck (awaiting another pad). Solids
   * have no on-deck waiting group: they go back to FFSR COMPLETE.
   */
  clearSlot(teamId: string): void {
    const a = store().get().assignments.find((x) => x.teamId === teamId);
    if (!a) return;
    if (groupOf(store().get(), teamId) === 'solid') return this.deckBackToQueue(teamId);
    patchAssignment(a.id, (x) => {
      x.padId = undefined;
    });
    touchSalvoPlan();
    audit('salvo.unslot', teamId);
  },

  /** Take a team off the deck entirely, back into the launch queue. */
  deckBackToQueue(teamId: string): void {
    const s = store().get();
    const a = s.assignments.find((x) => x.teamId === teamId);
    if (!a) return;
    QueueService.add(teamId, a.rocketId);
    touchSalvoPlan();
    audit('salvo.deckToQueue', teamId);
  },

  /**
   * A two-stage or hybrid team leaves the prep area: back to FFSR IN PROGRESS,
   * where it waits under TO PREP with a RECALL button.
   */
  deckBackToPrep(teamId: string, note = 'Left the prep area'): void {
    const a = store().get().assignments.find((x) => x.teamId === teamId);
    if (!a) return;
    const gate = ffsrStepKey(store().get());
    patchAssignment(a.id, (x) => {
      x.status = 'waiting';
      x.padId = undefined;
      x.queuePosition = undefined;
      x.opsStepKey = gate;
      x.ffsrFailedAt = nowISO();
      x.ffsrFailNote = note;
      if (x.opsStamps) delete x.opsStamps[FFSR_START_STAMP];
    });
    touchSalvoPlan();
    audit('salvo.deckToPrep', teamId);
  },

  /** Pad manager accepts the built salvo — teams may travel to the pads. */
  acceptSalvo(by = 'pad manager'): void {
    store().update((s) => {
      const plan = s.salvoPlan ?? { number: 1 };
      s.salvoPlan = { ...plan, acceptedAt: nowISO(), acceptedBy: by };
    });
    audit('salvo.accept', by);
  },

  /** Queue + pad managers concur the racked pads match the board. */
  verifyPads(by = 'queue + pad managers'): void {
    store().update((s) => {
      const plan = s.salvoPlan ?? { number: 1 };
      s.salvoPlan = { ...plan, padsVerifiedAt: nowISO(), padsVerifiedBy: by };
    });
    audit('salvo.padsVerified', by);
  },

  /** Reopen the salvo for changes (drops acceptance + verification). */
  reopenSalvo(): void {
    store().update((s) => {
      const plan = s.salvoPlan ?? { number: 1 };
      s.salvoPlan = { number: plan.number, builtAt: plan.builtAt };
    });
    audit('salvo.reopen');
  },

  /**
   * Send the whole accepted solid salvo to the pads at once — each team was
   * already slotted to a specific pad, so no per-pad button is needed. Two-
   * stage / hybrid teams are NOT part of the salvo batch (they travel to their
   * pads individually), so they're skipped here.
   */
  sendSalvoToPads(): void {
    const s = store().get();
    const bound = s.assignments
      .filter((a) => a.status === 'on_deck' && s.pads.some((p) => p.id === a.padId && p.group === 'solid'))
      .map((a) => ({ teamId: a.teamId, padId: a.padId! }));
    for (const { teamId, padId } of bound) {
      const pad = store().get().pads.find((p) => p.id === padId);
      if (!pad || !padIsFree(pad)) continue;
      this.sendToPad(teamId, padId);
    }
    audit('salvo.sendSalvo', `${bound.length} solid teams → pads`);
  },

  /** Walk an on-deck team out to its pad. */
  sendToPad(teamId: string, padId: string): { ok: boolean; error?: string } {
    const s = store().get();
    const a = s.assignments.find((x) => x.teamId === teamId);
    const pad = s.pads.find((p) => p.id === padId);
    if (!a || a.status !== 'on_deck' || !pad) return { ok: false, error: 'This team is no longer on deck for that pad.' };
    if (pad.outOfService) return { ok: false, error: `${pad.label} is out of service.` };
    if (padIsOccupied(pad)) return { ok: false, error: `${pad.label} still holds #${s.teams.find((t) => t.id === pad.currentTeamId)?.teamNumber ?? '?'}. Launch it or move it first.` };
    const rocketId = a?.rocketId || s.rockets.find((r) => r.teamId === teamId)?.id || '';
    PadService.assign(padId, teamId, rocketId);
    const padStep = OpsService.pipeline()?.steps.find((st) => st.kind === 'pad');
    const after = store().get().assignments.find((x) => x.teamId === teamId);
    if (after && padStep) {
      patchAssignment(after.id, (x) => {
        x.opsStepKey = padStep.key;
        if (padStep.stampKey) x.opsStamps = { ...(x.opsStamps ?? {}), [padStep.stampKey]: nowISO() };
      });
    }
    audit('salvo.toPad', `${teamId} → ${padId}`);
    return { ok: true };
  },

  // -------------------------------------------------------------------------
  // Pad outcomes. A launch OPENS the pad immediately; everything that isn't a
  // clean launch has an explicit move (poker chips, not hard wiring).
  // -------------------------------------------------------------------------

  /** Launch — creates the flight; the pad opens for the next salvo at once. */
  launchPad(padId: string): void {
    const s = store().get();
    const pad = s.pads.find((p) => p.id === padId);
    const a = pad?.currentAssignmentId ? s.assignments.find((x) => x.id === pad.currentAssignmentId) : undefined;
    const teamId = pad?.currentTeamId;
    const pipeline = OpsService.pipeline();
    const padStep = pipeline?.steps.find((st) => st.kind === 'pad');
    if (a && padStep) {
      if (a.opsStepKey !== padStep.key) patchAssignment(a.id, (x) => (x.opsStepKey = padStep.key));
      OpsService.advance(a.id);
    } else {
      LaunchService.launchFromPad(padId);
    }
    store().update((st) => {
      // Bird away → the pad just opens (no separate "clear pad" step).
      const p = st.pads.find((x) => x.id === padId);
      if (p) {
        p.currentTeamId = undefined;
        p.currentRocketId = undefined;
        p.currentAssignmentId = undefined;
        p.status = 'open';
        p.note = undefined;
      }
      // Launch starts NO clock — the team WAITS in the pits until dispatched.
      const f = teamId
        ? st.flights
            .filter((x) => x.teamId === teamId && x.status === 'launched')
            .sort((x, y) => (y.createdAt ?? '').localeCompare(x.createdAt ?? ''))[0]
        : undefined;
      if (f) {
        f.recoveryStatus = 'pending';
        f.recoveryDispatchedAt = undefined;
        f.sectionsDispatched = {};
        f.flightCardAltitudeFt = a?.flightCardAltitudeFt;
      }
    });
    audit('salvo.launch', padId);
  },

  /** Stand down but STAY racked — the rocket keeps the pad for the next salvo. */
  standDownStay(padId: string, note = 'stood down — holding for next salvo'): void {
    PadService.setStatus(padId, 'hold');
    PadService.update(padId, { note });
    audit('salvo.standDown', `${padId} · stays on pad`);
  },

  /** A stood-down / held rocket is ready to fly again this salvo. */
  padReadyAgain(padId: string): void {
    PadService.setStatus(padId, 'ready');
    PadService.update(padId, { note: undefined });
    audit('salvo.padReady', padId);
  },

  /** Rocket didn't launch — mark the pad (and team) scrubbed for this salvo. */
  scrubPad(padId: string): void {
    PadService.setStatus(padId, 'scrubbed');
  },

  /**
   * Free the pad and send its team back: solids to FFSR COMPLETE, two-stage and
   * hybrids to the on-deck waiting group (see stageFor).
   */
  padBackToQueue(padId: string): void {
    const s = store().get();
    const pad = s.pads.find((p) => p.id === padId);
    const teamId = pad?.currentTeamId;
    const rocketId = pad?.currentRocketId;
    if (!pad || !teamId) return;
    PadService.clear(padId);
    QueueService.add(teamId, rocketId ?? '');
    const a = store().get().assignments.find((x) => x.teamId === teamId);
    const queueStep = OpsService.pipeline()?.steps.find((st) => st.kind === 'queue');
    if (a) {
      patchAssignment(a.id, (x) => {
        if (queueStep) x.opsStepKey = queueStep.key;
        x.lockConfirmedAt = undefined;
        if (groupOf(s, teamId) !== 'solid') {
          x.status = 'on_deck';
          x.queuePosition = undefined;
        }
      });
    }
    audit('salvo.requeue', `${teamId} ← ${pad.label}`);
  },

  /**
   * Scrub OUT of the salvo process: the team leaves the pad area for rework
   * and lands in the FFSR "sent back" list (recall it when the fix is ready).
   */
  padScrubToFfsr(padId: string, note = 'scrubbed at the pad — rework'): void {
    const s = store().get();
    const pad = s.pads.find((p) => p.id === padId);
    const teamId = pad?.currentTeamId;
    if (!pad || !teamId) return;
    PadService.clear(padId);
    const a = store().get().assignments.find((x) => x.teamId === teamId);
    if (a) {
      patchAssignment(a.id, (x) => {
        x.status = 'waiting';
        x.opsStepKey = ffsrStepKey(s);
        x.queuePosition = undefined;
        x.ffsrFailedAt = nowISO();
        x.ffsrFailNote = note;
        x.lockConfirmedAt = undefined;
        if (x.opsStamps) delete x.opsStamps[FFSR_START_STAMP];
      });
    }
    audit('salvo.scrubOut', `${teamId} ← ${pad.label}`);
  },

  setPadNote(padId: string, note: string): void {
    PadService.update(padId, { note: note.trim() || undefined });
    audit('salvo.padNote', `${padId} · ${note}`);
  },

  setPadOutOfService(padId: string, out: boolean): { ok: boolean; error?: string } {
    // Also clears a 'launched' status left behind by a rocket that has gone.
    const pad = store().get().pads.find((p) => p.id === padId);
    if (!pad) return { ok: false, error: 'That pad no longer exists.' };
    if (padIsOccupied(pad)) {
      const team = store().get().teams.find((t) => t.id === pad.currentTeamId);
      return { ok: false, error: `${pad.label} still holds #${team?.teamNumber ?? '?'}. Launch or move that rocket first.` };
    }
    PadService.update(padId, { outOfService: out, status: 'open', currentTeamId: undefined, currentRocketId: undefined, currentAssignmentId: undefined });
    audit('salvo.padService', `${padId} → ${out ? 'OUT OF SERVICE' : 'in service'}`);
    return { ok: true };
  },

  // -------------------------------------------------------------------------
  // Recovery — waiting in the pits vs out searching; sections tracked apart.
  // -------------------------------------------------------------------------

  /**
   * Recovery calls a crew out of the pits for one section (rocket / booster /
   * payload) — separate crews can go for separate sections, so dispatch is
   * per-section. Single-section teams just dispatch their one section.
   */
  dispatchSection(flightId: string, section: RocketSection): void {
    patchFlight(flightId, (f) => {
      f.sectionsDispatched = { ...(f.sectionsDispatched ?? {}), [section]: nowISO() };
      if (!f.recoveryStatus || f.recoveryStatus === 'pending') f.recoveryStatus = 'in_progress';
    });
    audit('salvo.dispatchSection', `${flightId} · ${section}`);
  },

  /** A section's crew came back empty — that section stays out, freqs stay hot. */
  sectionReturnedEmpty(flightId: string, section: RocketSection): void {
    patchFlight(flightId, (f) => {
      const dispatched = { ...(f.sectionsDispatched ?? {}) };
      delete dispatched[section];
      f.sectionsDispatched = dispatched;
      f.recoveryDispatchedAt = undefined;
      f.recoveryStatus = Object.keys(dispatched).length ? 'in_progress' : 'pending';
      f.sectionSearchAttempts = {
        ...(f.sectionSearchAttempts ?? {}),
        [section]: (f.sectionSearchAttempts?.[section] ?? 0) + 1,
      };
      f.searchAttempts = (f.searchAttempts ?? 0) + 1;
    });
    audit('salvo.sectionEmpty', `${flightId} · ${section}`);
  },

  /** One section (rocket / booster / payload) confirmed recovered — in hand. */
  markSectionRecovered(flightId: string, section: RocketSection): void {
    let allDone = false;
    store().update((s) => {
      const f = s.flights.find((x) => x.id === flightId);
      if (!f) return;
      f.sectionsRecovered = { ...(f.sectionsRecovered ?? {}), [section]: nowISO() };
      const dispatched = { ...(f.sectionsDispatched ?? {}) };
      delete dispatched[section];
      f.sectionsDispatched = dispatched;
      f.updatedAt = nowISO();
      const rocket = s.rockets.find((r) => r.id === f.rocketId);
      const list = recoverySections(rocket, f, isTwoStage(s.teams.find((t) => t.id === f.teamId), rocket)).map((sec) => sec.section);
      allDone = list.every((sec) => f.sectionsRecovered?.[sec]);
      for (const unit of rocket?.radios ?? []) {
        if (unit.section === section) unit.surrenderedAt = nowISO();
      }
    });
    audit('salvo.sectionRecovered', `${flightId} · ${section}`);
    if (allDone) this.markRecovered(flightId, 'recovered');
  },

  setSectionRadio(flightId: string, section: RocketSection, channel?: number, serial?: string): void {
    if (channel !== undefined && ![5, 6, 7].includes(channel)) throw new Error('Recovery channel must be 5, 6 or 7');
    const previous = store().get().flights.find((f) => f.id === flightId);
    const legacy = previous && section === 'rocket' && !previous.sectionRadios?.rocket ? store().get().assignments.find((a) => a.teamId === previous.teamId && a.radioChannel !== undefined) : undefined;
    patchFlight(flightId, (f) => {
      const old = recoveryRadio(f, store().get().assignments.find((a) => a.teamId === f.teamId), section) ?? {};
      const at = nowISO();
      const next = { ...old, channel, serial: serial ?? old.serial,
        issuedAt: channel ? at : old.issuedAt, returnedAt: channel ? undefined : at,
        history: [...(old.history ?? []), { at, action: channel ? 'issued' as const : 'returned' as const, serial: serial ?? old.serial, channel }] };
      f.sectionRadios = { ...f.sectionRadios, [section]: next };
    });
    if (legacy && channel === undefined) this.returnRadio(legacy.id);
    audit('salvo.sectionRadio', `${flightId}/${section} → ${channel ?? 'NR'}`);
  },

  completeSectionPostFlight(flightId: string, section: RocketSection): void {
    const f = store().get().flights.find((x) => x.id === flightId);
    const rocket = store().get().rockets.find((r) => r.id === f?.rocketId);
    if (!f || !recoverySections(rocket, f, isTwoStage(store().get().teams.find((t) => t.id === f.teamId), rocket)).some((x) => x.section === section && x.state === 'in_hand')) return;
    const radio = recoveryRadio(f, store().get().assignments.find((a) => a.teamId === f.teamId), section);
    if (radio?.channel && !radio.returnedAt) throw new Error('Return this section’s radio before post-flight completion');
    patchFlight(flightId, (x) => { x.sectionsPostFlight = { ...x.sectionsPostFlight, [section]: nowISO() }; });
    audit('salvo.sectionPostFlight', `${flightId}/${section}`);
  },

  /** Resolve recovery: the team comes off the recovery nets. */
  markRecovered(flightId: string, outcome: 'recovered' | 'not_recovered' = 'recovered'): void {
    LaunchService.update(flightId, {
      recoveryStatus: outcome,
      status: outcome === 'recovered' ? 'recovered' : 'failed',
    });
    const s = store().get();
    const f = s.flights.find((x) => x.id === flightId);
    const a = f ? s.assignments.find((x) => x.teamId === f.teamId) : undefined;
    const recStep = OpsService.pipeline()?.steps.find((st) => st.kind === 'recovery');
    if (a) {
      patchAssignment(a.id, (x) => {
        if (recStep) {
          x.opsStepKey = recStep.key;
          if (recStep.stampKey) x.opsStamps = { ...(x.opsStamps ?? {}), [recStep.stampKey]: nowISO() };
        }
      });
    }
    audit('salvo.recovered', `${flightId} · ${outcome}`);
  },

  /** A not-recovered bird gets another search party (maybe another day). */
  resumeSearch(flightId: string): void {
    patchFlight(flightId, (f) => {
      f.status = 'launched';
      f.recoveryStatus = 'in_progress';
      f.recoveryDispatchedAt = nowISO();
    });
    audit('salvo.resumeSearch', flightId);
  },

  /** Post-flight inspection done — the team is finished for the day. */
  completePostFlight(flightId: string): void {
    LaunchService.update(flightId, { status: 'complete' });
    const s = store().get();
    const f = s.flights.find((x) => x.id === flightId);
    const a = f ? s.assignments.find((x) => x.teamId === f.teamId) : undefined;
    if (a) {
      patchAssignment(a.id, (x) => {
        x.status = 'complete';
      });
    }
    audit('salvo.postFlight', flightId);
  },
};
