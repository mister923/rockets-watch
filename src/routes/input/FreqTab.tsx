import { useEffect, useMemo, useRef, useState } from 'react';
import type { EventState, RadioUnit } from '../../eventData/types';
import { scoreTeam } from '../../lib/fuzzy';
import {
  BAND_33,
  HIGH_BANDS,
  SECTION_LABELS,
  SWIFT_HOP_SLOT,
  freqBoard,
  slotKindsFor,
  txLabel,
  type FreqSlotCell,
  type FreqTeamRow,
  type FreqUnitRef,
} from '../../eventData/frequencyPlan';
import { FreqService } from '../../eventData/freqService';
import { useCan } from '../../lib/auth';
import '../../styles/freq.css';

/**
 * /freq — the frequency desk. 33cm COTS slot grid, SRAD number line, and the
 * 1.2–5.8 GHz worksheet, pre-populated from PR 3.
 *
 * Assigning a COTS tracker to a slot works THREE ways, so nobody has to know a
 * click order:
 *   · DRAG a tracker chip onto a slot (or the Swift hop pool).
 *   · CLICK a tracker, then click a highlighted slot.
 *   · CLICK an empty slot, then click a highlighted tracker.
 * A status bar names the current step, eligible targets light up, everything
 * else dims, and Esc / Cancel backs out. Clicking a held slot releases it.
 */

/** What the desk is currently trying to place — a tracker or an armed slot. */
type Pending =
  | { type: 'unit'; rocketId: string; unit: RadioUnit }
  | { type: 'slot'; slot: FreqSlotCell }
  | null;

type DragUnit = { rocketId: string; unit: RadioUnit } | null;

const gpsShort: Record<string, string> = { FW: 'FW', Swift: 'SWIFT', AIM: 'AIM', Fluctus: 'FLUX', Other: 'OTHER' };

/** Can this tracker legally take this slot? (Swift ⇒ hop pool only.) */
function unitFitsSlot(unit: RadioUnit, slot: FreqSlotCell): boolean {
  if (slot.blocked || slot.holder) return false;
  if (unit.gpsType === 'Swift') return false;
  return slotKindsFor(unit.gpsType).includes(slot.kind);
}

function TeamRowCard({
  row,
  activeUnitId,
  isEligible,
  matchIds,
  onUnitClick,
  onUnitDragStart,
  onUnitDragEnd,
}: {
  row: FreqTeamRow;
  activeUnitId?: string;
  isEligible: (u: RadioUnit) => boolean;
  matchIds?: Set<string> | null;
  onUnitClick: (rocketId: string, unit: RadioUnit) => void;
  onUnitDragStart: (rocketId: string, unit: RadioUnit) => void;
  onUnitDragEnd: () => void;
}) {
  const hit = matchIds?.has(row.team.id) ?? false;
  const dim = !!matchIds && !hit;
  return (
    <div data-team-id={row.team.id} className={`fq-team fq-stage-${row.stage} ${hit ? 'fq-hit' : ''} ${dim ? 'fq-dim' : ''}`}>
      <div className="fq-team-top">
        <span className="fq-num">#{row.team.teamNumber}</span>
        <span className="fq-name" title={`${row.team.teamName} · ${row.team.universityName}`}>{row.team.teamName}</span>
        <span className="fq-stagechip">{fqStageLabel(row.stage)}</span>
      </div>
      <div className="fq-units">
        {!row.cotsUnits.length && !row.sradUnits.length && !row.highUnits.length && <span className="fq-none">No transmitters on file</span>}
        {row.cotsUnits.map((u) => {
          const active = activeUnitId === u.id;
          const done = !!u.surrenderedAt;
          const assigned = !!u.assignedSlotId && !done;
          const eligible = isEligible(u);
          return (
            <button
              key={u.id}
              draggable
              onDragStart={() => onUnitDragStart(row.rocket.id, u)}
              onDragEnd={onUnitDragEnd}
              className={`fq-unit ${active ? 'sel' : ''} ${assigned ? 'assigned' : ''} ${done ? 'done' : ''} ${eligible ? 'eligible' : ''}`}
              title={`${txLabel(u)} · ${SECTION_LABELS[u.section]} · ${u.model ?? 'COTS GPS'} (${u.gpsType ?? '?'})${assigned ? ` — ${u.assignedSlotId === SWIFT_HOP_SLOT ? 'Swift hop' : `${u.assignedMhz} MHz`} (drag to move)` : done ? ' — surrendered' : ' — drag onto a slot, or click me then a slot'}`}
              onClick={() => onUnitClick(row.rocket.id, u)}
            >
              <b className="fq-tx">{u.txNumber ?? '—'}</b> {SECTION_LABELS[u.section].slice(0, 4).toUpperCase()} · {gpsShort[u.gpsType ?? 'Other']}
              {assigned && <em>{u.assignedSlotId === SWIFT_HOP_SLOT ? 'HOP' : u.assignedMhz}</em>}
              {done && <em>✓ surr.</em>}
            </button>
          );
        })}
        {row.sradUnits.map((u) => (
          <span key={u.id} className={`fq-unit srad ${u.surrenderedAt ? 'done' : u.assignedMhz ? 'assigned' : ''}`}
            title={`SRAD ${txLabel(u)} · ${u.bandwidthMhz ?? '?'} MHz BW — set its center on the SRAD line`}>
            <b className="fq-tx">{u.txNumber ?? '—'}</b> SRAD · {u.bandwidthMhz} MHz
            {u.assignedMhz && !u.surrenderedAt && <em>@ {u.assignedMhz}</em>}
          </span>
        ))}
        {row.highUnits.map((u) => (
          <span key={u.id} className={`fq-unit high ${u.surrenderedAt ? 'done' : ''}`} title={`${txLabel(u)} · ${u.model ?? ''} · ${u.bandGhz} GHz · ${u.power ?? ''}`}>
            <b className="fq-tx">{u.txNumber ?? '—'}</b> {u.bandGhz} GHz
          </span>
        ))}
      </div>
    </div>
  );
}

const fqStageLabel = (s: string) =>
  s === 'on_deck' ? 'ON DECK' : s === 'on_pad' ? 'ON PAD' : s === 'launched' ? 'IN FIELD' : s === 'ffsr_complete' ? 'QUEUE' : s === 'recovered' ? 'RETURN FREQ' : s.toUpperCase();

export function FreqBoardView({ state }: { state: EventState }) {
  const mayFly = useCan('flight.write');
  const mayTeam = useCan('team.edit');
  const mayEdit = mayFly || mayTeam || new URLSearchParams(window.location.search).has('practice');
  const model = useMemo(() => freqBoard(state), [state]);
  const [pending, setPending] = useState<Pending>(null);
  const [drag, setDrag] = useState<DragUnit>(null);

  // Fuzzy team search over the desk's team rail (on-deck / in-field / queued).
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRows = useMemo(() => {
    const seen = new Set<string>();
    return [...model.onDeck, ...model.inField, ...model.queued].filter((r) => (seen.has(r.team.id) ? false : (seen.add(r.team.id), true)));
  }, [model.onDeck, model.inField, model.queued]);
  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return [] as { row: FreqTeamRow; score: number }[];
    return searchRows
      .map((row) => ({ row, score: scoreTeam(row.team, q) }))
      .filter((x): x is { row: FreqTeamRow; score: number } => x.score != null)
      .sort((a, b) => b.score - a.score);
  }, [query, searchRows]);
  const matchIds = query.trim() ? new Set(matches.map((m) => m.row.team.id)) : null;
  const topMatchId = matches[0]?.row.team.id;
  const scrollToTeam = (teamId: string) => {
    const el = wrapRef.current?.querySelector(`.fq-team[data-team-id="${teamId}"]`) as HTMLElement | null;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('fq-flash');
    window.setTimeout(() => el.classList.remove('fq-flash'), 1600);
  };
  useEffect(() => {
    if (!topMatchId) return;
    const t = window.setTimeout(() => scrollToTeam(topMatchId), 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topMatchId]);

  // Esc cancels whatever's mid-assignment.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPending(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const doAssign = (rocketId: string, unit: RadioUnit, slot: FreqSlotCell) => {
    if (!unitFitsSlot(unit, slot)) return false;
    FreqService.assignCots(rocketId, unit.id, slot.id, slot.mhz);
    return true;
  };
  const doHop = (rocketId: string, unit: RadioUnit) => {
    if (unit.gpsType !== 'Swift') return false;
    FreqService.assignCots(rocketId, unit.id, SWIFT_HOP_SLOT);
    return true;
  };

  // Click a tracker: complete an armed slot, or (de)select the tracker.
  const onUnitClick = (rocketId: string, unit: RadioUnit) => {
    if (pending?.type === 'slot' && doAssign(rocketId, unit, pending.slot)) setPending(null);
    else setPending(pending?.type === 'unit' && pending.unit.id === unit.id ? null : { type: 'unit', rocketId, unit });
  };

  // Click a slot: release if held, complete a held tracker, or arm the slot.
  const onSlotClick = (slot: FreqSlotCell) => {
    if (slot.holder) {
      FreqService.release(slot.holder.rocket.id, slot.holder.unit.id);
      setPending(null);
      return;
    }
    if (slot.blocked) return;
    if (pending?.type === 'unit' && doAssign(pending.rocketId, pending.unit, slot)) setPending(null);
    else setPending(pending?.type === 'slot' && pending.slot.id === slot.id ? null : { type: 'slot', slot });
  };

  const onHopClick = () => {
    if (pending?.type === 'unit' && doHop(pending.rocketId, pending.unit)) setPending(null);
  };

  // Drag: the active unit is whatever's being dragged, else the pending unit.
  const activeUnit = drag ?? (pending?.type === 'unit' ? { rocketId: pending.rocketId, unit: pending.unit } : null);
  const activeIsSwift = activeUnit?.unit.gpsType === 'Swift';
  const armed = pending?.type === 'slot' ? pending.slot : null;
  const selecting = !!activeUnit || !!armed;

  const eligibleForArmed = (u: RadioUnit) =>
    !!armed && !u.surrenderedAt && u.gpsType !== 'Swift' && slotKindsFor(u.gpsType).includes(armed.kind);

  const dropOnSlot = (slot: FreqSlotCell) => {
    if (drag && doAssign(drag.rocketId, drag.unit, slot)) setPending(null);
    setDrag(null);
  };
  const dropOnHop = () => {
    if (drag && doHop(drag.rocketId, drag.unit)) setPending(null);
    setDrag(null);
  };

  // Group slot cells by frequency column for the banner-style grid.
  const columns = useMemo(() => {
    const by = new Map<number, typeof model.slots>();
    for (const slot of model.slots) {
      if (!by.has(slot.mhz)) by.set(slot.mhz, []);
      by.get(slot.mhz)!.push(slot);
    }
    return [...by.entries()].sort(([a], [b]) => a - b);
  }, [model.slots]);

  // SRAD number line geometry: lanes so overlapping spans stay readable.
  const sradLanes = useMemo(() => {
    const lanes: { hi: number }[] = [];
    return model.srad
      .slice()
      .sort((a, b) => a.loMhz - b.loMhz)
      .map((p) => {
        let lane = lanes.findIndex((l) => l.hi <= p.loMhz + 1e-9);
        if (lane === -1) {
          lanes.push({ hi: p.hiMhz });
          lane = lanes.length - 1;
        } else {
          lanes[lane].hi = p.hiMhz;
        }
        return { ...p, lane };
      });
  }, [model.srad]);
  const laneCount = Math.max(1, ...sradLanes.map((p) => p.lane + 1));
  const sradPct = (mhz: number) =>
    ((mhz - BAND_33.sradMin) / (BAND_33.sradMax - BAND_33.sradMin)) * 100;

  // All SRAD units of the teams the desk cares about (for center-freq entry).
  const sradEntryRows = [...model.onDeck, ...model.inField].flatMap((row) =>
    row.sradUnits.filter((u) => !u.surrenderedAt).map((u) => ({ row, u })),
  );

  const highRows = (rows: FreqTeamRow[]) =>
    rows.flatMap((row) => row.highUnits.filter((u) => !u.surrenderedAt).map((u) => ({ row, u })));
  const onDeckHigh = highRows(model.onDeck);
  const inFieldHigh = highRows(model.inField);
  const bandConflicts = new Set(
    HIGH_BANDS.filter((b) => onDeckHigh.filter(({ u }) => u.bandGhz === b).length > 1).map(String),
  );

  const holderLabel = (h?: FreqUnitRef) =>
    h ? `#${h.team.teamNumber} ${SECTION_LABELS[h.unit.section].slice(0, 4)}` : '';

  const teamRowProps = {
    activeUnitId: activeUnit?.unit.id,
    isEligible: eligibleForArmed,
    matchIds,
    onUnitClick,
    onUnitDragStart: (rocketId: string, unit: RadioUnit) => setDrag({ rocketId, unit }),
    onUnitDragEnd: () => setDrag(null),
  };

  // Status-bar copy for the current step.
  let bar: { tone: string; text: string } | null = null;
  if (activeUnit) {
    const u = activeUnit.unit;
    const kinds = u.gpsType === 'Swift' ? 'the Swift hop pool' : slotKindsFor(u.gpsType).map((k) => `${k} slot`).join(' or ');
    bar = { tone: 'unit', text: !kinds ? `${txLabel(u)} is not a Featherweight, AIM, Fluctus or Swift tracker, so it has no slot on this grid. Set its tracker type on the team's flight information.` : `Placing ${txLabel(u)} · ${SECTION_LABELS[u.section]} · ${u.gpsType ?? 'COTS'} — drop it on ${kinds}, or click a highlighted target.` };
  } else if (armed) {
    bar = { tone: 'slot', text: `Slot ${armed.kind} ${armed.mhz.toFixed(1)} MHz armed — click a highlighted tracker to fill it.` };
  }

  return (
    <div className="fq-wrap" ref={wrapRef}
      onClickCapture={(ev) => { if (!mayEdit && !(ev.target as HTMLElement).closest('.fq-search')) { ev.preventDefault(); ev.stopPropagation(); } }}
      onDragStartCapture={(ev) => { if (!mayEdit) { ev.preventDefault(); ev.stopPropagation(); } }}
      onBlurCapture={(ev) => { if (!mayEdit && !(ev.target as HTMLElement).closest('.fq-search')) ev.stopPropagation(); }}
      onChangeCapture={(ev) => { if (!mayEdit && !(ev.target as HTMLElement).closest('.fq-search')) { ev.preventDefault(); ev.stopPropagation(); } }}>
      {!mayEdit && <p>Viewing only · frequency assignments require an event operator role.</p>}
      <div className="fq-search">
        <svg className="fq-search-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden>
          <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            d="M10.5 3a7.5 7.5 0 1 0 4.7 13.4l4.7 4.7M10.5 3a7.5 7.5 0 0 1 5.3 12.8" />
        </svg>
        <input
          className="fq-search-input"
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
            <span className="fq-search-count">{matches.length ? `${matches.length} match${matches.length === 1 ? '' : 'es'}` : 'no matches on the desk'}</span>
            <button className="fq-search-clear" onClick={() => setQuery('')} aria-label="Clear search">×</button>
          </>
        )}
        {query && matches.length > 0 && (
          <ul className="fq-search-results">
            {matches.slice(0, 10).map((m) => (
              <li key={m.row.team.id}>
                <button onClick={() => scrollToTeam(m.row.team.id)}>
                  <span className="fq-num">#{m.row.team.teamNumber}</span>
                  <span className="fq-search-name" title={m.row.team.universityName}>{m.row.team.teamName}</span>
                  <span className="fq-search-stage">{fqStageLabel(m.row.stage)}</span>
                </button>
              </li>
            ))}
            {matches.length > 10 && <li className="fq-search-more">+{matches.length - 10} more…</li>}
          </ul>
        )}
      </div>

      <div className="fq-note">
        Pre-populated from PR 3 · every transmitter carries its <b>TX number</b> · 70cm is coordinated
        offline before the event · pit channel {BAND_33.pitChannels.join(' / ')} MHz
      </div>

      {!state.rockets.some((r) => r.radios?.length) && (
        <div className="fq-note fq-warn" role="status">
          No transmitters are on file for any team, so there is nothing to assign yet. They come from Progress Report 3:
          import it with <code>scripts/ingest-progress-report.mjs</code>.
        </div>
      )}

      <div className={`fq-assignbar ${bar ? `on tone-${bar.tone}` : ''}`} role="status">
        {bar ? (
          <>
            <span className="fq-assignbar-dot" />
            <span className="fq-assignbar-text">{bar.text}</span>
            <button className="fq-cancel" onClick={() => setPending(null)}>Cancel (Esc)</button>
          </>
        ) : (
          <span className="fq-assignbar-idle">
            Assign a 33cm COTS tracker three ways — <b>drag</b> it onto a slot, <b>click a tracker then a slot</b>,
            or <b>click a slot then a tracker</b>. Click a filled slot to release it.
          </span>
        )}
      </div>

      <div className="fq-top">
        {/* ---- who needs frequencies ---- */}
        <section className="fq-teams">
          <h4>ON DECK &amp; ON THE PADS — assign before travel</h4>
          {model.onDeck.length === 0 && <div className="fq-empty">no salvo built yet</div>}
          {model.onDeck.map((row) => (
            <TeamRowCard key={row.team.id} row={row} {...teamRowProps} />
          ))}
          <h4>IN THE FIELD — freqs still hot</h4>
          {model.inField.length === 0 && <div className="fq-empty">nothing outstanding</div>}
          {model.inField.map((row) => (
            <TeamRowCard key={row.team.id} row={row} {...teamRowProps} />
          ))}
          <details className="fq-preassign">
            <summary>Complete — pre-assign case-by-case if spectrum allows ({model.queued.length})</summary>
            <p className="fq-preassign-note">
              Teams that passed FFSR and are waiting to queue. Assigning early gives a team time to reprogram —
              do it only when a slot is genuinely free.
            </p>
            {model.queued.length === 0 && <div className="fq-empty">no teams in the queue</div>}
            {model.queued.map((row) => (
              <TeamRowCard key={row.team.id} row={row} {...teamRowProps} />
            ))}
          </details>
        </section>

        {/* ---- 33cm COTS slot banner ---- */}
        <section className="fq-cots">
          <h4>
            33cm COTS · {BAND_33.cotsMin}–{BAND_33.cotsMax} MHz
            <span className="fq-hint">
              FW = A+B timing (two per frequency) · a used FW blocks that frequency’s AIM/Fluctus, and vice-versa
            </span>
          </h4>
          <div className={`fq-grid ${selecting ? 'selecting' : ''}`}>
            {columns.map(([mhz, slots]) => (
              <div className="fq-fcol" key={mhz}>
                <div className="fq-fmhz">{mhz.toFixed(1)}</div>
                {slots.map((slot) => {
                  const target = !!activeUnit && !activeIsSwift && unitFitsSlot(activeUnit.unit, slot);
                  const mine = slot.holder?.unit.id === activeUnit?.unit.id;
                  const isArmed = armed?.id === slot.id;
                  return (
                    <button
                      key={slot.id}
                      disabled={!!slot.blocked}
                      onDragOver={(ev) => { if (target) ev.preventDefault(); }}
                      onDrop={(ev) => { ev.preventDefault(); dropOnSlot(slot); }}
                      className={`fq-slot k-${slot.kind.replace('-', '').toLowerCase()} ${slot.holder ? 'held' : ''} ${slot.blocked ? 'blocked' : ''} ${target ? 'target' : ''} ${isArmed ? 'armed' : ''} ${mine ? 'mine' : ''}`}
                      title={
                        slot.holder
                          ? `${slot.kind} ${mhz} — #${slot.holder.team.teamNumber} ${slot.holder.team.teamName} (${SECTION_LABELS[slot.holder.unit.section]}) — click to release`
                          : slot.blocked
                            ? `${slot.kind} ${mhz} — NOT AVAILABLE: this frequency is taken by the ${slot.kind.startsWith('FW') ? 'AIM/Fluctus' : 'FW'} unit`
                            : `${slot.kind} ${mhz} — open (drop a tracker, or click)`
                      }
                      onClick={() => onSlotClick(slot)}
                    >
                      <span className="fq-slot-kind">{slot.kind}</span>
                      <span className="fq-slot-holder">{slot.holder ? holderLabel(slot.holder) : slot.blocked ? 'n/a' : isArmed ? '⌾' : '·'}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="fq-fcol swift">
              <div className="fq-fmhz">SWIFT</div>
              <button
                className={`fq-slot k-swift ${activeIsSwift ? 'target' : ''}`}
                onDragOver={(ev) => { if (activeIsSwift) ev.preventDefault(); }}
                onDrop={(ev) => { ev.preventDefault(); dropOnHop(); }}
                title="Swifts hop within the COTS band — drop a Swift here (no fixed slot)"
                onClick={onHopClick}
              >
                <span className="fq-slot-kind">HOP POOL</span>
                <span className="fq-slot-holder">{model.swiftHoppers.length} hopping</span>
              </button>
              {model.swiftHoppers.map((h) => (
                <button key={h.unit.id} className="fq-slot k-swift held" title={`#${h.team.teamNumber} ${h.team.teamName} — click to release`}
                  onClick={() => FreqService.release(h.rocket.id, h.unit.id)}>
                  <span className="fq-slot-holder">{holderLabel(h)}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* ---- 33cm SRAD number line ---- */}
      <section className="fq-srad">
        <h4>
          33cm SRAD · {BAND_33.sradMin}–{BAND_33.sradMax} MHz
          <span className="fq-hint">overlaps allowed (shown hatched) · range extends to 912 so 10 MHz hoppers fit</span>
        </h4>
        <div className="fq-line" style={{ height: `${laneCount * 26 + 34}px` }}>
          {Array.from({ length: Math.round(BAND_33.sradMax - BAND_33.sradMin) + 1 }, (_, i) => {
            const mhz = BAND_33.sradMin + i;
            return (
              <div className="fq-tick" key={mhz} style={{ left: `${sradPct(mhz)}%` }}>
                <span>{mhz}</span>
              </div>
            );
          })}
          {sradLanes.map((p) => (
            <div
              key={p.unit.id}
              className={`fq-span ${p.overlaps ? 'overlap' : ''}`}
              style={{
                left: `${sradPct(Math.max(p.loMhz, BAND_33.sradMin))}%`,
                width: `${Math.max(0.7, sradPct(Math.min(p.hiMhz, BAND_33.sradMax)) - sradPct(Math.max(p.loMhz, BAND_33.sradMin)))}%`,
                top: `${p.lane * 26 + 22}px`,
              }}
              title={`#${p.team.teamNumber} ${p.team.teamName} · ${txLabel(p.unit)} · ${p.centerMhz} MHz ± ${(p.unit.bandwidthMhz ?? 0) / 2}${p.overlaps ? ' — OVERLAPS another transmitter' : ''}`}
            >
              #{p.team.teamNumber}·{p.centerMhz}
            </div>
          ))}
        </div>
        <div className="fq-sradlist">
          {sradEntryRows.length === 0 && <div className="fq-empty">no SRAD 900 MHz transmitters among on-deck / in-field teams</div>}
          {sradEntryRows.map(({ row, u }) => (
            <div className="fq-sradrow" key={u.id}>
              <span className="fq-num">#{row.team.teamNumber}</span>
              <span className="fq-name">{row.team.teamName}</span>
              <span className="fq-dim">{txLabel(u)} · {u.bandwidthMhz ?? '?'} MHz BW · {SECTION_LABELS[u.section]}</span>
              <input
                key={`${u.id}-${u.assignedMhz ?? ''}`}
                className="fq-in"
                type="number"
                step="0.1"
                min={BAND_33.sradMin}
                max={BAND_33.sradMax}
                placeholder="center"
                defaultValue={u.assignedMhz ?? ''}
                aria-label={`Center frequency for ${row.team.teamName} ${txLabel(u)}`}
                onBlur={(ev) => {
                  const v = ev.currentTarget.value ? Number(ev.currentTarget.value) : undefined;
                  if (v !== u.assignedMhz) FreqService.setSradCenter(row.rocket.id, u.id, v);
                }}
              />
              <span className="fq-dim">MHz</span>
            </div>
          ))}
        </div>
      </section>

      {/* ---- 1.2–5.8 GHz deconfliction ---- */}
      <section className="fq-highband">
        <h4>
          1.2–5.8 GHz · on-deck salvo
          <span className="fq-hint">no hard allocation — call the teams sharing a band together and negotiate; ⚠ = shared band</span>
        </h4>
        <HighTable rows={onDeckHigh} conflicts={bandConflicts} />
        <details>
          <summary>In the field — reference ({inFieldHigh.length}) · can't deconflict everyone, but you can see them</summary>
          <HighTable rows={inFieldHigh} conflicts={new Set()} />
        </details>
      </section>
    </div>
  );
}

function HighTable({
  rows,
  conflicts,
}: {
  rows: { row: FreqTeamRow; u: RadioUnit }[];
  conflicts: Set<string>;
}) {
  if (!rows.length) return <div className="fq-empty">no 1.2–5.8 GHz radios declared</div>;
  return (
    <div className="fq-tablewrap">
      <table className="fq-table">
        <thead>
          <tr>
            <th>Team</th>
            {HIGH_BANDS.map((b) => (
              <th key={b} className={conflicts.has(String(b)) ? 'conflict' : ''}>
                {b}{conflicts.has(String(b)) ? ' ⚠' : ''}
              </th>
            ))}
            <th>TX</th>
            <th>LV/T/O</th>
            <th>Section</th>
            <th>Radio</th>
            <th>BW MHz</th>
            <th>Power</th>
            <th>Mode</th>
            <th>Programming & frequency selection options</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, u }) => (
            <tr key={u.id}>
              <td className="fq-tteam">#{row.team.teamNumber} · {row.team.universityName || row.team.teamName}</td>
              {HIGH_BANDS.map((b) => (
                <td key={b} className={`fq-band ${u.bandGhz === b ? (conflicts.has(String(b)) ? 'on conflict' : 'on') : ''}`}>
                  {u.bandGhz === b ? '●' : ''}
                </td>
              ))}
              <td className="mono">{u.txNumber ?? ''}</td>
              <td>{u.lvto ?? ''}</td>
              <td>{SECTION_LABELS[u.section]}</td>
              <td>{u.model ?? ''}</td>
              <td>{u.bandwidthMhz ?? ''}</td>
              <td>{u.power ?? ''}</td>
              <td>{u.mode ?? ''}</td>
              <td className="fq-opts">{u.options ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FreqTab({ state }: { state: EventState }) {
  return <FreqBoardView state={state} />;
}
