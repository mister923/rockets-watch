import { useState } from 'react';
import type { SalvoEntry } from '../../eventData/salvo';
import { CATEGORIES, CategoryService, categoryLabel } from '../../eventData/categories';
import { getEventStore, nowISO } from '../../eventData/EventStore';
import { LaunchService, RocketService } from '../../eventData/services';
import { SalvoService } from '../../eventData/salvoService';
import { recoverySections } from '../../eventData/salvo';
import { useCan } from '../../lib/auth';
import type { LaunchAssignment, Rocket } from '../../eventData/types';

/** Blur commits avoid overwriting remote updates while somebody is typing. */
function TextField({ label, value, save, numeric = false }: { label: string; value?: string | number; save: (value: string) => void; numeric?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="in-field"><span>{label}</span><input type={numeric ? 'number' : 'text'} min={numeric ? 0 : undefined}
    value={draft ?? value ?? ''} onChange={(ev) => setDraft(ev.target.value)} onBlur={() => {
      if (draft !== null && draft !== String(value ?? '') && (!numeric || draft === '' || (Number.isFinite(Number(draft)) && Number(draft) >= 0))) save(draft);
      setDraft(null);
    }} /></label>;
}

export function FlightInformation({ entry: e }: { entry: SalvoEntry }) {
  const practice = new URLSearchParams(window.location.search).has('practice');
  const teamEdit = useCan('team.edit') || practice;
  const flightEdit = useCan('flight.write') || practice;
  const mediaEdit = useCan('graphics.control') || flightEdit;
  const { team, rocket, assignment: a, flight: f } = e;
  const setAssignment = (patch: Partial<LaunchAssignment>) => getEventStore().update((s) => {
    const row = s.assignments.find((x) => x.id === a?.id);
    if (row) Object.assign(row, patch, { updatedAt: nowISO() });
  });
  const setRocket = (patch: Partial<Rocket>) => { if (rocket) RocketService.update(rocket.id, patch); };
  const radio = !!a?.radioIssuedAt && !a.radioReturnedAt;
  return <>
    <fieldset className="sv-modal-sec" disabled={!teamEdit}>
      <h3>General information · PR3</h3>
      <dl className="sv-dl"><div className="sv-dl-row"><dt>Flyer of record</dt><dd>{team.flyerOfRecord || 'Not supplied'}</dd></div></dl>
      <label className="in-field"><span>Competition category</span><select value={team.category ?? ''} onChange={(ev) => CategoryService.set(team.id, ev.target.value, { force: true })}>
        <option value="">Not supplied</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c.id)}</option>)}
      </select></label>
      {rocket && <div className="in-grid">
        <label><input type="checkbox" checked={!!rocket.deployedPayload} onChange={(ev) => setRocket({ deployedPayload: ev.target.checked })} /> Deployed payload</label>
        <TextField label="Payload deployment (apogee / main / ground / tethered)" value={rocket.payloadDeployment} save={(v) => setRocket({ payloadDeployment: v })} />
        <TextField label="Active controls" value={rocket.activeControls} save={(v) => setRocket({ activeControls: v })} />
        <label><input type="checkbox" checked={!!rocket.sradChargeAltimeter} onChange={(ev) => setRocket({ sradChargeAltimeter: ev.target.checked })} /> SRAD altimeter controls charges</label>
        <label><input type="checkbox" checked={!!rocket.liveVideo} onChange={(ev) => setRocket({ liveVideo: ev.target.checked })} /> Live video equipped</label>
        <TextField label="Brief launch announcement" value={rocket.launchAnnouncement} save={(v) => setRocket({ launchAnnouncement: v })} />
      </div>}
    </fieldset>
    <section className="sv-modal-sec">
      <h3>Launch information · LCO / announcer</h3>
      <p>Pad: {e.pad?.label || 'Not assigned'} · {a?.lockConfirmedAt ? 'GPS LOCK confirmed · pad manager reported ready' : 'NO GPS LOCK confirmed'}</p>
      <p>Say it: {team.pronunciation || 'Not supplied'}</p><p>{rocket?.launchAnnouncement || 'Launch announcement not supplied'}</p>
      <p>RSO / safety / wind notes appear above. Updates from other operators appear while this panel is open.</p>
      <fieldset disabled={!flightEdit || !a} className="in-grid">
        <TextField label="Flight-card declared altitude (ft)" numeric value={f?.flightCardAltitudeFt ?? a?.flightCardAltitudeFt} save={(v) => {
          const value = v === '' ? undefined : Number(v);
          if (f) LaunchService.update(f.id, { flightCardAltitudeFt: value }); else setAssignment({ flightCardAltitudeFt: value });
        }} />
        <button className="sv-btn" onClick={() => a && SalvoService.setLock(a.id, !a.lockConfirmedAt)}>{a?.lockConfirmedAt ? 'CLEAR GPS LOCK' : 'CONFIRM GPS LOCK'}</button>
        <TextField label="Range radio serial number (optional)" value={a?.radioSerial} save={(v) => setAssignment({ radioSerial: v })} />
        <button className="sv-btn" onClick={() => a && (radio ? SalvoService.returnRadio(a.id) : SalvoService.issueRadio(a.id))}>{radio ? 'R · return range radio' : 'NR · issue range radio'}</button>
      </fieldset>
      <label className="in-field"><span>Live video connection · media desk</span><select disabled={!mediaEdit || !a} value={a?.liveVideoStatus ?? 'unknown'} onChange={(ev) => setAssignment({ liveVideoStatus: ev.target.value as LaunchAssignment['liveVideoStatus'] })}>
        <option value="unknown">Not checked</option><option value="connected">Connected</option><option value="no_signal">No signal</option>
      </select></label>
    </section>
    <fieldset disabled={!flightEdit || !f} className="sv-modal-sec">
      <h3>Flight results</h3>
      {!f && <p>Results become editable once a flight has been recorded.</p>}
      <div className="in-grid">
        <TextField label="Flight result / observations" value={f?.resultNotes} save={(v) => f && LaunchService.update(f.id, { resultNotes: v })} />
        <TextField label="Actual altitude (ft) · post-flight" numeric value={f?.actualAltitudeFt} save={(v) => f && LaunchService.update(f.id, { actualAltitudeFt: v === '' ? undefined : Number(v), actualAltitude: v ? `${v} ft` : '' })} />
        <TextField label="Damage summary · post-flight" value={f?.damageSummary} save={(v) => f && LaunchService.update(f.id, { damageSummary: v })} />
        <TextField label="Rocket GPS coordinates" value={f?.gpsCoordinates} save={(v) => f && LaunchService.update(f.id, { gpsCoordinates: v })} />
      </div>
      {f && recoverySections(e.group === 'multistage' ? { ...rocket!, staging: '2 stage' } : rocket, f).map((sec) => {
        const r = f.sectionRadios?.[sec.section];
        return <TextField key={sec.section} label={`${sec.section} recovery radio serial number (optional)`} value={r?.serial}
          save={(v) => getEventStore().update((s) => { const flight = s.flights.find((x) => x.id === f.id); if (flight) flight.sectionRadios = { ...flight.sectionRadios, [sec.section]: { ...flight.sectionRadios?.[sec.section], serial: v } }; })} />;
      })}
    </fieldset>
  </>;
}
