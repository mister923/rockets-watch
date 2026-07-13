import { useMemo, useState } from 'react';
import type { EventState, RadioUnit } from '../../eventData/types';
import {
  BAND_33,
  HIGH_BANDS,
  SECTION_LABELS,
  SWIFT_HOP_SLOT,
  freqBoard,
  slotKindsFor,
  type FreqTeamRow,
  type FreqUnitRef,
} from '../../eventData/frequencyPlan';
import { FreqService } from '../../eventData/freqService';
import '../../styles/freq.css';

/**
 * /freq — the frequency desk. Three jobs, per the stakeholder's walkthrough of
 * Kevin Small's 2025 banner:
 *
 *   1 · 33cm COTS: a fixed slot grid (FW channels with A/B timing = two teams
 *       per frequency; AIM + Fluctus columns reserved where their defaults
 *       overlap the FW grid; Swifts hop the band). Click a team's tracker,
 *       then click a slot. Surrendered slots return to the pool.
 *   2 · 33cm SRAD: a number line (902–912 MHz — extended so 10 MHz hoppers
 *       fit). Type a center frequency to shoehorn a transmitter in among the
 *       others; overlaps are allowed but shown.
 *   3 · 1.2–5.8 GHz: no hard allocation (not enough spectrum) — the desk gets
 *       the on-deck teams' declared radios per band to negotiate live, plus
 *       the in-field list for reference.
 *
 * Everything is pre-populated from PR 3 (sections, GPS type, radios, BW,
 * power, modes, programming options). 70cm is handled offline pre-event, so
 * it does not appear here.
 */

type Sel = { rocketId: string; unit: RadioUnit } | null;

const gpsShort: Record<string, string> = { FW: 'FW', Swift: 'SWIFT', AIM: 'AIM', Fluctus: 'FLUX', Other: 'OTHER' };

function TeamRowCard({
  row,
  sel,
  onPick,
}: {
  row: FreqTeamRow;
  sel: Sel;
  onPick: (rocketId: string, unit: RadioUnit) => void;
}) {
  return (
    <div className={`fq-team fq-stage-${row.stage}`}>
      <div className="fq-team-top">
        <span className="fq-num">#{row.team.teamNumber}</span>
        <span className="fq-name" title={`${row.team.teamName} · ${row.team.universityName}`}>{row.team.teamName}</span>
        <span className="fq-stagechip">{row.stage === 'on_deck' ? 'ON DECK' : row.stage === 'on_pad' ? 'ON PAD' : row.stage === 'launched' ? 'IN FIELD' : 'NOT REC'}</span>
      </div>
      <div className="fq-units">
        {row.cotsUnits.map((u) => {
          const active = sel?.unit.id === u.id;
          const done = !!u.surrenderedAt;
          const assigned = !!u.assignedSlotId && !done;
          return (
            <button
              key={u.id}
              className={`fq-unit ${active ? 'sel' : ''} ${assigned ? 'assigned' : ''} ${done ? 'done' : ''}`}
              title={`${SECTION_LABELS[u.section]} · ${u.model ?? 'COTS GPS'} (${u.gpsType ?? '?'})${assigned ? ` — ${u.assignedSlotId === SWIFT_HOP_SLOT ? 'Swift hop' : `${u.assignedMhz} MHz`}` : done ? ' — surrendered' : ' — click, then click a slot'}`}
              onClick={() => onPick(row.rocket.id, u)}
            >
              {SECTION_LABELS[u.section].slice(0, 4).toUpperCase()} · {gpsShort[u.gpsType ?? 'Other']}
              {assigned && <em>{u.assignedSlotId === SWIFT_HOP_SLOT ? 'HOP' : u.assignedMhz}</em>}
              {done && <em>✓ surr.</em>}
            </button>
          );
        })}
        {row.sradUnits.map((u) => (
          <span key={u.id} className={`fq-unit srad ${u.surrenderedAt ? 'done' : u.assignedMhz ? 'assigned' : ''}`}
            title={`SRAD TX ${u.txNumber ?? ''} · ${u.bandwidthMhz ?? '?'} MHz BW — set its center on the SRAD line`}>
            SRAD {u.txNumber} · {u.bandwidthMhz} MHz
            {u.assignedMhz && !u.surrenderedAt && <em>@ {u.assignedMhz}</em>}
          </span>
        ))}
        {row.highUnits.map((u) => (
          <span key={u.id} className={`fq-unit high ${u.surrenderedAt ? 'done' : ''}`} title={`${u.model ?? ''} · ${u.bandGhz} GHz · ${u.power ?? ''}`}>
            {u.bandGhz} GHz
          </span>
        ))}
      </div>
    </div>
  );
}

export function FreqBoardView({ state }: { state: EventState }) {
  const model = useMemo(() => freqBoard(state), [state]);
  const [sel, setSel] = useState<Sel>(null);

  const pick = (rocketId: string, unit: RadioUnit) => {
    setSel((cur) => (cur?.unit.id === unit.id ? null : { rocketId, unit }));
  };

  const selKinds = sel ? slotKindsFor(sel.unit.gpsType) : [];
  const selIsSwift = sel?.unit.gpsType === 'Swift';

  const assign = (slotId: string, mhz?: number) => {
    if (!sel) return;
    FreqService.assignCots(sel.rocketId, sel.unit.id, slotId, mhz);
    setSel(null);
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

  return (
    <div className="fq-wrap">
      <div className="fq-note">
        Pre-populated from PR 3 · 70cm is coordinated offline before the event · pit channels{' '}
        {BAND_33.pitChannels.join(' / ')} MHz
      </div>

      <div className="fq-top">
        {/* ---- who needs frequencies ---- */}
        <section className="fq-teams">
          <h4>ON DECK — assign before travel</h4>
          {model.onDeck.length === 0 && <div className="fq-empty">no salvo built yet</div>}
          {model.onDeck.map((row) => (
            <TeamRowCard key={row.team.id} row={row} sel={sel} onPick={pick} />
          ))}
          <h4>IN THE FIELD — freqs still hot</h4>
          {model.inField.length === 0 && <div className="fq-empty">nothing outstanding</div>}
          {model.inField.map((row) => (
            <TeamRowCard key={row.team.id} row={row} sel={sel} onPick={pick} />
          ))}
        </section>

        {/* ---- 33cm COTS slot banner ---- */}
        <section className="fq-cots">
          <h4>
            33cm COTS · {BAND_33.cotsMin}–{BAND_33.cotsMax} MHz
            <span className="fq-hint">
              {sel
                ? selIsSwift
                  ? 'Swift selected — Swifts hop the band: use the hop pool →'
                  : `pick a ${selKinds.join(' / ')} slot for the highlighted tracker`
                : 'click a team tracker on the left, then a slot here · FW = A+B timing, two per frequency'}
            </span>
          </h4>
          <div className="fq-grid">
            {columns.map(([mhz, slots]) => (
              <div className="fq-fcol" key={mhz}>
                <div className="fq-fmhz">{mhz.toFixed(1)}</div>
                {slots.map((slot) => {
                  const compatible = sel && !selIsSwift && selKinds.includes(slot.kind);
                  const mine = slot.holder?.unit.id === sel?.unit.id;
                  return (
                    <button
                      key={slot.id}
                      className={`fq-slot k-${slot.kind.replace('-', '').toLowerCase()} ${slot.holder ? 'held' : ''} ${compatible && !slot.holder ? 'target' : ''} ${mine ? 'mine' : ''}`}
                      title={
                        slot.holder
                          ? `${slot.kind} ${mhz} — #${slot.holder.team.teamNumber} ${slot.holder.team.teamName} (${SECTION_LABELS[slot.holder.unit.section]}) — click to release`
                          : `${slot.kind} ${mhz} — open`
                      }
                      onClick={() => {
                        if (slot.holder) FreqService.release(slot.holder.rocket.id, slot.holder.unit.id);
                        else if (compatible) assign(slot.id, mhz);
                      }}
                    >
                      <span className="fq-slot-kind">{slot.kind}</span>
                      <span className="fq-slot-holder">{slot.holder ? holderLabel(slot.holder) : '·'}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="fq-fcol swift">
              <div className="fq-fmhz">SWIFT</div>
              <button
                className={`fq-slot k-swift ${selIsSwift ? 'target' : ''}`}
                title="Swifts hop within the COTS band — no fixed slot, no observed interference"
                onClick={() => selIsSwift && assign(SWIFT_HOP_SLOT)}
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
              title={`#${p.team.teamNumber} ${p.team.teamName} · TX ${p.unit.txNumber ?? ''} · ${p.centerMhz} MHz ± ${(p.unit.bandwidthMhz ?? 0) / 2}${p.overlaps ? ' — OVERLAPS another transmitter' : ''}`}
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
              <span className="fq-dim">TX {u.txNumber ?? '—'} · {u.bandwidthMhz ?? '?'} MHz BW · {SECTION_LABELS[u.section]}</span>
              <input
                key={`${u.id}-${u.assignedMhz ?? ''}`}
                className="fq-in"
                type="number"
                step="0.1"
                min={BAND_33.sradMin}
                max={BAND_33.sradMax}
                placeholder="center"
                defaultValue={u.assignedMhz ?? ''}
                aria-label={`Center frequency for ${row.team.teamName} TX ${u.txNumber ?? ''}`}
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
