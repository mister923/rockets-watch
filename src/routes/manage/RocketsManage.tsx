import { useState } from 'react';
import type { EventState, Rocket } from '../../eventData/types';
import { RocketService, MediaService } from '../../eventData/services';
import { extractOrk, toRocketFields } from '../../ork';
import { putFile } from '../../lib/fileStore';
import { mediaUrl } from '../../eventData/selectors';
import { searchTeams } from '../../lib/fuzzy';
import { TeamSelect } from '../../components/TeamSelect';

/**
 * Rocket management (Competition Management console). Create a real, populated
 * rocket for a team — optionally parsed from an OpenRocket .ork — and edit its
 * specs + hero photo. The blank "+ ADD ROCKET" row in Launch Ops was inadequate.
 */

// Editable text fields shown per rocket (label + Rocket key).
const SPEC_FIELDS: [keyof Rocket, string][] = [
  ['rocketName', 'Rocket name'], ['expectedAltitude', 'Target apogee'], ['motorClass', 'Motor class'],
  ['motorType', 'Motor type'], ['length', 'Length'], ['diameter', 'Diameter'], ['weight', 'Weight'],
  ['propellantMass', 'Propellant mass'], ['recoverySystem', 'Recovery'], ['avionics', 'Avionics'],
  ['payload', 'Payload'], ['staging', 'Staging'], ['motorDesignation', 'Motor designation'],
  ['propulsionType', 'Propulsion type'], ['cotsOrSrad', 'COTS / SRAD'],
];

export function RocketsManage({ state }: { state: EventState }) {
  const [teamId, setTeamId] = useState<string | undefined>();
  const [rocketName, setRocketName] = useState('');
  const [orkFields, setOrkFields] = useState<Partial<Rocket> | null>(null);
  const [orkName, setOrkName] = useState<string | null>(null);
  const [orkBusy, setOrkBusy] = useState(false);
  const [orkErr, setOrkErr] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const teamName = (id: string) => state.teams.find((t) => t.id === id)?.teamName ?? id;

  const onOrk = async (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.ork')) { setOrkErr('Please upload an OpenRocket .ork file.'); return; }
    setOrkBusy(true); setOrkErr(null);
    try {
      const extract = extractOrk(new Uint8Array(await file.arrayBuffer()), file.name);
      const stored = await putFile(file, file.name, 'ork');
      setOrkFields({ ...toRocketFields(extract), ork: extract, orkFileKey: stored?.key, orkFileUrl: stored?.url, orkFileName: file.name });
      setOrkName(file.name);
      if (!rocketName && toRocketFields(extract).rocketName) setRocketName(String(toRocketFields(extract).rocketName));
    } catch (e) {
      setOrkErr(e instanceof Error ? e.message : 'Could not read that .ork file.');
    } finally {
      setOrkBusy(false);
    }
  };

  const create = () => {
    if (!teamId) return;
    RocketService.create(teamId, { rocketName: rocketName.trim() || `${teamName(teamId)} Rocket`, ...(orkFields ?? {}) });
    setRocketName(''); setOrkFields(null); setOrkName(null);
  };

  const shownRockets = (() => {
    if (!filter.trim()) return state.rockets;
    const ids = new Set(searchTeams(state.teams, filter).map((t) => t.id));
    return state.rockets.filter((r) => ids.has(r.teamId));
  })();

  return (
    <div className="cx-section">
      <div className="cx-card">
        <h2 style={{ marginTop: 0 }}>Add a rocket</h2>
        <p className="cx-section-desc">Pick a team, name the rocket, and optionally attach the OpenRocket file to auto-fill its specs.</p>
        <div className="cx-row" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
          <label className="cx-row"><span className="cx-muted">Team</span><TeamSelect teams={state.teams} value={teamId} onChange={setTeamId} placeholder="Search teams…" /></label>
          <input placeholder="Rocket name" value={rocketName} onChange={(e) => setRocketName(e.target.value)} style={{ minWidth: 200 }} />
          <label className="cx-btn ghost" style={{ cursor: 'pointer' }}>
            {orkBusy ? 'Reading…' : orkName ? `✓ ${orkName}` : 'Attach .ork'}
            <input type="file" accept=".ork" hidden onChange={(e) => void onOrk(e.target.files?.[0] ?? null)} />
          </label>
          <button className="cx-btn primary" disabled={!teamId} onClick={create}>Create rocket</button>
        </div>
        {orkErr && <p className="cx-muted" style={{ color: 'var(--gold-hover)' }}>⚠ {orkErr}</p>}
        {orkFields && (
          <p className="cx-muted">Parsed: {[orkFields.expectedAltitude, orkFields.motorType || orkFields.motorClass, orkFields.recoverySystem].filter(Boolean).join(' · ') || 'specs ready'}</p>
        )}
      </div>

      <div className="cx-card" style={{ marginTop: '1rem' }}>
        <div className="cx-row cx-between">
          <h2 style={{ margin: 0 }}>Rockets</h2>
          <input placeholder="Filter by team…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ minWidth: 220 }} />
        </div>
        {shownRockets.length === 0 ? (
          <p className="cx-empty">No rockets{filter.trim() ? ' match' : ' yet'}.</p>
        ) : (
          shownRockets.map((r) => <RocketRow key={r.id} rocket={r} state={state} teamName={teamName(r.teamId)} />)
        )}
      </div>
    </div>
  );
}

function RocketRow({ rocket, state, teamName }: { rocket: Rocket; state: EventState; teamName: string }) {
  const photoUrl = mediaUrl(state, rocket.rocketPhotoId, false);

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    const err = MediaService.validate({ type: file.type, size: file.size });
    if (err) { window.alert(err); return; }
    const stored = await putFile(file, file.name, 'image');
    if (!stored) { window.alert('Upload failed.'); return; }
    const m = MediaService.attach('rocket', rocket.id, 'rocket_photo', stored.url, { approvedForBroadcast: true, fileName: file.name, mimeType: file.type, byteSize: file.size });
    RocketService.update(rocket.id, { rocketPhotoId: m.id });
  };

  return (
    <details className="cx-card" style={{ marginTop: '0.75rem' }}>
      <summary>
        <strong>{rocket.rocketName}</strong> <span className="cx-muted">· {teamName}</span>
        {rocket.orkFileUrl && <span className="cx-muted"> · .ork attached</span>}
      </summary>
      <div className="cx-row" style={{ alignItems: 'flex-start', gap: '1rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 120 }}>
          {photoUrl ? <img src={photoUrl} alt={`${rocket.rocketName} photo`} loading="lazy" style={{ width: 120, borderRadius: 8 }} /> : <div className="cx-empty" style={{ width: 120, height: 90 }}>no photo</div>}
          <label className="cx-btn ghost sm" style={{ cursor: 'pointer', display: 'inline-block', marginTop: '0.4rem' }}>
            Photo<input type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        <div className="cx-stats" style={{ flex: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(200px,1fr))' }}>
          {SPEC_FIELDS.map(([key, label]) => (
            <label key={String(key)} className="cx-field-inline">
              <span className="cx-muted">{label}</span>
              <input
                defaultValue={rocket[key] == null ? '' : String(rocket[key])}
                onBlur={(e) => {
                  if (e.target.value !== String(rocket[key] ?? '')) RocketService.update(rocket.id, { [key]: e.target.value } as Partial<Rocket>);
                }}
              />
            </label>
          ))}
        </div>
      </div>
      {rocket.ork && (
        <p className="cx-muted" style={{ marginTop: '0.5rem' }}>
          OpenRocket: {[rocket.motorDesignation, rocket.totalImpulseNs ? `${rocket.totalImpulseNs} N·s` : null, rocket.liftoffWeightKg ? `${rocket.liftoffWeightKg} kg` : null].filter(Boolean).join(' · ')}
        </p>
      )}
    </details>
  );
}
