import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CategoryService, OPS_CATEGORIES, teamOpsCategory } from '../../../eventData/categories';
import { getEventStore } from '../../../eventData/EventStore';
import { SECTION_LABELS, SWIFT_HOP_SLOT } from '../../../eventData/frequencyPlan';
import { INITIAL_SAFETY_LABELS, SALVO_STAGE_LABELS, initialSafetyStatus, recoverySections, type SalvoEntry } from '../../../eventData/salvo';
import { SalvoService } from '../../../eventData/salvoService';
import { LaunchService, RocketService } from '../../../eventData/services';
import { TeamNoteService, teamNotes } from '../../../eventData/teamNotes';
import type { LaunchAssignment, RadioUnit, Rocket } from '../../../eventData/types';
import { RadioToggle, radioIsOut, useBoard } from './shared';

/**
 * Saves on blur, on Enter, a second after typing stops (text only), and when the
 * page is hidden or closed. Nothing typed waits for a button, so nothing typed
 * is lost by closing the panel. The draft stays local while the field has focus,
 * so a change arriving from another operator cannot overwrite it mid-word.
 */
function TextField({ label, value, save, numeric = false, disabled, className }: {
  label: string; value?: string | number; save: (value: string) => void; numeric?: boolean; disabled?: boolean; className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ draft, value, save });
  latest.current = { draft, value, save };
  const commit = () => {
    const now = latest.current;
    if (now.draft === null || now.draft === String(now.value ?? '')) return;
    if (numeric && now.draft !== '' && !(Number.isFinite(Number(now.draft)) && Number(now.draft) >= 0)) return;
    now.save(now.draft);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    if (draft === null || numeric) return;
    const timer = window.setTimeout(() => commitRef.current(), 1000);
    return () => window.clearTimeout(timer);
  }, [draft, numeric]);
  useEffect(() => {
    const onHide = () => commitRef.current();
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);
  return (
    <label className={`sv-field ${className ?? ''}`}><span>{label}</span>
      <input type={numeric ? 'number' : 'text'} min={numeric ? 0 : undefined} disabled={disabled} value={draft ?? value ?? ''}
        onChange={(ev) => setDraft(ev.target.value)} onBlur={() => { commit(); setDraft(null); }}
        onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.blur(); }} />
    </label>
  );
}

const Check = ({ label, checked, set, disabled }: { label: string; checked: boolean; set: (v: boolean) => void; disabled?: boolean }) => (
  <label className="sv-check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(ev) => set(ev.target.checked)} /> {label}</label>
);

const Row = ({ k, v }: { k: string; v?: ReactNode }) => (v == null || v === '' ? null : <div className="sv-dl-row"><dt>{k}</dt><dd>{v}</dd></div>);
const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : undefined);

/** Half-typed notes live in this browser until they are added, so a reload cannot lose one. */
function useNoteDraft(key: string): [string, (text: string) => void] {
  const [draft, setDraft] = useState(() => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } });
  return [draft, (text) => {
    setDraft(text);
    try { if (text) localStorage.setItem(key, text); else localStorage.removeItem(key); } catch { /* storage blocked: the note still saves when added */ }
  }];
}

const KIND: Record<string, string> = { cots_gps: 'COTS GPS', srad_900: 'SRAD 900', video: 'Video / Tele', telemetry: 'Video / Tele' };
const radioType = (u: RadioUnit) => (u.kind === 'cots_gps' ? u.gpsType ?? 'COTS' : u.kind === 'srad_900' ? `${u.bandwidthMhz ?? '?'} MHz BW` : u.bandGhz ? `${u.bandGhz} GHz` : '');
function radioAssigned(u: RadioUnit): string {
  if (u.surrenderedAt) return 'Surrendered';
  if (u.assignedSlotId === SWIFT_HOP_SLOT) return 'Swift hop';
  if (u.assignedMhz) return `${u.assignedMhz} MHz`;
  return u.assignedSlotId ? u.assignedSlotId.replace(/^(fw|aim|fluctus)-/, '').toUpperCase() : '–';
}

export function TeamPanel({ entry: e, onClose }: { entry: SalvoEntry; onClose: () => void }) {
  const { state, may } = useBoard();
  const { team, rocket, assignment: a, flight: f, pad } = e;
  const dialog = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useNoteDraft(`rw-note-draft:${state.eventId}:${team.id}`);
  const addNote = () => {
    if (!draft.trim()) return;
    TeamNoteService.add(team.id, draft, { name: '' });
    setDraft('');
  };
  // Closing keeps everything: blur commits the field in use, and a typed note is added.
  const close = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    addNote();
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); back?.focus?.({ preventScroll: true }); };
  }, []);

  const setRocket = (patch: Partial<Rocket>) => { if (rocket) RocketService.update(rocket.id, patch); else RocketService.create(team.id, patch); };
  const controls = rocket?.activeControlsFitted ?? (!!rocket?.activeControls?.trim() && !/^(no|none|n\/?a|false)\.?$/i.test(rocket.activeControls.trim()));
  const locked = !!a?.lockConfirmedAt;
  const notes = teamNotes(team.notes);
  const sections = f ? recoverySections(rocket, f, e.twoStage) : [];
  const radios = rocket?.radios ?? [];
  const ops = teamOpsCategory(team, rocket);
  const desk = may.fly || may.queue || may.pad;

  return (
    // Only a press that starts on the backdrop closes the panel. Selecting text and
    // letting go outside used to count as a click on it, and threw the note away.
    <div className="sv-modal-overlay" role="presentation" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) close(); }}>
      <div className="sv-modal" role="dialog" aria-modal="true" aria-label={`${team.teamName} information`} tabIndex={-1} ref={dialog}>
        <header className={`sv-modal-head sv-stage-${e.stage}`}>
          <div className="sv-modal-num">#{team.teamNumber}</div>
          <div className="sv-modal-title"><h2>{team.teamName}</h2>
            <div>{[team.universityName, [team.city, team.state, team.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</div></div>
          <span className="sv-chip sv-modal-stage">{SALVO_STAGE_LABELS[e.stage]}</span>
          <button type="button" className="sv-modal-close" onClick={close} aria-label="Close">×</button>
        </header>

        <div className="sv-modal-body">
          <section className="sv-modal-sec">
            <h3>Operations notes</h3>
            {notes.length > 0 && <ul className="sv-note-list">
              {notes.map((n) => (
                <li key={n.id} className="sv-note"><p>{n.text}</p><time>{clock(n.at)}</time>
                  {may.team && <button type="button" aria-label="Delete note" title="Delete note" onClick={() => TeamNoteService.remove(team.id, n.id)}>×</button>}
                </li>
              ))}
            </ul>}
            <div className="sv-note-compose">
              <textarea aria-label="Add note" placeholder="ADD NOTE (please include your name)" rows={2} value={draft} onChange={(ev) => setDraft(ev.target.value)}
                onKeyDown={(ev) => { if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { ev.preventDefault(); addNote(); } }} />
              <button type="button" className="sv-btn primary" disabled={!draft.trim()} onClick={addNote}>ADD NOTE</button>
            </div>
          </section>

          <section className="sv-modal-sec">
            <h3>General information – PR3</h3>
            <div className="sv-form">
              <TextField className="w3" label="Motor designation" disabled={!may.team} value={rocket?.motorDesignation} save={(v) => setRocket({ motorDesignation: v })} />
              <TextField className="w9" label="Brief launch announcement" disabled={!may.team} value={rocket?.launchAnnouncement} save={(v) => setRocket({ launchAnnouncement: v })} />
              <div className="sv-formrow w12">
                <Check label="Deployed payload" disabled={!may.team} checked={!!rocket?.deployedPayload} set={(v) => setRocket({ deployedPayload: v })} />
                <TextField label="Deployment location" disabled={!may.team} value={rocket?.payloadDeployment} save={(v) => setRocket({ payloadDeployment: v })} />
                <Check label="Active controls" disabled={!may.team} checked={controls} set={(v) => setRocket({ activeControlsFitted: v })} />
                <TextField label="Active controls" disabled={!may.team} value={rocket?.activeControls} save={(v) => setRocket({ activeControls: v })} />
              </div>
              <div className="sv-formrow w12">
                <Check label="SRAD altimeter controls charges" disabled={!may.team} checked={!!rocket?.sradChargeAltimeter} set={(v) => setRocket({ sradChargeAltimeter: v })} />
                <Check label="Live video equipped" disabled={!may.team} checked={!!rocket?.liveVideo} set={(v) => setRocket({ liveVideo: v })} />
                <RadioToggle entry={e} />
                <TextField label="Range radio serial number" disabled={!desk} value={a?.radioSerial} save={(v) => SalvoService.setLaunchInfo(team.id, { radioSerial: v || undefined })} />
              </div>
              <label className="sv-field w4"><span>Competition category</span>
                <select value={ops?.key ?? ''} disabled={!may.team} onChange={(ev) => CategoryService.setOps(team.id, ev.target.value)}>
                  {!ops && <option value="">Choose category</option>}
                  {OPS_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </label>
              <div className="sv-field w8"><span>Flyer of record</span><p>{team.flyerOfRecord || 'Not supplied'}</p></div>
            </div>
          </section>

          <section className="sv-modal-sec">
            <h3>Launch information</h3>
            <div className="sv-launchline">
              <span>Pad: <b>{pad?.label ?? 'Not assigned'}</b></span>
              <b className={locked ? 'sv-good' : ''}>{locked ? 'GPS LOCK ✓' : 'NO GPS LOCK'}</b>
              <button type="button" className="sv-btn small" disabled={!desk} onClick={() => SalvoService.toggleLock(team.id)}>Toggle Lock Status</button>
            </div>
            <dl className="sv-dl">
              <Row k="Say it" v={team.pronunciation || 'Not supplied'} />
              <Row k="Launch announcement" v={rocket?.launchAnnouncement || 'Not supplied'} />
            </dl>
            <div className="sv-form">
              <TextField className="w4" numeric label="Flight card declared altitude (ft)" disabled={!may.fly} value={f?.flightCardAltitudeFt ?? a?.flightCardAltitudeFt} save={(v) => {
                const flightCardAltitudeFt = v === '' ? undefined : Number(v);
                if (f) LaunchService.update(f.id, { flightCardAltitudeFt }); else SalvoService.setLaunchInfo(team.id, { flightCardAltitudeFt });
              }} />
              <label className="sv-field w4"><span>Live video connection – media desk</span>
                <select disabled={!may.media && !may.fly} value={a?.liveVideoStatus ?? 'unknown'}
                  onChange={(ev) => SalvoService.setLaunchInfo(team.id, { liveVideoStatus: ev.target.value as LaunchAssignment['liveVideoStatus'] })}>
                  <option value="unknown">Not checked</option><option value="connected">Connected</option><option value="no_signal">No signal</option>
                </select>
              </label>
            </div>
          </section>

          <section className="sv-modal-sec">
            <h3>Flight results</h3>
            {!f ? <p className="sv-quiet">These open once the rocket has launched.</p> : <div className="sv-form">
              <TextField className="w8" label="Flight result / observations" disabled={!may.fly} value={f.resultNotes} save={(v) => LaunchService.update(f.id, { resultNotes: v })} />
              <TextField className="w4" numeric label="Actual altitude (ft)" disabled={!may.fly} value={f.actualAltitudeFt} save={(v) => LaunchService.update(f.id, { actualAltitudeFt: v === '' ? undefined : Number(v), actualAltitude: v ? `${v} ft` : '' })} />
              <TextField className="w8" label="Damage summary" disabled={!may.fly} value={f.damageSummary} save={(v) => LaunchService.update(f.id, { damageSummary: v })} />
              <TextField className="w4" label="Rocket GPS coordinates" disabled={!may.fly} value={f.gpsCoordinates} save={(v) => LaunchService.update(f.id, { gpsCoordinates: v })} />
              {sections.map(({ section }) => (
                <TextField key={section} className="w4" label={`${SECTION_LABELS[section]} recovery radio serial number`} disabled={!may.fly} value={f.sectionRadios?.[section]?.serial}
                  save={(v) => getEventStore().update((s) => {
                    const flight = s.flights.find((x) => x.id === f.id);
                    if (flight) flight.sectionRadios = { ...flight.sectionRadios, [section]: { ...flight.sectionRadios?.[section], serial: v } };
                  })} />
              ))}
            </div>}
          </section>

          <div className="sv-modal-cols">
            <section className="sv-modal-sec"><h3>Rocket</h3><dl className="sv-dl">
              <Row k="Name" v={rocket?.rocketName} />
              <Row k="Propulsion" v={rocket?.propulsionType ?? rocket?.motorType} />
              <Row k="Motor class" v={rocket?.motorClass} />
              <Row k="Staging" v={rocket?.staging} />
              <Row k="Recovery" v={rocket?.recoverySystem} />
            </dl></section>
            <section className="sv-modal-sec"><h3>Launch status</h3><dl className="sv-dl">
              <Row k="Stage" v={SALVO_STAGE_LABELS[e.stage]} />
              <Row k="Initial safety" v={INITIAL_SAFETY_LABELS[initialSafetyStatus(state, a)]} />
              <Row k="FFSR finding" v={a?.ffsrFailedAt ? a.ffsrFailNote : undefined} />
              <Row k="GPS lock" v={locked ? `Confirmed ${clock(a?.lockConfirmedAt)}` : undefined} />
              <Row k="Launched" v={f ? clock(f.createdAt) : undefined} />
              <Row k="Range radio" v={radioIsOut(e) ? `Issued ${clock(a?.radioIssuedAt)}` : a?.radioReturnedAt ? `Returned ${clock(a.radioReturnedAt)}` : 'Not issued'} />
              <Row k="Recovery" v={sections.map((s) => `${SECTION_LABELS[s.section]}: ${s.state === 'in_hand' ? 'in hand' : s.state === 'out' ? 'crew out' : 'waiting'}`).join(' · ')} />
            </dl></section>
          </div>

          <section className="sv-modal-sec">
            <h3>Transmitters ({radios.length})</h3>
            {radios.length === 0 ? <p className="sv-quiet">None declared</p> : <div className="sv-modal-tablewrap"><table className="sv-modal-table">
              <thead><tr><th>TX</th><th>Section</th><th>Kind</th><th>Type</th><th>Assigned</th></tr></thead>
              <tbody>{radios.map((u) => (
                <tr key={u.id}><td>{u.txNumber ?? '–'}</td><td>{SECTION_LABELS[u.section]}</td><td>{KIND[u.kind] ?? u.kind}</td>
                  <td>{[radioType(u), u.model].filter(Boolean).join(' · ')}</td><td>{radioAssigned(u)}</td></tr>
              ))}</tbody>
            </table></div>}
          </section>
        </div>
      </div>
    </div>
  );
}
