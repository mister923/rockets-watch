import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EventState, RocketSection } from '../../eventData/types';
import {
  FFSR_TABLE_COUNT,
  RECOVERY_CHANNELS,
  SALVO_STAGES,
  SALVO_STAGE_GLYPHS,
  SALVO_STAGE_LABELS,
  initialSafetyDone,
  salvoBoard,
  type SalvoEntry,
  type SalvoStage,
} from '../../eventData/salvo';
import { SalvoService } from '../../eventData/salvoService';
import { FreqService } from '../../eventData/freqService';
import { QueueService } from '../../eventData/services';
import { SECTION_LABELS } from '../../eventData/frequencyPlan';
import '../../styles/salvo.css';

/**
 * The launch-day salvo board: every team in one of nine stages, left to right —
 * not-yet-reported → FFSR (waiting / in review / complete) → on-deck salvo →
 * pads → launched → recovered → post-flight complete. One glance answers "who
 * is where". Fully actionable: the buttons drive the same ops pipeline the
 * OPS / PADS / QUEUE tabs use.
 *
 * Shaped by stakeholder feedback (July 2026): hand-built salvos with an
 * accept/verify handshake, pass/fail FFSR with out-of-order recall, prep-area
 * flow for two-stage + hybrid, no recovery clock, waiting-vs-out recovery
 * split, and no per-card frequency clutter (that lives on /freq). Stage color
 * is never the only signal — counts, glyphs and text carry the meaning too.
 */

const STAGE_HINTS: Record<SalvoStage, string> = {
  registered: 'yet to report for FFSR',
  ffsr_ready: 'first-come, first-served · start any team out of order',
  ffsr_in: 'pass / fail at the tables',
  ffsr_complete: 'launch queue · feeds the salvo build',
  on_deck: 'hand-built · accept before travel',
  on_pad: '✕ = pad out of service',
  launched: 'no clock — waiting vs out on recovery',
  recovered: 'surrender freqs · turn in radio',
  complete: 'done for the day',
};

const minsSince = (iso: string | undefined, now: number): number =>
  iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) : 0;

function TeamCard({ e, row, meta, actions }: { e: SalvoEntry; row?: boolean; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`sv-card ${row ? 'row' : ''} sv-stage-${e.stage}`}>
      <div className="sv-card-top">
        <span className="sv-num">#{e.team.teamNumber}</span>
        <span className="sv-name" title={`${e.team.teamName} · ${e.team.universityName}`}>
          {e.team.teamName}
        </span>
      </div>
      {meta && <div className="sv-meta">{meta}</div>}
      {actions && <div className="sv-actions">{actions}</div>}
    </div>
  );
}

function Column({
  stage,
  count,
  kicker,
  hint,
  wide,
  children,
}: {
  stage: SalvoStage;
  count: number;
  kicker?: string;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`sv-col ${wide ? 'wide' : ''}`}>
      <header className={`sv-colhead sv-stage-${stage}`}>
        {kicker && <div className="sv-kicker">{kicker}</div>}
        <div className="sv-coltitle">
          <h4>{SALVO_STAGE_LABELS[stage]}</h4>
          <span className="sv-count">{count}</span>
        </div>
        <div className="sv-colhint">{hint ?? STAGE_HINTS[stage]}</div>
      </header>
      {children}
    </section>
  );
}

const Empty = ({ label = 'none' }: { label?: string }) => <div className="sv-empty">{label}</div>;

const SubHead = ({ children }: { children: ReactNode }) => <div className="sv-subhead">{children}</div>;

export function SalvoBoard({ state }: { state: EventState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);

  const board = useMemo(() => salvoBoard(state), [state]);
  const { columns, counts, salvoPlan } = board;

  const occupiedPads = board.padBanks.flatMap((b) => b.pads.filter((p) => p.entry));
  const oosCount = state.pads.filter((p) => p.outOfService).length;
  const tablesInUse = FFSR_TABLE_COUNT - board.ffsrTablesFree.length;

  // FFSR waiting sub-lists: prep-area (two-stage/hybrid), main FCFS line, sent-back.
  const readyPrep = columns.ffsr_ready.filter((e) => e.prepArea && !e.ffsrFailed);
  const readyLine = columns.ffsr_ready.filter((e) => !e.prepArea && !e.ffsrFailed);
  const readySentBack = columns.ffsr_ready.filter((e) => e.ffsrFailed);

  // Launched sub-lists: waiting in the pits vs out on recovery. An
  // assignment can carry status 'launched' with no matching Flight record
  // (e.g. hand-edited via the QUEUE tab's raw status dropdown) — surface
  // those separately instead of crashing on the missing flight fields.
  const launchedWaiting = columns.launched.filter((e) => e.flight && !e.flight.recoveryDispatchedAt);
  const launchedOut = columns.launched.filter((e) => e.flight && !!e.flight.recoveryDispatchedAt);
  const launchedNoFlight = columns.launched.filter((e) => !e.flight);

  // Comms turn-in laggards: teams past recovery still holding a radio.
  const radiosOut = [...columns.recovered, ...columns.complete].filter(
    (e) => e.assignment?.radioIssuedAt && !e.assignment.radioReturnedAt,
  ).length;

  const salvoStatus = salvoPlan.padsVerifiedAt
    ? 'PADS VERIFIED'
    : salvoPlan.acceptedAt
      ? 'ACCEPTED'
      : 'BUILDING';

  const queuedOfGroup = (group: SalvoEntry['group']) => columns.ffsr_complete.filter((e) => e.group === group);

  const sectionsFor = (e: SalvoEntry): RocketSection[] => [
    ...new Set((e.rocket?.radios ?? []).map((u) => u.section)),
  ];

  const tileSub = (st: SalvoStage): string => {
    switch (st) {
      case 'ffsr_ready':
        return readySentBack.length ? `${readySentBack.length} sent back for fixes` : 'first-come, first-served';
      case 'ffsr_in':
        return `${tablesInUse} of ${FFSR_TABLE_COUNT} tables in use`;
      case 'on_deck':
        return `salvo ${salvoPlan.number} · ${salvoStatus.toLowerCase()}`;
      case 'launched':
        return `${launchedWaiting.length} waiting · ${launchedOut.length} out${launchedNoFlight.length ? ` · ${launchedNoFlight.length} need reconcile` : ''}`;
      case 'recovered':
        return `${radiosOut} radio${radiosOut === 1 ? '' : 's'} to collect`;
      default:
        return STAGE_HINTS[st];
    }
  };

  return (
    <div className="salvo-wrap">
      {/* ---- at-a-glance counts ---- */}
      <div className="sv-summary">
        {SALVO_STAGES.map((st) => (
          <div key={st} className={`sv-tile sv-staged sv-stage-${st}`}>
            <b>{st === 'on_pad' ? occupiedPads.length : counts[st]}</b>
            <span className="sv-tile-label">{SALVO_STAGE_LABELS[st]}</span>
            <span className="sv-tile-sub">{tileSub(st)}</span>
          </div>
        ))}
      </div>

      {/* ---- full-field roster (glyphs carry the stage, never color alone) ---- */}
      <details className="in-card" open>
        <summary>
          <h3 style={{ margin: 0 }}>Full Field at a Glance</h3>
          <span className="in-muted">{board.entries.length} teams</span>
        </summary>
        <div className="sv-legend">
          {SALVO_STAGES.map((st) => (
            <span key={st}>
              <i className={`sv-stage-${st}`} data-glyph={SALVO_STAGE_GLYPHS[st]} />
              {SALVO_STAGE_LABELS[st]}
            </span>
          ))}
        </div>
        <div className="sv-roster">
          {board.entries.map((e) => (
            <span
              key={e.team.id}
              className={`sv-dot sv-stage-${e.stage}`}
              data-glyph={SALVO_STAGE_GLYPHS[e.stage]}
              title={`#${e.team.teamNumber} ${e.team.teamName} — ${SALVO_STAGE_LABELS[e.stage]}${e.channel ? ` · CH ${e.channel}` : ''}`}
            >
              {e.team.teamNumber}
            </span>
          ))}
        </div>
      </details>

      {/* ---- the nine-stage board ---- */}
      <div className="salvo-board">
        {/* 1 · Not yet reported */}
        <Column stage="registered" count={counts.registered} kicker="REPORT-IN"
          hint={`${counts.registered} still to hear from — go find them`}>
          {columns.registered.length === 0 && <Empty label="everyone has reported" />}
          {columns.registered.map((e) => {
            const safetyDone = initialSafetyDone(state, e.assignment);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                row
                meta={
                  safetyDone ? (
                    <span className="sv-chip ok" title="Initial flight safety check passed">SAFETY ✓</span>
                  ) : (
                    <span className="sv-chip warn" title="Initial flight safety check still owed (not everyone completes it at the convention center)">
                      SAFETY DUE
                    </span>
                  )
                }
                actions={
                  <button className="sv-btn primary" onClick={() => SalvoService.reportForFfsr(e.team.id)}>
                    REPORT
                  </button>
                }
              />
            );
          })}
        </Column>

        {/* 2 · FFSR waiting — FCFS line + prep-area + sent-back */}
        <Column stage="ffsr_ready" count={counts.ffsr_ready} kicker="FINAL FLIGHT SAFETY REVIEW">
          {counts.ffsr_ready === 0 && <Empty />}
          {readyLine.map((e, i) => {
            const a = e.assignment!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                row
                meta={<span>{i + 1} · waiting {minsSince(a.opsStamps?.finalSafetyAt ?? a.updatedAt, now)}m</span>}
                actions={
                  <button
                    className="sv-btn ok"
                    title={board.ffsrTablesFree.length ? `Start at table ${board.ffsrTablesFree[0]}` : 'All tables busy'}
                    onClick={() => SalvoService.startFfsr(a.id, board.ffsrTablesFree[0])}
                  >
                    START
                  </button>
                }
              />
            );
          })}
          {readyPrep.length > 0 && (
            <>
              <SubHead>Two-stage & hybrid · prep area</SubHead>
              {readyPrep.map((e) => {
                const a = e.assignment!;
                return (
                  <TeamCard
                    key={e.team.id}
                    e={e}
                    meta={
                      <>
                        <span className="sv-chip">{e.group === 'multistage' ? '2-STAGE' : 'HYBRID'}</span>
                        {a.prepAreaAt ? (
                          <span className="sv-chip ok" title="Pad manager confirmed — team is at the prep area">AT PREP AREA</span>
                        ) : (
                          <span>awaiting pad-manager OK</span>
                        )}
                      </>
                    }
                    actions={
                      a.prepAreaAt ? (
                        <button className="sv-btn ok" onClick={() => SalvoService.startFfsr(a.id)}>
                          START REVIEW @ PREP
                        </button>
                      ) : (
                        <button className="sv-btn" onClick={() => SalvoService.approvePrepArea(a.id)}>
                          PAD MGR OK → PREP
                        </button>
                      )
                    }
                  />
                );
              })}
            </>
          )}
          {readySentBack.length > 0 && (
            <>
              <SubHead>Sent back — recall when ready</SubHead>
              {readySentBack.map((e) => {
                const a = e.assignment!;
                return (
                  <TeamCard
                    key={e.team.id}
                    e={e}
                    meta={
                      <>
                        <span className="sv-chip danger" title={a.ffsrFailNote}>FAILED</span>
                        <span title={a.ffsrFailNote}>{a.ffsrFailNote}</span>
                      </>
                    }
                    actions={
                      <button
                        className="sv-btn warn"
                        title="Recall out of order — quick fixes don't rejoin the back of the line"
                        onClick={() => SalvoService.startFfsr(a.id, e.prepArea ? undefined : board.ffsrTablesFree[0])}
                      >
                        RECALL → REVIEW
                      </button>
                    }
                  />
                );
              })}
            </>
          )}
        </Column>

        {/* 3 · FFSR in review — pass / fail */}
        <Column stage="ffsr_in" count={counts.ffsr_in} kicker="FINAL FLIGHT SAFETY REVIEW"
          hint={`${tablesInUse} of ${FFSR_TABLE_COUNT} tables in use · pass or fail, no holds`}>
          {columns.ffsr_in.length === 0 && <Empty />}
          {columns.ffsr_in.map((e) => {
            const a = e.assignment!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    {e.prepArea ? (
                      <span className="sv-chip gold">PREP AREA</span>
                    ) : (
                      a.ffsrTable && <span className="sv-chip gold">TABLE {a.ffsrTable}</span>
                    )}
                    <span>in review {minsSince(a.opsStamps?.ffsrStartAt, now)}m</span>
                    {a.ffsrFailedAt && <span className="sv-chip warn" title={a.ffsrFailNote}>RE-REVIEW</span>}
                  </>
                }
                actions={
                  <>
                    <button className="sv-btn ok" onClick={() => SalvoService.passFfsr(a.id)}>
                      PASS {e.prepArea ? '→ ON DECK' : '→ QUEUE'}
                    </button>
                    <button
                      className="sv-btn danger"
                      title="Fail — the team leaves the FFSR area to fix the finding"
                      onClick={() => {
                        const note = window.prompt('Finding? (the team leaves the FFSR area to fix it)', '');
                        if (note !== null) SalvoService.failFfsr(a.id, note || 'FFSR finding');
                      }}
                    >
                      FAIL
                    </button>
                  </>
                }
              />
            );
          })}
        </Column>

        {/* 4 · FFSR complete / launch queue */}
        <Column stage="ffsr_complete" count={counts.ffsr_complete} kicker="FINAL FLIGHT SAFETY REVIEW"
          hint="passed — waiting for the queue manager to build the salvo">
          {columns.ffsr_complete.length === 0 && <Empty />}
          {columns.ffsr_complete.map((e, i) => (
            <TeamCard
              key={e.team.id}
              e={e}
              row
              meta={
                <>
                  <span className="sv-chip">Q{i + 1}</span>
                  <span>{e.group === 'multistage' ? 'two-stage' : e.group}</span>
                </>
              }
            />
          ))}
        </Column>

        {/* 5 · On-deck salvo — hand-built, accepted, verified */}
        <Column stage="on_deck" count={counts.on_deck} kicker={`NEXT SALVO — HAND-BUILT`} wide
          hint="queue manager slots each team · pad manager accepts before travel">
          <div className={`sv-plan sv-plan-${salvoStatus.toLowerCase().replace(/ /g, '-')}`}>
            <div className="sv-plan-title">
              SALVO {salvoPlan.number} — {salvoStatus}
            </div>
            <div className="sv-plan-sub">
              {salvoPlan.padsVerifiedAt
                ? `pads confirmed ${new Date(salvoPlan.padsVerifiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · next change starts salvo ${salvoPlan.number + 1}`
                : salvoPlan.acceptedAt
                  ? `accepted by ${salvoPlan.acceptedBy} · teams may travel — verify once racked`
                  : 'any change to the deck resets acceptance'}
            </div>
            <div className="sv-actions">
              {!salvoPlan.acceptedAt && (
                <button className="sv-btn primary" disabled={counts.on_deck === 0}
                  title="Pad manager signs off the built salvo before teams travel"
                  onClick={() => SalvoService.acceptSalvo()}>
                  PAD MGR: ACCEPT SALVO
                </button>
              )}
              {salvoPlan.acceptedAt && !salvoPlan.padsVerifiedAt && (
                <>
                  <button className="sv-btn ok" title="Queue + pad managers agree the racked pads match this board"
                    onClick={() => SalvoService.verifyPads()}>
                    PADS MATCH ✓
                  </button>
                  <button className="sv-btn" onClick={() => SalvoService.reopenSalvo()}>REOPEN</button>
                </>
              )}
            </div>
          </div>
          {board.onDeckBanks.map((bank) => (
            <div className="sv-bank" key={bank.key}>
              <div className="sv-bankhead">
                {bank.title} <em>{bank.slots.filter((s) => s.entry).length}/{bank.slots.length} slotted</em>
              </div>
              {bank.slots.length === 0 && <Empty label="no open pads" />}
              {bank.slots.map(({ pad, entry }) =>
                entry ? (
                  <div className="sv-slot" key={pad.id}>
                    <span className="sv-slot-pad">{pad.label}</span>
                    <TeamCard
                      e={entry}
                      row
                      actions={
                        <>
                          <button
                            className="sv-btn primary"
                            title={salvoPlan.acceptedAt ? `Send to ${pad.label}` : 'Salvo not accepted yet — pad manager sign-off pending'}
                            onClick={() => SalvoService.sendToPad(entry.team.id, pad.id)}
                          >
                            {salvoPlan.acceptedAt ? `SEND TO ${pad.label}` : `SEND (unaccepted)`}
                          </button>
                          <button className="sv-btn" title="Take off this slot (stays on deck)"
                            onClick={() => SalvoService.clearSlot(entry.team.id)}>
                            ↩
                          </button>
                        </>
                      }
                    />
                  </div>
                ) : (
                  <div className="sv-slot" key={pad.id}>
                    <span className="sv-slot-pad">{pad.label}</span>
                    <select
                      className="sv-select grow"
                      aria-label={`Slot a team on ${pad.label}`}
                      value=""
                      onChange={(ev) => {
                        if (ev.target.value) SalvoService.slotOnDeck(ev.target.value, pad.id);
                      }}
                    >
                      <option value="">＋ slot a team…</option>
                      {queuedOfGroup(bank.group).map((e, i) => (
                        <option key={e.team.id} value={e.team.id}>
                          Q{i + 1} · #{e.team.teamNumber} {e.team.teamName}
                        </option>
                      ))}
                      {bank.unslotted.map((e) => (
                        <option key={e.team.id} value={e.team.id}>
                          on deck · #{e.team.teamNumber} {e.team.teamName}
                        </option>
                      ))}
                    </select>
                  </div>
                ),
              )}
              {bank.unslotted.length > 0 && (
                <>
                  <SubHead>On deck, no slot yet</SubHead>
                  {bank.unslotted.map((e) => (
                    <TeamCard
                      key={e.team.id}
                      e={e}
                      row
                      meta={e.prepArea || e.group !== 'solid' ? <span className="sv-chip">{e.group === 'multistage' ? '2-STAGE' : 'HYBRID'}</span> : undefined}
                      actions={
                        <button className="sv-btn" title="Back to the launch queue" onClick={() => SalvoService.deckBackToQueue(e.team.id)}>
                          ↩ QUEUE
                        </button>
                      }
                    />
                  ))}
                </>
              )}
            </div>
          ))}
        </Column>

        {/* 6 · Salvo on the pads */}
        <Column stage="on_pad" count={occupiedPads.length} kicker="LIVE RANGE" wide
          hint={`${occupiedPads.length} pads loaded${oosCount ? ` · ${oosCount} out of service` : ''} · launch opens the pad`}>
          {board.padBanks.map((bank) => (
            <div className="sv-bank" key={bank.key}>
              <div className="sv-bankhead">{bank.title}</div>
              <div className="sv-padgrid">
                {bank.pads.map(({ pad, entry }) => {
                  const toggleable = !pad.currentTeamId && (pad.status === 'open' || pad.outOfService);
                  const cls = pad.outOfService ? 'oos' : `p-${pad.status}`;
                  const title = pad.outOfService
                    ? `${pad.label} — OUT OF SERVICE${pad.note ? ` (${pad.note})` : ''} — click to restore`
                    : entry
                      ? `${pad.label} — #${entry.team.teamNumber} ${entry.team.teamName} (${pad.status})`
                      : `${pad.label} — open (click to mark out of service)`;
                  return toggleable ? (
                    <button
                      key={pad.id}
                      className={`sv-pad togglable ${cls}`}
                      title={title}
                      onClick={() => SalvoService.setPadOutOfService(pad.id, !pad.outOfService)}
                    >
                      <span className="sv-pad-label">{pad.label}</span>
                      <span className="sv-pad-team">{pad.outOfService ? '✕' : '·'}</span>
                    </button>
                  ) : (
                    <div key={pad.id} className={`sv-pad ${cls}`} title={title}>
                      <span className="sv-pad-label">{pad.label}</span>
                      <span className="sv-pad-team">{entry ? `#${entry.team.teamNumber}` : '·'}</span>
                    </div>
                  );
                })}
              </div>
              {bank.pads
                .filter((p) => p.entry)
                .map(({ pad, entry }) => {
                  const a = entry!.assignment!;
                  const scrubbed = pad.status === 'scrubbed' || a.status === 'scrubbed';
                  const stoodDown = pad.status === 'hold';
                  return (
                    <TeamCard
                      key={pad.id}
                      e={entry!}
                      meta={
                        <>
                          <span className="sv-chip gold">{pad.label}</span>
                          {scrubbed ? (
                            <span className="sv-chip danger">DID NOT LAUNCH</span>
                          ) : stoodDown ? (
                            <span className="sv-chip warn">STOOD DOWN — HOLDS PAD</span>
                          ) : (
                            <span className="sv-chip">{pad.status.toUpperCase()}</span>
                          )}
                          {pad.note && <span title={pad.note}>{pad.note}</span>}
                        </>
                      }
                      actions={
                        scrubbed ? (
                          <>
                            <button className="sv-btn warn" onClick={() => SalvoService.padBackToQueue(pad.id)}>
                              ↩ QUEUE
                            </button>
                            <button className="sv-btn danger" title="Leaves the process for rework — lands in the FFSR sent-back list"
                              onClick={() => SalvoService.padScrubToFfsr(pad.id)}>
                              SCRUB OUT
                            </button>
                          </>
                        ) : stoodDown ? (
                          <>
                            <button className="sv-btn ok" onClick={() => SalvoService.padReadyAgain(pad.id)}>READY AGAIN</button>
                            <button className="sv-btn warn" onClick={() => SalvoService.padBackToQueue(pad.id)}>↩ QUEUE</button>
                            <button className="sv-btn danger" title="Leaves the process for rework — lands in the FFSR sent-back list"
                              onClick={() => SalvoService.padScrubToFfsr(pad.id)}>
                              SCRUB OUT
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="sv-btn primary" title="Bird away — the pad opens for the next salvo"
                              onClick={() => SalvoService.launchPad(pad.id)}>
                              LAUNCH
                            </button>
                            <button className="sv-btn warn" title="Stand down but keep the pad for the next salvo (e.g. igniter swap)"
                              onClick={() => SalvoService.standDownStay(pad.id)}>
                              STAND DOWN
                            </button>
                            <button className="sv-btn" title="Stand down — rocket returns to the launch queue"
                              onClick={() => SalvoService.padBackToQueue(pad.id)}>
                              ↩ QUEUE
                            </button>
                            <button className="sv-btn danger" title="Catastrophic failure on the pad — flight recorded, pad out of service"
                              onClick={() => {
                                if (window.confirm(`CATO on ${pad.label}? Records the flight and takes the pad out of service.`))
                                  SalvoService.catoPad(pad.id);
                              }}>
                              CATO
                            </button>
                            <button className="sv-btn" title="Pad note (wind hold, igniter check…)"
                              onClick={() => {
                                const note = window.prompt('Pad note', pad.note ?? '');
                                if (note !== null) SalvoService.setPadNote(pad.id, note);
                              }}>
                              NOTE
                            </button>
                          </>
                        )
                      }
                    />
                  );
                })}
            </div>
          ))}
        </Column>

        {/* 7 · Launched — waiting in the pits vs out on recovery */}
        <Column stage="launched" count={counts.launched} kicker="RECOVERY"
          hint={`${launchedWaiting.length} waiting in the pits · ${launchedOut.length} out — no clock runs${launchedNoFlight.length ? ` · ${launchedNoFlight.length} need reconcile` : ''}`}>
          {columns.launched.length === 0 && <Empty label="nothing in the air" />}
          {launchedWaiting.length > 0 && <SubHead>Waiting in the pits · radios on</SubHead>}
          {launchedWaiting.map((e) => {
            const a = e.assignment;
            const f = e.flight!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    <span>launched {minsSince(f.launchTime ?? f.createdAt, now)}m ago</span>
                    {!!f.searchAttempts && (
                      <span className="sv-chip warn" title="Earlier search came back empty — freqs still active">
                        {f.searchAttempts}× SEARCHED — NOT FOUND
                      </span>
                    )}
                  </>
                }
                actions={
                  <>
                    {a && (
                      <select
                        className="sv-select"
                        aria-label="Recovery channel"
                        value={a.radioChannel ?? ''}
                        onChange={(ev) =>
                          SalvoService.setChannel(a.id, ev.target.value ? Number(ev.target.value) : undefined)
                        }
                      >
                        <option value="">CH {e.channel} (auto)</option>
                        {RECOVERY_CHANNELS.map((c) => (
                          <option key={c} value={c}>CH {c}</option>
                        ))}
                      </select>
                    )}
                    <button className="sv-btn primary" title="Call the team out of the pits to recover"
                      onClick={() => SalvoService.dispatchRecovery(f.id)}>
                      DISPATCH
                    </button>
                  </>
                }
              />
            );
          })}
          {launchedOut.length > 0 && <SubHead>Out on recovery</SubHead>}
          {launchedOut.map((e) => {
            const f = e.flight!;
            const sections = sectionsFor(e);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    <span>out {minsSince(f.recoveryDispatchedAt, now)}m</span>
                    {sections.length > 1 &&
                      sections.map((sec) =>
                        f.sectionsRecovered?.[sec] ? (
                          <span key={sec} className="sv-chip ok">{SECTION_LABELS[sec]} ✓</span>
                        ) : (
                          <button
                            key={sec}
                            className="sv-btn"
                            title={`${SECTION_LABELS[sec]} found — each section is recovered + surrendered separately`}
                            onClick={() => SalvoService.markSectionRecovered(f.id, sec)}
                          >
                            {SECTION_LABELS[sec].toUpperCase()} ✓
                          </button>
                        ),
                      )}
                  </>
                }
                actions={
                  <>
                    <button className="sv-btn ok" onClick={() => SalvoService.markRecovered(f.id, 'recovered')}>
                      RECOVERED
                    </button>
                    <button className="sv-btn warn" title="Came back without the rocket — back to waiting, freqs stay active"
                      onClick={() => SalvoService.returnedEmpty(f.id)}>
                      BACK EMPTY
                    </button>
                    <button className="sv-btn danger" title="Give up for now — bird stays out, freqs stay active"
                      onClick={() => SalvoService.markRecovered(f.id, 'not_recovered')}>
                      NOT FOUND
                    </button>
                  </>
                }
              />
            );
          })}
          {launchedNoFlight.length > 0 && <SubHead>Flight record missing — reconcile</SubHead>}
          {launchedNoFlight.map((e) => (
            <TeamCard
              key={e.team.id}
              e={e}
              row
              meta={<span className="sv-chip danger" title="Assignment says launched but no flight record exists">NO FLIGHT RECORD</span>}
              actions={
                <button
                  className="sv-btn warn"
                  title="Send back to the launch queue to reconcile"
                  onClick={() => QueueService.add(e.team.id, e.assignment?.rocketId ?? e.rocket?.id ?? '')}
                >
                  ↩ QUEUE
                </button>
              }
            />
          ))}
        </Column>

        {/* 8 · Recovered — comms turn-in */}
        <Column stage="recovered" count={counts.recovered} kicker="COMMS TURN-IN">
          {columns.recovered.length === 0 && <Empty />}
          {columns.recovered.map((e) => {
            const a = e.assignment;
            const f = e.flight;
            const notRecovered = f?.recoveryStatus === 'not_recovered' || f?.recoveryStatus === 'failed';
            const activeUnits = (e.rocket?.radios ?? []).filter(
              (u) => (u.assignedSlotId || u.assignedMhz) && !u.surrenderedAt,
            );
            const surrenderedCount = (e.rocket?.radios ?? []).filter(
              (u) => (u.assignedSlotId || u.assignedMhz) && u.surrenderedAt,
            ).length;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    {notRecovered && (
                      <span className="sv-chip danger" title="Bird still out — radios presumably transmitting, freqs stay assigned">
                        NOT RECOVERED · FREQS HOT
                      </span>
                    )}
                    {activeUnits.map((u) => (
                      <span key={u.id} className="sv-chip warn" title={`${u.model ?? u.kind} · ${SECTION_LABELS[u.section]}`}>
                        {SECTION_LABELS[u.section]} {u.assignedMhz ? `${u.assignedMhz}` : u.assignedSlotId?.toUpperCase()}
                      </span>
                    ))}
                    {surrenderedCount > 0 && activeUnits.length === 0 && <span className="sv-chip struck">FREQS SURRENDERED</span>}
                    {a?.radioIssuedAt && (
                      <span className={`sv-chip ${a.radioReturnedAt ? 'struck' : 'warn'}`}>RADIO</span>
                    )}
                  </>
                }
                actions={
                  <>
                    {activeUnits.length > 0 && !notRecovered && (
                      <button className="sv-btn"
                        title="All sections in hand — surrender every assigned frequency"
                        onClick={() => activeUnits.forEach((u) => FreqService.surrenderUnit(e.rocket!.id, u.id))}>
                        SURRENDER FREQS
                      </button>
                    )}
                    {notRecovered && f && (
                      <button className="sv-btn warn" title="Another search party goes out — maybe another day"
                        onClick={() => SalvoService.resumeSearch(f.id)}>
                        SEARCH AGAIN
                      </button>
                    )}
                    {a?.radioIssuedAt && !a.radioReturnedAt && (
                      <button className="sv-btn" onClick={() => SalvoService.returnRadio(a.id)}>RADIO IN</button>
                    )}
                    {f && !notRecovered && (
                      <button className="sv-btn primary" onClick={() => SalvoService.completePostFlight(f.id)}>
                        POST-FLIGHT ✓
                      </button>
                    )}
                  </>
                }
              />
            );
          })}
        </Column>

        {/* 9 · Post-flight complete */}
        <Column stage="complete" count={counts.complete} kicker="DONE">
          {columns.complete.length === 0 && <Empty />}
          <div className="sv-done-grid">
            {columns.complete.map((e) => {
              const radioOut = e.assignment?.radioIssuedAt && !e.assignment.radioReturnedAt;
              return (
                <span
                  key={e.team.id}
                  className={`sv-dot sv-stage-${radioOut ? 'launched' : 'complete'}`}
                  data-glyph={radioOut ? '!' : '✓'}
                  title={`#${e.team.teamNumber} ${e.team.teamName}${radioOut ? ' — RADIO NOT RETURNED' : ' — complete'}`}
                >
                  {e.team.teamNumber}
                </span>
              );
            })}
          </div>
          {columns.complete.some((e) => e.assignment?.radioIssuedAt && !e.assignment.radioReturnedAt) && (
            <div className="sv-empty">! = radio not returned</div>
          )}
        </Column>
      </div>
    </div>
  );
}

export function SalvoTab({ state }: { state: EventState }) {
  return <SalvoBoard state={state} />;
}
