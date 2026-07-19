import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EventState, RadioUnit } from '../../eventData/types';
import { scoreTeam } from '../../lib/fuzzy';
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
import { CATEGORIES, CategoryService, categoryLabel, categoryShort, guessCategory } from '../../eventData/categories';
import { TeamNoteService, teamNotes, hasRsoNote } from '../../eventData/teamNotes';
import { useAuth } from '../../lib/auth';
import { primaryRole, roleLabel } from '../../eventData/roles';
import { FreqService } from '../../eventData/freqService';
import { QueueService } from '../../eventData/services';
import { SECTION_LABELS, SWIFT_HOP_SLOT, txLabel } from '../../eventData/frequencyPlan';
import '../../styles/salvo.css';

/** Click any team card's name/number to open a full preview of the team. */
const OpenPreviewCtx = createContext<((e: SalvoEntry) => void) | null>(null);

/** Set of team ids matching the live fuzzy search (null when no query). Cards
 * consult it to highlight hits and dim the rest. */
const MatchCtx = createContext<Set<string> | null>(null);

/** Compact safety labels for the cramped F1 row (full words live in the modal). */
const INITIAL_SAFETY_SHORT: Record<InitialSafetyStatus, string> = {
  not_started: 'Not set',
  nominal: 'Nominal',
  provisional: 'Prov.',
  denied: 'Denied',
};

/** Ops-note indicator on a card — an RSO note flags strongly (red ⚑). Clicking
 *  the team name opens the modal where the notes live. */
function NoteFlag({ team }: { team: SalvoEntry['team'] }) {
  const notes = team.notes ?? [];
  if (!notes.length) return null;
  const rso = hasRsoNote(notes);
  return (
    <span
      className={`sv-noteflag ${rso ? 'rso' : ''}`}
      title={`${notes.length} ops note${notes.length === 1 ? '' : 's'}${rso ? ' · RSO flagged' : ''} — click the name to read`}
      aria-label={`${notes.length} ops notes${rso ? ', RSO flagged' : ''}`}
    >
      {rso ? '⚑' : '📝'}{notes.length > 1 ? notes.length : ''}
    </span>
  );
}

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
  const openPreview = useContext(OpenPreviewCtx);
  const matches = useContext(MatchCtx);
  const hit = matches?.has(e.team.id) ?? false;
  const dim = !!matches && !hit;
  return (
    <div
      data-team-id={e.team.id}
      className={`sv-card ${row ? 'row' : ''} sv-stage-${e.stage} ${draggable ? 'grab' : ''} ${hit ? 'sv-hit' : ''} ${dim ? 'sv-dim' : ''}`}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={draggable ? `Drag #${e.team.teamNumber} ${e.team.teamName} onto a pad slot` : undefined}
    >
      <div
        className={`sv-card-top ${openPreview ? 'clickable' : ''}`}
        role={openPreview ? 'button' : undefined}
        tabIndex={openPreview ? 0 : undefined}
        title={openPreview ? `${e.team.teamName} · ${e.team.universityName} — view team details` : `${e.team.teamName} · ${e.team.universityName}`}
        onClick={openPreview ? () => openPreview(e) : undefined}
        onKeyDown={openPreview ? (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPreview(e); } } : undefined}
      >
        <span className="sv-num">#{e.team.teamNumber}</span>
        <span className="sv-name">{e.team.teamName}</span>
        <NoteFlag team={e.team} />
      </div>
      {meta && <div className="sv-meta">{meta}</div>}
      {actions && <div className="sv-actions">{actions}</div>}
    </div>
  );
}

const RADIO_KIND_LABEL: Record<string, string> = {
  cots_gps: 'COTS GPS',
  srad_900: 'SRAD 900',
  video: 'Video / Tele',
  telemetry: 'Video / Tele',
};

function unitDetail(u: RadioUnit): string {
  if (u.kind === 'cots_gps') return u.gpsType ?? 'COTS';
  if (u.kind === 'srad_900') return `${u.bandwidthMhz ?? '?'} MHz BW`;
  return u.bandGhz ? `${u.bandGhz} GHz` : '';
}

function unitAssigned(u: RadioUnit): string {
  if (u.surrenderedAt) return 'surrendered';
  if (u.assignedSlotId === SWIFT_HOP_SLOT) return 'Swift hop';
  if (u.assignedMhz) return `${u.assignedMhz} MHz`;
  if (u.assignedSlotId) return u.assignedSlotId.replace(/^(fw|aim|fluctus)-/, '').toUpperCase();
  return '—';
}

const Row = ({ k, v }: { k: string; v: ReactNode }) =>
  v == null || v === '' ? null : (
    <div className="sv-dl-row">
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );

/** Click-through preview of a team: rocket, launch status, and the full TX list. */
function TeamPreviewModal({ entry, state, onClose }: { entry: SalvoEntry; state: EventState; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { team, rocket, assignment: a, flight: f, pad } = entry;
  const location = [team.city, team.state, team.country].filter(Boolean).join(', ');
  const radios = rocket?.radios ?? [];
  const safety = INITIAL_SAFETY_LABELS[initialSafetyStatus(state, a)];
  const recSecs = f ? recoverySections(rocket, f) : [];
  const fmtT = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined);

  // Ops-note author = the signed-in operator; their role drives the RSO flag.
  // On the salvo board the RSO hat wins over higher admin roles, so an admin who
  // is also RSO (e.g. Jim) still posts RSO-flagged notes.
  const { user, memberships } = useAuth();
  const isRso = memberships.some((m) => m.role === 'rso' && (m.eventId == null || m.eventId === state.eventId));
  const myRole = isRso ? 'rso' : primaryRole(memberships, state.eventId);
  const authorName = user?.displayName || user?.email || 'Ops';
  const notes = teamNotes(team.notes);
  const [draft, setDraft] = useState('');
  const addNote = () => {
    if (!draft.trim()) return;
    TeamNoteService.add(team.id, draft, { userId: user?.id, name: authorName, role: myRole ?? undefined });
    setDraft('');
  };

  return (
    <div className="sv-modal-overlay" onClick={onClose} role="presentation">
      <div className="sv-modal" role="dialog" aria-modal="true" aria-label={`${team.teamName} details`} onClick={(e) => e.stopPropagation()}>
        <header className={`sv-modal-head sv-stage-${entry.stage}`}>
          <div className="sv-modal-title">
            <div className="sv-modal-num">#{team.teamNumber}</div>
            <div>
              <h2>{team.teamName}</h2>
              <div className="sv-modal-sub">{team.universityName}{location ? ` · ${location}` : ''}</div>
            </div>
          </div>
          <div className="sv-modal-headright">
            <span className={`sv-chip sv-modal-stage sv-stage-${entry.stage}`}>{SALVO_STAGE_LABELS[entry.stage]}</span>
            <button className="sv-modal-close" onClick={onClose} aria-label="Close">×</button>
          </div>
        </header>

        <div className="sv-modal-body">
          {/* Ops notes — RSO handoffs flagged strongly, editable inline */}
          <section className={`sv-modal-sec sv-notes ${hasRsoNote(team.notes) ? 'has-rso' : ''}`}>
            <h3>Ops Notes <span className="sv-modal-count">{notes.length}</span></h3>
            {notes.length === 0 ? (
              <div className="sv-empty">no notes yet — add RSO handoffs, holds, reminders here</div>
            ) : (
              <ul className="sv-note-list">
                {notes.map((n) => (
                  <li key={n.id} className={`sv-note ${n.authorRole === 'rso' ? 'rso' : ''}`}>
                    <div className="sv-note-meta">
                      <span className="sv-note-author">
                        {n.authorRole === 'rso' && <span className="sv-note-flag">⚑ RSO</span>}
                        <span className="sv-note-name">{n.authorName}</span>
                        {n.authorRole && n.authorRole !== 'rso' && (
                          <span className="sv-note-role">· {roleLabel(n.authorRole)}</span>
                        )}
                      </span>
                      <span className="sv-note-time">{fmtT(n.at)}{n.editedAt ? ' · edited' : ''}</span>
                      <button className="sv-note-del" title="Delete note" aria-label="Delete note"
                        onClick={() => TeamNoteService.remove(team.id, n.id)}>×</button>
                    </div>
                    <div className="sv-note-text">{n.text}</div>
                  </li>
                ))}
              </ul>
            )}
            <div className="sv-note-compose">
              <textarea
                className="sv-note-input"
                value={draft}
                placeholder={`Add a note as ${authorName}${isRso ? ' · RSO' : myRole ? ` · ${roleLabel(myRole)}` : ''}…`}
                onChange={(ev) => setDraft(ev.target.value)}
                onKeyDown={(ev) => { if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { ev.preventDefault(); addNote(); } }}
                rows={2}
              />
              <button className={`sv-btn primary sv-note-add ${isRso ? 'rso' : ''}`} disabled={!draft.trim()} onClick={addNote}>
                {isRso ? 'Add RSO note ⚑' : 'Add note'}
              </button>
            </div>
          </section>

          <div className="sv-modal-cols">
            <section className="sv-modal-sec">
              <h3>Rocket</h3>
              <dl className="sv-dl">
                <Row k="Name" v={rocket?.rocketName} />
                <Row k="Class" v={groupLabel(entry.group)} />
                <Row k="Propulsion" v={rocket?.propulsionType ?? rocket?.motorType} />
                <Row k="Motor" v={[rocket?.motorClass, rocket?.motorDesignation].filter(Boolean).join(' · ')} />
                <Row k="Staging" v={rocket?.staging} />
                <Row k="Expected alt." v={rocket?.expectedAltitude || (rocket?.expectedAltitudeFt ? `${rocket.expectedAltitudeFt.toLocaleString()} ft` : undefined)} />
                <Row k="Recovery" v={rocket?.recoverySystem} />
                {team.pronunciation && <Row k="Say it" v={team.pronunciation} />}
              </dl>
            </section>

            <section className="sv-modal-sec">
              <h3>Launch status</h3>
              <dl className="sv-dl">
                <Row k="Stage" v={SALVO_STAGE_LABELS[entry.stage]} />
                <Row k="Initial safety" v={<span className={`sv-safety-tag s-${initialSafetyStatus(state, a)}`}>{safety}</span>} />
                {a?.ffsrTable && <Row k="FFSR table" v={a.ffsrTable} />}
                {a?.prepAreaAt && <Row k="Prep area" v={`since ${fmtT(a.prepAreaAt)}`} />}
                {a?.ffsrFailNote && <Row k="FFSR finding" v={a.ffsrFailNote} />}
                {a?.queuePosition != null && <Row k="Queue #" v={a.queuePosition} />}
                {pad && <Row k="Pad" v={`${pad.label}${pad.padType === 'team' ? ` ◆ team (${pad.ownerLabel ?? ''})` : ''}`} />}
                {a?.lockConfirmedAt && <Row k="Lock" v={`confirmed ${fmtT(a.lockConfirmedAt)}`} />}
                {entry.channel && <Row k="Recovery net" v={`CH ${entry.channel}`} />}
                {f?.launchTime && <Row k="Launched" v={fmtT(f.launchTime)} />}
                {a?.radioIssuedAt && <Row k="Range radio" v={a.radioReturnedAt ? `returned ${fmtT(a.radioReturnedAt)}` : `out since ${fmtT(a.radioIssuedAt)}`} />}
                {recSecs.length > 0 && (
                  <Row k="Recovery" v={recSecs.map((s) => `${SECTION_LABELS[s.section]}: ${s.state === 'in_hand' ? 'in hand' : s.state === 'out' ? 'out' : 'in pits'}`).join(' · ')} />
                )}
              </dl>
            </section>
          </div>

          <section className="sv-modal-sec">
            <h3>Transmitters <span className="sv-modal-count">{radios.length}</span></h3>
            {radios.length === 0 ? (
              <div className="sv-empty">no transmitters declared (70cm handled offline)</div>
            ) : (
              <div className="sv-modal-tablewrap">
                <table className="sv-modal-table">
                  <thead>
                    <tr><th>TX</th><th>Section</th><th>Kind</th><th>Type</th><th>Assigned</th></tr>
                  </thead>
                  <tbody>
                    {radios.map((u) => (
                      <tr key={u.id} className={u.surrenderedAt ? 'surr' : ''}>
                        <td className="mono">{u.txNumber ?? '—'}</td>
                        <td>{SECTION_LABELS[u.section]}</td>
                        <td>{RADIO_KIND_LABEL[u.kind] ?? u.kind}</td>
                        <td>{unitDetail(u)}{u.model ? ` · ${u.model}` : ''}</td>
                        <td className="mono">{unitAssigned(u)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {(team.funFact || team.bio) && (
            <section className="sv-modal-sec">
              <h3>About</h3>
              <p className="sv-modal-about">{team.funFact || team.bio}</p>
            </section>
          )}
        </div>
      </div>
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
      <div className="sv-col-body">{children}</div>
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
  // Click-to-preview: store the team id so the open modal tracks live state.
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewEntry = previewId ? board.entries.find((e) => e.team.id === previewId) : null;
  const openPreview = (e: SalvoEntry) => setPreviewId(e.team.id);

  // Fuzzy team search — highlight matches, dim the rest, snap to the best hit.
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return [] as { entry: SalvoEntry; score: number }[];
    return board.entries
      .map((entry) => ({ entry, score: scoreTeam(entry.team, q) }))
      .filter((x): x is { entry: SalvoEntry; score: number } => x.score != null)
      .sort((a, b) => b.score - a.score);
  }, [query, board.entries]);
  const matchIds = query.trim() ? new Set(matches.map((m) => m.entry.team.id)) : null;
  const topMatchId = matches[0]?.entry.team.id;
  const scrollToTeam = (teamId: string) => {
    const el = wrapRef.current?.querySelector(`.sv-card[data-team-id="${teamId}"]`) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    el.classList.add('sv-flash');
    window.setTimeout(() => el.classList.remove('sv-flash'), 1600);
  };
  // Snap to the best match whenever it changes (typing narrows the query).
  useEffect(() => {
    if (!topMatchId) return;
    const t = window.setTimeout(() => scrollToTeam(topMatchId), 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topMatchId]);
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

  // While dragging a team, auto-scroll whichever column body the cursor hovers
  // near its top/bottom edge — so a Complete → On-Deck drag can reach an
  // off-view pad slot in one motion (no more park-then-drag-again). Columns now
  // scroll internally, so the drag distance is short; this covers the rest.
  useEffect(() => {
    if (!dragTeam) return;
    const EDGE = 64;
    const STEP = 16;
    const onDragOver = (ev: DragEvent) => {
      const body = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest(
        '.sv-col-body',
      ) as HTMLElement | null;
      if (!body) return;
      const r = body.getBoundingClientRect();
      if (ev.clientY < r.top + EDGE) body.scrollTop -= STEP;
      else if (ev.clientY > r.bottom - EDGE) body.scrollTop += STEP;
    };
    document.addEventListener('dragover', onDragOver);
    return () => document.removeEventListener('dragover', onDragOver);
  }, [dragTeam]);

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
    <OpenPreviewCtx.Provider value={openPreview}>
    <MatchCtx.Provider value={matchIds}>
    <div className="salvo-wrap" ref={wrapRef}>
      {/* ---- fuzzy team search — highlight + snap to any team ---- */}
      <div className="sv-search">
        <svg className="sv-search-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden>
          <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            d="M10.5 3a7.5 7.5 0 1 0 4.7 13.4l4.7 4.7M10.5 3a7.5 7.5 0 0 1 5.3 12.8" />
        </svg>
        <input
          className="sv-search-input"
          type="search"
          value={query}
          placeholder="Search teams — name, number, university…"
          aria-label="Search teams"
          onChange={(ev) => setQuery(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' && topMatchId) scrollToTeam(topMatchId);
            if (ev.key === 'Escape') setQuery('');
          }}
        />
        {query && (
          <>
            <span className="sv-search-count">{matches.length ? `${matches.length} match${matches.length === 1 ? '' : 'es'}` : 'no matches'}</span>
            <button className="sv-search-clear" onClick={() => setQuery('')} aria-label="Clear search">×</button>
          </>
        )}
        {query && matches.length > 0 && (
          <ul className="sv-search-results">
            {matches.slice(0, 10).map((m) => (
              <li key={m.entry.team.id}>
                <button onClick={() => scrollToTeam(m.entry.team.id)}>
                  <span className="sv-num">#{m.entry.team.teamNumber}</span>
                  <span className="sv-search-name" title={m.entry.team.universityName}>{m.entry.team.teamName}</span>
                  <span className={`sv-search-stage sv-stage-${m.entry.stage}`} data-glyph={SALVO_STAGE_GLYPHS[m.entry.stage]}>{SALVO_STAGE_LABELS[m.entry.stage]}</span>
                </button>
              </li>
            ))}
            {matches.length > 10 && <li className="sv-search-more">+{matches.length - 10} more…</li>}
          </ul>
        )}
      </div>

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
          {board.entries.map((e) => {
            const hit = matchIds?.has(e.team.id) ?? false;
            const dim = !!matchIds && !hit;
            return (
              <span
                key={e.team.id}
                className={`sv-dot sv-stage-${e.stage} ${hit ? 'sv-hit' : ''} ${dim ? 'sv-dim' : ''}`}
                data-glyph={SALVO_STAGE_GLYPHS[e.stage]}
                title={`#${e.team.teamNumber} ${e.team.teamName} — ${SALVO_STAGE_LABELS[e.stage]}${e.channel ? ` · CH ${e.channel}` : ''}`}
                onClick={() => scrollToTeam(e.team.id)}
                style={{ cursor: 'pointer' }}
              >
                {e.team.teamNumber}
              </span>
            );
          })}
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
            const cat = e.team.category ?? guessCategory(e.rocket) ?? '';
            const canReport = status === 'nominal';
            const hit = matchIds?.has(e.team.id) ?? false;
            const dim = !!matchIds && !hit;
            return (
              <div key={e.team.id} data-team-id={e.team.id} className={`sv-card sv-hunt sv-stage-registered ${hit ? 'sv-hit' : ''} ${dim ? 'sv-dim' : ''}`}>
                {/* line 1 — team # + name (click for detail) */}
                <div
                  className="sv-hunt-name clickable"
                  role="button"
                  tabIndex={0}
                  title={`${e.team.teamName} · ${e.team.universityName} — view team details`}
                  onClick={() => openPreview(e)}
                  onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPreview(e); } }}
                >
                  <span className="sv-num">#{e.team.teamNumber}</span>
                  <span className="sv-name">{e.team.teamName}</span>
                  <NoteFlag team={e.team} />
                </div>
                {/* line 2 — full school name (Jim manages teams by school, not team name) */}
                <div className="sv-hunt-uni" title={e.team.universityName}>{e.team.universityName}</div>
                {/* line 3 — competition category + initial-safety, both editable */}
                <div className="sv-hunt-controls">
                  <select
                    className="sv-cat"
                    aria-label={`Competition category — ${e.team.teamName}`}
                    title={`Competition category: ${categoryLabel(cat)}${e.team.categoryLocked ? ' · locked (RSO override)' : ''}`}
                    value={cat}
                    onChange={(ev) => CategoryService.set(e.team.id, ev.target.value, { force: true })}
                  >
                    {!cat && <option value="">— category —</option>}
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{categoryShort(c.id)}</option>
                    ))}
                  </select>
                  <select
                    className={`sv-safety s-${status}`}
                    aria-label={`Initial flight safety check — ${e.team.teamName}`}
                    title={`IREC initial flight safety: ${INITIAL_SAFETY_LABELS[status]}`}
                    value={status}
                    onChange={(ev) => SalvoService.setInitialSafety(e.team.id, ev.target.value as InitialSafetyStatus)}
                  >
                    {INITIAL_SAFETY_ORDER.map((o) => (
                      <option key={o} value={o}>{INITIAL_SAFETY_SHORT[o]}</option>
                    ))}
                  </select>
                </div>
                {/* report — gated on a Nominal initial-safety review (Jim, round 3) */}
                <button
                  className="sv-btn primary sv-hunt-report"
                  disabled={!canReport}
                  title={canReport
                    ? `Report ${e.team.teamName} in for FFSR`
                    : 'Initial flight-safety review must be Nominal before this team can enter the FFSR line'}
                  onClick={() => SalvoService.reportForFfsr(e.team.id)}
                >
                  REPORT{canReport ? '' : ' · needs nominal'}
                </button>
              </div>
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
    {previewEntry && <TeamPreviewModal entry={previewEntry} state={state} onClose={() => setPreviewId(null)} />}
    </MatchCtx.Provider>
    </OpenPreviewCtx.Provider>
  );
}

export function SalvoTab({ state }: { state: EventState }) {
  return <SalvoBoard state={state} />;
}
