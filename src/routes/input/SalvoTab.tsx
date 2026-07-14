import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EventState } from '../../eventData/types';
import {
  FFSR_TABLE_COUNT,
  INITIAL_SAFETY_LABELS,
  INITIAL_SAFETY_ORDER,
  RECOVERY_CHANNELS,
  SALVO_STAGES,
  SALVO_STAGE_GLYPHS,
  SALVO_STAGE_LABELS,
  initialSafetyStatus,
  recoverySections,
  salvoBoard,
  type InitialSafetyStatus,
  type SalvoEntry,
  type SalvoStage,
} from '../../eventData/salvo';
import { SalvoService } from '../../eventData/salvoService';
import { FreqService } from '../../eventData/freqService';
import { QueueService } from '../../eventData/services';
import { SECTION_LABELS, txLabel } from '../../eventData/frequencyPlan';
import '../../styles/salvo.css';

/**
 * The launch-day salvo board: every team in one of nine stages, left to right —
 * not-yet-reported → FFSR (waiting / in review / complete) → on-deck salvo →
 * pads → launched → recovered → post-flight complete. One glance answers "who
 * is where". Fully actionable: the buttons drive the same ops pipeline the
 * OPS / PADS / QUEUE tabs use.
 *
 * Shaped by two rounds of stakeholder feedback (July 2026): hand-built salvos
 * with an accept/verify handshake, pass/fail FFSR with out-of-order recall, a
 * prep-area path where two-stage & hybrid teams review "at a table" (never the
 * FFSR waiting line), the IREC four-state initial-safety indicator, transmitter
 * numbers (not frequencies) through the process, per-section recovery split
 * into an out-on-recovery monitor and a turn-in screen, confirmed-lock on the
 * pads, and no per-card frequency clutter (that lives on /freq). Stage color is
 * never the only signal — counts, glyphs and text carry the meaning too.
 */

const STAGE_HINTS: Record<SalvoStage, string> = {
  registered: 'yet to report for FFSR',
  ffsr_ready: 'first-come, first-served · start any team out of order',
  ffsr_in: 'tables (solids) + prep area (two-stage / hybrid)',
  ffsr_complete: 'launch queue · feeds the salvo build',
  on_deck: 'hand-built · accept before travel',
  on_pad: 'loaded & fallen back — clear to launch',
  launched: 'out on recovery — elapsed time & net, per section',
  recovered: 'turn-in — surrender freqs · radio in',
  complete: 'done for the day',
};

const minsSince = (iso: string | undefined, now: number): number =>
  iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) : 0;

function TeamCard({
  e,
  row,
  meta,
  actions,
  draggable,
  onDragStart,
  onDragEnd,
}: {
  e: SalvoEntry;
  row?: boolean;
  meta?: ReactNode;
  actions?: ReactNode;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}) {
  return (
    <div
      className={`sv-card ${row ? 'row' : ''} sv-stage-${e.stage} ${draggable ? 'grab' : ''}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={draggable ? `Drag #${e.team.teamNumber} ${e.team.teamName} onto a pad slot` : undefined}
    >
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

const groupLabel = (g: SalvoEntry['group']) => (g === 'multistage' ? '2-STAGE' : g === 'hybrid' ? 'HYBRID' : 'SOLID');

/** 33cm footprint of a team's declared radios — drives the queue manager's
 * pick when spectrum is tight ("70cm only" teams are prized then). */
function footprint(e: SalvoEntry) {
  const radios = e.rocket?.radios ?? [];
  const cots = radios.filter((u) => u.kind === 'cots_gps').length;
  const srad = radios.filter((u) => u.kind === 'srad_900').length;
  const sections = new Set(radios.map((u) => u.section)).size || 1;
  return { cots, srad, total33: cots + srad, sections };
}

export function SalvoBoard({ state }: { state: EventState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);

  const board = useMemo(() => salvoBoard(state), [state]);
  const { columns, counts, salvoPlan } = board;

  // Drag-to-slot: drag a Complete or on-deck team onto a pad slot. Solids may
  // also drop onto an open two-stage pad (round-2 pathway). Selecting via the
  // pad's dropdown still works — drag is just a second way in.
  const [dragTeam, setDragTeam] = useState<{ id: string; group: SalvoEntry['group'] } | null>(null);
  const slotAccepts = (bankGroup: SalvoEntry['group']) =>
    !!dragTeam && (dragTeam.group === bankGroup || (dragTeam.group === 'solid' && bankGroup === 'multistage'));
  const dropTeam = (padId: string) => {
    if (dragTeam) SalvoService.slotOnDeck(dragTeam.id, padId);
    setDragTeam(null);
  };
  const dragProps = (e: SalvoEntry) => ({
    draggable: true,
    onDragStart: () => setDragTeam({ id: e.team.id, group: e.group }),
    onDragEnd: () => setDragTeam(null),
  });

  const occupiedPads = board.padBanks.flatMap((b) => b.pads.filter((p) => p.entry));
  const oosCount = state.pads.filter((p) => p.outOfService).length;

  // --- FFSR waiting = SOLIDS only now (two-stage/hybrid go the prep path).
  const readyLine = columns.ffsr_ready.filter((e) => !e.ffsrFailed);
  const readySentBack = columns.ffsr_ready.filter((e) => e.ffsrFailed);

  // --- In review = solids at tables + the two-stage/hybrid prep track.
  const atTables = columns.ffsr_in.filter((e) => !e.prepArea);
  const prep = columns.ffsr_in.filter((e) => e.prepArea);
  const prepSentBack = prep.filter((e) => e.ffsrFailed);
  const prepAtArea = prep.filter((e) => !e.ffsrFailed && e.assignment?.prepAreaAt);
  const prepAwaiting = prep.filter((e) => !e.ffsrFailed && !e.assignment?.prepAreaAt);
  const tablesInUse = atTables.length;

  // --- Launched = still out on recovery; split waiting-in-pits vs out.
  const launchedTeams = columns.launched.filter((e) => e.flight);
  const sectionsOf = (e: SalvoEntry) => recoverySections(e.rocket, e.flight);
  const launchedWaiting = launchedTeams.filter((e) => sectionsOf(e).every((sec) => sec.state === 'pits'));
  const launchedOut = launchedTeams.filter((e) => sectionsOf(e).some((sec) => sec.state !== 'pits'));
  const launchedNoFlight = columns.launched.filter((e) => !e.flight);

  // Comms turn-in laggards: teams past recovery still holding a radio.
  const radiosOut = [...columns.recovered, ...columns.complete].filter(
    (e) => e.assignment?.radioIssuedAt && !e.assignment.radioReturnedAt,
  ).length;

  const salvoStatus = salvoPlan.padsVerifiedAt ? 'PADS VERIFIED' : salvoPlan.acceptedAt ? 'ACCEPTED' : 'BUILDING';

  // On-deck split: the SOLID salvo (built → accepted → verified → sent as a
  // batch) vs. two-stage/hybrid teams that travel to their pads individually.
  const solidBanks = board.onDeckBanks.filter((b) => b.group === 'solid');
  const directBanks = board.onDeckBanks.filter((b) => b.group !== 'solid');
  const solidOnDeck = columns.on_deck.filter((e) => e.group === 'solid');
  const solidSlotted = solidOnDeck.filter((e) => e.assignment?.padId);
  const directOnDeck = columns.on_deck.filter((e) => e.group !== 'solid');

  const completeQueue = columns.ffsr_complete;
  // Solid Complete-list teams can be slotted onto an OPEN two-stage pad.
  const solidComplete = completeQueue.filter((e) => e.group === 'solid');

  const tileSub = (st: SalvoStage): string => {
    switch (st) {
      case 'ffsr_ready':
        return readySentBack.length ? `${readySentBack.length} sent back for fixes` : 'first-come, first-served';
      case 'ffsr_in':
        return `${tablesInUse} of ${FFSR_TABLE_COUNT} tables · ${prep.length} at prep`;
      case 'on_deck':
        return `salvo ${salvoPlan.number} · ${salvoStatus.toLowerCase()}${directOnDeck.length ? ` · ${directOnDeck.length} direct` : ''}`;
      case 'launched':
        return `${launchedWaiting.length} waiting · ${launchedOut.length} out${launchedNoFlight.length ? ` · ${launchedNoFlight.length} reconcile` : ''}`;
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
        {/* 1 · Not yet reported — the hunt list + IREC initial-safety status */}
        <Column stage="registered" count={counts.registered} kicker="REPORT-IN"
          hint={`${counts.registered} still to hear from — go find them`}>
          {columns.registered.length === 0 && <Empty label="everyone has reported" />}
          {columns.registered.map((e) => {
            const status = initialSafetyStatus(state, e.assignment);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                row
                meta={
                  <select
                    className={`sv-safety s-${status}`}
                    aria-label={`Initial flight safety check — ${e.team.teamName}`}
                    title="IREC initial flight safety check outcome"
                    value={status}
                    onChange={(ev) => SalvoService.setInitialSafety(e.team.id, ev.target.value as InitialSafetyStatus)}
                  >
                    {INITIAL_SAFETY_ORDER.map((o) => (
                      <option key={o} value={o}>
                        {INITIAL_SAFETY_LABELS[o]}
                      </option>
                    ))}
                  </select>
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

        {/* 2 · FFSR waiting — solids only, FCFS + sent-back */}
        <Column stage="ffsr_ready" count={counts.ffsr_ready} kicker="FINAL FLIGHT SAFETY REVIEW"
          hint="solids · first-come, first-served · start any team out of order">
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
                        onClick={() => SalvoService.startFfsr(a.id, board.ffsrTablesFree[0])}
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

        {/* 3 · FFSR in review — solids at tables + the prep-area track */}
        <Column stage="ffsr_in" count={counts.ffsr_in} kicker="FINAL FLIGHT SAFETY REVIEW"
          hint={`${tablesInUse} of ${FFSR_TABLE_COUNT} tables · pass or fail, no holds`}>
          {columns.ffsr_in.length === 0 && <Empty />}
          {atTables.map((e) => {
            const a = e.assignment!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    {a.ffsrTable && <span className="sv-chip gold">TABLE {a.ffsrTable}</span>}
                    <span>in review {minsSince(a.opsStamps?.ffsrStartAt, now)}m</span>
                    {a.ffsrFailedAt && <span className="sv-chip warn" title={a.ffsrFailNote}>RE-REVIEW</span>}
                  </>
                }
                actions={
                  <>
                    <button className="sv-btn ok" onClick={() => SalvoService.passFfsr(a.id)}>PASS → QUEUE</button>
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

          {prep.length > 0 && <SubHead>Two-stage & hybrid · prep area = their table</SubHead>}
          {prepAwaiting.map((e) => {
            const a = e.assignment!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    <span className="sv-chip">{groupLabel(e.group)}</span>
                    <span>reported — FFSR checking with pad mgr</span>
                  </>
                }
                actions={
                  <button className="sv-btn" title="Pad manager cleared the prep area — the review runs there"
                    onClick={() => SalvoService.approvePrepArea(a.id)}>
                    PAD MGR OK → PREP
                  </button>
                }
              />
            );
          })}
          {prepAtArea.map((e) => {
            const a = e.assignment!;
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    <span className="sv-chip gold">AT PREP AREA</span>
                    <span>reviewing {minsSince(a.prepAreaAt, now)}m</span>
                    {a.ffsrFailedAt && <span className="sv-chip warn" title={a.ffsrFailNote}>RE-REVIEW</span>}
                  </>
                }
                actions={
                  <>
                    <button className="sv-btn ok" onClick={() => SalvoService.passFfsr(a.id)}>PASS → ON DECK</button>
                    <button className="sv-btn danger" title="Fail — the team leaves the prep area to fix the finding"
                      onClick={() => {
                        const note = window.prompt('Finding? (the team leaves the prep area to fix it)', '');
                        if (note !== null) SalvoService.failFfsr(a.id, note || 'FFSR finding');
                      }}>
                      FAIL
                    </button>
                  </>
                }
              />
            );
          })}
          {prepSentBack.length > 0 && <SubHead>Prep · sent back — recall when ready</SubHead>}
          {prepSentBack.map((e) => {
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
                  <button className="sv-btn warn" title="Recall straight back to the prep-area review"
                    onClick={() => SalvoService.recallToPrep(a.id)}>
                    RECALL → PREP
                  </button>
                }
              />
            );
          })}
        </Column>

        {/* 4 · FFSR complete / launch queue — with each team's 33cm footprint */}
        <Column stage="ffsr_complete" count={counts.ffsr_complete} kicker="FINAL FLIGHT SAFETY REVIEW"
          hint="passed — the queue manager builds the salvo from here">
          {columns.ffsr_complete.length === 0 && <Empty />}
          {columns.ffsr_complete.map((e, i) => {
            const f = footprint(e);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                row
                {...dragProps(e)}
                meta={
                  <>
                    <span className="sv-pos">{i + 1}</span>
                    <span className="sv-chip">{groupLabel(e.group)}</span>
                    {f.total33 === 0 ? (
                      <span className="sv-chip ok" title="No 33cm trackers declared — needs no scarce 33cm slot">70cm ONLY</span>
                    ) : (
                      <span className="sv-chip" title={`${f.cots} COTS + ${f.srad} SRAD on 33cm`}>{f.total33}× 33cm</span>
                    )}
                    {f.sections > 1 && <span title="sections needing recovery">{f.sections} sec</span>}
                  </>
                }
              />
            );
          })}
        </Column>

        {/* 5 · On-deck salvo — hand-built solids (accept/verify) + direct teams */}
        <Column stage="on_deck" count={counts.on_deck} kicker="NEXT SALVO — HAND-BUILT" wide
          hint="solids: build → accept → verify → send · two-stage/hybrid travel individually">
          <div className={`sv-plan sv-plan-${salvoStatus.toLowerCase().replace(/ /g, '-')}`}>
            <div className="sv-plan-title">SALVO {salvoPlan.number} — {salvoStatus}</div>
            <div className="sv-plan-sub">
              {salvoPlan.padsVerifiedAt
                ? `pads confirmed ${new Date(salvoPlan.padsVerifiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · next change starts salvo ${salvoPlan.number + 1}`
                : salvoPlan.acceptedAt
                  ? `accepted by ${salvoPlan.acceptedBy} · send the salvo, then verify once racked`
                  : 'solids only · two-stage & hybrid are not part of the accepted batch'}
            </div>
            <div className="sv-actions">
              {!salvoPlan.acceptedAt && (
                <button className="sv-btn primary" disabled={solidOnDeck.length === 0}
                  title="Pad manager signs off the built SOLID salvo (two-stage/hybrid excluded) before teams travel"
                  onClick={() => SalvoService.acceptSalvo()}>
                  PAD MGR: ACCEPT SALVO
                </button>
              )}
              {salvoPlan.acceptedAt && (
                <button className="sv-btn primary" disabled={solidSlotted.length === 0}
                  title="Send every slotted solid to its pad at once"
                  onClick={() => SalvoService.sendSalvoToPads()}>
                  SEND SALVO → PADS ({solidSlotted.length})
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

          {solidBanks.map((bank) => (
            <div className="sv-bank" key={bank.key}>
              <div className="sv-bankhead">
                {bank.title} <em>{bank.slots.filter((s) => s.entry).length}/{bank.slots.length} slotted</em>
              </div>
              {bank.slots.length === 0 && <Empty label="no open pads" />}
              {bank.slots.map(({ pad, entry }) => {
                const canDrop = !entry && slotAccepts(bank.group);
                return (
                  <div className={`sv-slot ${canDrop ? 'drop-ok' : ''}`} key={pad.id}
                    onDragOver={canDrop ? (ev) => ev.preventDefault() : undefined}
                    onDrop={canDrop ? (ev) => { ev.preventDefault(); dropTeam(pad.id); } : undefined}>
                    <span className={`sv-slot-pad ${pad.padType === 'team' ? 'team' : ''}`} title={pad.padType === 'team' ? `Team pad · ${pad.ownerLabel ?? ''}` : undefined}>
                      {pad.label}{pad.padType === 'team' ? '◆' : ''}
                    </span>
                    {entry ? (
                      <TeamCard
                        e={entry}
                        row
                        {...dragProps(entry)}
                        actions={
                          <button className="sv-btn" title="Take off this slot (stays on deck)"
                            onClick={() => SalvoService.clearSlot(entry.team.id)}>
                            ↩ UNSLOT
                          </button>
                        }
                      />
                    ) : (
                      <select className="sv-select grow" aria-label={`Slot a team on ${pad.label}`} value=""
                        onChange={(ev) => ev.target.value && SalvoService.slotOnDeck(ev.target.value, pad.id)}>
                        <option value="">＋ drop or pick a team…{pad.padType === 'team' && pad.ownerLabel ? ` (team pad · ${pad.ownerLabel})` : ''}</option>
                        {solidComplete.map((e, i) => (
                          <option key={e.team.id} value={e.team.id}>
                            {i + 1} · #{e.team.teamNumber} {e.team.teamName}
                          </option>
                        ))}
                        {bank.unslotted.map((e) => (
                          <option key={e.team.id} value={e.team.id}>on deck · #{e.team.teamNumber} {e.team.teamName}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
              {bank.unslotted.length > 0 && (
                <>
                  <SubHead>On deck, no slot yet · drag onto a pad</SubHead>
                  {bank.unslotted.map((e) => (
                    <TeamCard key={e.team.id} e={e} row {...dragProps(e)}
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

          {/* Two-stage & hybrid on deck — travel individually, not part of accept */}
          {(directBanks.some((b) => b.slots.length) || directOnDeck.length > 0) && (
            <SubHead>Two-stage &amp; hybrid · sent individually</SubHead>
          )}
          {directBanks.map((bank) => (
            <div className="sv-bank" key={bank.key}>
              <div className="sv-bankhead">
                {bank.title} <em>{bank.slots.filter((s) => s.entry).length}/{bank.slots.length} slotted</em>
              </div>
              {bank.slots.map(({ pad, entry }) => {
                const canDrop = !entry && slotAccepts(bank.group);
                return (
                  <div className={`sv-slot ${canDrop ? 'drop-ok' : ''}`} key={pad.id}
                    onDragOver={canDrop ? (ev) => ev.preventDefault() : undefined}
                    onDrop={canDrop ? (ev) => { ev.preventDefault(); dropTeam(pad.id); } : undefined}>
                    <span className={`sv-slot-pad ${pad.padType === 'team' ? 'team' : ''}`} title={pad.padType === 'team' ? `Team pad · ${pad.ownerLabel ?? ''}` : undefined}>
                      {pad.label}{pad.padType === 'team' ? '◆' : ''}
                    </span>
                    {entry ? (
                      <TeamCard e={entry} row {...dragProps(entry)}
                        actions={
                          <>
                            <button className="sv-btn primary" title={`Walk ${entry.team.teamName} out to ${pad.label}`}
                              onClick={() => SalvoService.sendToPad(entry.team.id, pad.id)}>
                              SEND TO {pad.label}
                            </button>
                            <button className="sv-btn" onClick={() => SalvoService.clearSlot(entry.team.id)}>↩</button>
                          </>
                        }
                      />
                    ) : (
                      <select className="sv-select grow" aria-label={`Slot a team on ${pad.label}`} value=""
                        onChange={(ev) => ev.target.value && SalvoService.slotOnDeck(ev.target.value, pad.id)}>
                        <option value="">＋ drop or pick a team…{pad.padType === 'team' && pad.ownerLabel ? ` (team pad · ${pad.ownerLabel})` : ''}</option>
                        {bank.unslotted.map((e) => (
                          <option key={e.team.id} value={e.team.id}>on deck · #{e.team.teamNumber} {e.team.teamName}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
              {bank.unslotted.length > 0 && (
                <>
                  <SubHead>On deck, no slot yet · drag onto a pad</SubHead>
                  {bank.unslotted.map((e) => (
                    <TeamCard key={e.team.id} e={e} row {...dragProps(e)}
                      meta={<span className="sv-chip">{groupLabel(e.group)}</span>}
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

        {/* 6 · Salvo on the pads — loaded & fallen back; launch, lock, moves */}
        <Column stage="on_pad" count={occupiedPads.length} kicker="LIVE RANGE" wide
          hint={`${occupiedPads.length} loaded & fallen back${oosCount ? ` · ${oosCount} out of service` : ''} · launch opens the pad`}>
          {board.padBanks.map((bank) => (
            <div className="sv-bank" key={bank.key}>
              <div className="sv-bankhead">{bank.title}</div>
              <div className="sv-padgrid">
                {bank.pads.map(({ pad, entry }) => {
                  const toggleable = !pad.currentTeamId && (pad.status === 'open' || pad.outOfService);
                  // On S5, loaded pads read uniformly as "on pad" — the earlier
                  // assigned/loading/ready granularity isn't meaningful here.
                  const cls = pad.outOfService
                    ? 'oos'
                    : pad.status === 'scrubbed'
                      ? 'p-scrubbed'
                      : pad.status === 'hold'
                        ? 'p-hold'
                        : entry
                          ? 'p-onpad'
                          : 'p-open';
                  const title = pad.outOfService
                    ? `${pad.label} — OUT OF SERVICE${pad.note ? ` (${pad.note})` : ''} — click to restore`
                    : entry
                      ? `${pad.label} — #${entry.team.teamNumber} ${entry.team.teamName}${pad.padType === 'team' ? ' (team pad)' : ''}`
                      : `${pad.label} — open (click to mark out of service)`;
                  return toggleable ? (
                    <button key={pad.id} className={`sv-pad togglable ${cls} ${pad.padType === 'team' ? 'teampad' : ''}`} title={title}
                      onClick={() => SalvoService.setPadOutOfService(pad.id, !pad.outOfService)}>
                      <span className="sv-pad-label">{pad.label}</span>
                      <span className="sv-pad-team">{pad.outOfService ? '✕' : '·'}</span>
                    </button>
                  ) : (
                    <div key={pad.id} className={`sv-pad ${cls} ${pad.padType === 'team' ? 'teampad' : ''}`} title={title}>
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
                  const locked = !!a.lockConfirmedAt;
                  return (
                    <TeamCard
                      key={pad.id}
                      e={entry!}
                      meta={
                        <>
                          <span className="sv-chip gold">{pad.label}{pad.padType === 'team' ? ' ◆TEAM' : ''}</span>
                          {scrubbed ? (
                            <span className="sv-chip danger">DID NOT LAUNCH</span>
                          ) : stoodDown ? (
                            <span className="sv-chip warn">STOOD DOWN — HOLDS PAD</span>
                          ) : (
                            <span className="sv-chip">ON PAD</span>
                          )}
                          {!scrubbed && !stoodDown && (
                            locked ? (
                              <span className="sv-chip ok" title={`Lock confirmed ${minsSince(a.lockConfirmedAt, now)}m ago`}>LOCK ✓</span>
                            ) : (
                              <span className="sv-chip warn" title="Lock not yet confirmed by radio">NO LOCK</span>
                            )
                          )}
                          {pad.note && <span title={pad.note}>{pad.note}</span>}
                        </>
                      }
                      actions={
                        scrubbed ? (
                          <>
                            <button className="sv-btn warn" onClick={() => SalvoService.padBackToQueue(pad.id)}>↩ QUEUE</button>
                            <button className="sv-btn danger" title="Leaves the process for rework — lands in the FFSR sent-back list"
                              onClick={() => SalvoService.padScrubToFfsr(pad.id)}>SCRUB OUT</button>
                          </>
                        ) : stoodDown ? (
                          <>
                            <button className="sv-btn ok" onClick={() => SalvoService.padReadyAgain(pad.id)}>READY AGAIN</button>
                            <button className="sv-btn warn" onClick={() => SalvoService.padBackToQueue(pad.id)}>↩ QUEUE</button>
                            <button className="sv-btn danger" title="Leaves the process for rework — lands in the FFSR sent-back list"
                              onClick={() => SalvoService.padScrubToFfsr(pad.id)}>SCRUB OUT</button>
                          </>
                        ) : (
                          <>
                            <button className="sv-btn primary" title="Bird away — the pad opens for the next salvo (mark a damaged pad out of service in the grid above)"
                              onClick={() => SalvoService.launchPad(pad.id)}>
                              LAUNCHED
                            </button>
                            <button className={`sv-btn ${locked ? 'ok' : ''}`} title="Lock reported by radio (pad / team manager)"
                              onClick={() => SalvoService.setLock(a.id, !locked)}>
                              {locked ? 'LOCK ✓' : 'CONFIRM LOCK'}
                            </button>
                            <button className="sv-btn warn" title="Stand down but keep the pad for the next salvo (e.g. igniter swap)"
                              onClick={() => SalvoService.standDownStay(pad.id)}>STAND DOWN</button>
                            <button className="sv-btn" title="Stand down — rocket returns to the launch queue"
                              onClick={() => SalvoService.padBackToQueue(pad.id)}>↩ QUEUE</button>
                            <button className="sv-btn" title="Pad note (wind hold, igniter check…)"
                              onClick={() => {
                                const note = window.prompt('Pad note', pad.note ?? '');
                                if (note !== null) SalvoService.setPadNote(pad.id, note);
                              }}>NOTE</button>
                          </>
                        )
                      }
                    />
                  );
                })}
            </div>
          ))}
        </Column>

        {/* 7 · Launched — out on recovery monitor (elapsed + net, per section) */}
        <Column stage="launched" count={counts.launched} kicker="OUT ON RECOVERY"
          hint={`${launchedWaiting.length} waiting in the pits · ${launchedOut.length} out — no clock, just elapsed`}>
          {columns.launched.length === 0 && <Empty label="nothing in the air" />}
          {launchedWaiting.length > 0 && <SubHead>Waiting in the pits · radios on</SubHead>}
          {launchedWaiting.map((e) => {
            const a = e.assignment;
            const f = e.flight!;
            const secs = sectionsOf(e);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={
                  <>
                    <span>launched {minsSince(f.launchTime ?? f.createdAt, now)}m ago</span>
                    {e.channel && <span className="sv-chip gold">NET CH {e.channel}</span>}
                  </>
                }
                actions={
                  <>
                    {a && (
                      <select className="sv-select" aria-label="Recovery net channel" value={a.radioChannel ?? ''}
                        onChange={(ev) => SalvoService.setChannel(a.id, ev.target.value ? Number(ev.target.value) : undefined)}>
                        <option value="">CH {e.channel} (auto)</option>
                        {RECOVERY_CHANNELS.map((c) => (<option key={c} value={c}>CH {c}</option>))}
                      </select>
                    )}
                    {secs.map((sec) => (
                      <button key={sec.section} className="sv-btn primary"
                        title={`Call the crew out to recover the ${SECTION_LABELS[sec.section].toLowerCase()}`}
                        onClick={() => SalvoService.dispatchSection(f.id, sec.section)}>
                        DISPATCH{secs.length > 1 ? ` ${SECTION_LABELS[sec.section].toUpperCase()}` : ''}
                      </button>
                    ))}
                  </>
                }
              />
            );
          })}
          {launchedOut.length > 0 && <SubHead>Out on recovery · per section</SubHead>}
          {launchedOut.map((e) => {
            const f = e.flight!;
            const secs = sectionsOf(e);
            return (
              <TeamCard
                key={e.team.id}
                e={e}
                meta={e.channel ? <span className="sv-chip gold">NET CH {e.channel}</span> : undefined}
                actions={
                  <div className="sv-secgrid">
                    {secs.map((sec) => (
                      <div className="sv-secrow" key={sec.section}>
                        <span className="sv-seclabel">{SECTION_LABELS[sec.section]}</span>
                        {sec.state === 'pits' ? (
                          <>
                            <span className="sv-secstate">in pits</span>
                            <button className="sv-btn primary" onClick={() => SalvoService.dispatchSection(f.id, sec.section)}>DISPATCH</button>
                          </>
                        ) : sec.state === 'out' ? (
                          <>
                            <span className="sv-secstate">out {minsSince(sec.dispatchedAt, now)}m{sec.attempts ? ` · ${sec.attempts}× empty` : ''}</span>
                            <button className="sv-btn ok" onClick={() => SalvoService.markSectionRecovered(f.id, sec.section)}>RECOVERED</button>
                            <button className="sv-btn warn" title="Crew came back without it — stays out, freqs stay hot"
                              onClick={() => SalvoService.sectionReturnedEmpty(f.id, sec.section)}>BACK EMPTY</button>
                          </>
                        ) : (
                          <span className="sv-secstate ok">in hand ✓ — turn in →</span>
                        )}
                      </div>
                    ))}
                    <button className="sv-btn danger" title="Give up the whole rocket for now — freqs stay hot, search again later"
                      onClick={() => SalvoService.markRecovered(f.id, 'not_recovered')}>GIVE UP FOR NOW</button>
                  </div>
                }
              />
            );
          })}
          {launchedNoFlight.length > 0 && <SubHead>Flight record missing — reconcile</SubHead>}
          {launchedNoFlight.map((e) => (
            <TeamCard key={e.team.id} e={e} row
              meta={<span className="sv-chip danger" title="Assignment says launched but no flight record exists">NO FLIGHT RECORD</span>}
              actions={
                <button className="sv-btn warn" title="Send back to the launch queue to reconcile"
                  onClick={() => QueueService.add(e.team.id, e.assignment?.rocketId ?? e.rocket?.id ?? '')}>↩ QUEUE</button>
              }
            />
          ))}
        </Column>

        {/* 8 · Recovered — turn-in: surrender each section's freqs, radio in */}
        <Column stage="recovered" count={counts.recovered} kicker="TURN-IN"
          hint="toggle each section done — freqs surrendered · radio in · then post-flight">
          {columns.recovered.length === 0 && <Empty />}
          {columns.recovered.map((e) => {
            const a = e.assignment;
            const f = e.flight;
            const notRecovered = f?.recoveryStatus === 'not_recovered' || f?.recoveryStatus === 'failed';
            const radios = e.rocket?.radios ?? [];
            const sections = [...new Set(radios.map((u) => u.section))];
            const radioOut = !!a?.radioIssuedAt && !a.radioReturnedAt;
            const allSurrendered = radios.every((u) => !(u.assignedSlotId || u.assignedMhz) || u.surrenderedAt);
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
                    {!notRecovered && sections.map((sec) => {
                      const units = radios.filter((u) => u.section === sec && (u.assignedSlotId || u.assignedMhz));
                      const done = units.length === 0 || units.every((u) => u.surrenderedAt);
                      return (
                        <span key={sec} className={`sv-chip ${done ? 'struck' : 'warn'}`}
                          title={units.map((u) => `${txLabel(u)} (${u.model ?? u.kind})`).join(' · ') || 'no 33cm/high-band transmitters'}>
                          {SECTION_LABELS[sec]} {units.length ? units.map((u) => u.txNumber ?? '·').join('/') : '—'}{done ? ' ✓' : ''}
                        </span>
                      );
                    })}
                    <span className={`sv-chip ${radioOut ? 'warn' : 'struck'}`}>RADIO {radioOut ? '' : '✓'}</span>
                  </>
                }
                actions={
                  <>
                    {!notRecovered && sections.map((sec) => {
                      const units = radios.filter((u) => u.section === sec && (u.assignedSlotId || u.assignedMhz) && !u.surrenderedAt);
                      if (!units.length) return null;
                      return (
                        <button key={sec} className="sv-btn"
                          title={`Surrender the ${SECTION_LABELS[sec].toLowerCase()}'s transmitters (${units.map((u) => txLabel(u)).join(', ')})`}
                          onClick={() => FreqService.surrenderSection(e.rocket!.id, sec)}>
                          SURRENDER {sections.length > 1 ? SECTION_LABELS[sec].toUpperCase() : 'FREQS'}
                        </button>
                      );
                    })}
                    {notRecovered && f && (
                      <button className="sv-btn warn" title="Another search party goes out — maybe another day"
                        onClick={() => SalvoService.resumeSearch(f.id)}>SEARCH AGAIN</button>
                    )}
                    {radioOut && a && (
                      <button className="sv-btn" onClick={() => SalvoService.returnRadio(a.id)}>RADIO IN</button>
                    )}
                    {f && !notRecovered && allSurrendered && !radioOut && (
                      <button className="sv-btn primary" onClick={() => SalvoService.completePostFlight(f.id)}>POST-FLIGHT ✓</button>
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
