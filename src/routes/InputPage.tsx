import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEventState } from '../eventData/useEventState';
import {
  fetchVoiceCommands,
  applyVoiceCommand,
  dismissVoiceCommand,
  audioUrl,
  type VoiceCommand,
  type VoiceAction,
} from '../eventData/voiceCommands';
import {
  EventService,
  LaunchService,
  MediaService,
  PadService,
  PortalService,
  QueueService,
  RegistrationService,
  RocketService,
  TeamService,
} from '../eventData/services';
import {
  divisions,
  mediaById,
  pendingSubmissions,
  queueAssignments,
  teamById,
} from '../eventData/selectors';
import { getEventStore } from '../eventData/EventStore';
import { sendTeamApprovalEmail, teamEmails } from '../lib/email';
import { padsByGroup } from '../eventData/pads';
import { TeamSelect } from '../components/TeamSelect';
import { EventSelector } from '../components/EventSelector';
import { OpsTab } from './input/OpsTab';
import { Link } from 'react-router-dom';
import type {
  AssignmentStatus,
  EventState,
  Flight,
  FlightStatus,
  LaunchPad,
  PadStatus,
  PadGroup,
  RangeStatus,
  RecoveryStatus,
  Rocket,
  Team,
} from '../eventData/types';
import '../styles/input.css';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

// Launch Ops (field / control-room) tabs only. Pre-event registration, judging,
// scoring, rubrics, sessions, awards and fees now live in the light /manage console.
type Tab = 'teams' | 'rockets' | 'pads' | 'queue' | 'ops' | 'results' | 'voice' | 'range' | 'audit';

const TABS: { id: Tab; label: string }[] = [
  { id: 'teams', label: 'TEAMS' },
  { id: 'rockets', label: 'ROCKETS' },
  { id: 'pads', label: 'PADS' },
  { id: 'queue', label: 'QUEUE' },
  { id: 'ops', label: 'OPS' },
  { id: 'results', label: 'RESULTS' },
  { id: 'voice', label: 'VOICE' },
  { id: 'range', label: 'RANGE' },
  { id: 'audit', label: 'AUDIT' },
];

const PAD_STATUSES: PadStatus[] = ['open', 'assigned', 'loading', 'ready', 'hold', 'launched', 'scrubbed'];
const QUEUE_STATUSES: AssignmentStatus[] = ['on_deck', 'waiting', 'queued', 'launched', 'scrubbed', 'complete'];
const FLIGHT_STATUSES: FlightStatus[] = ['pending', 'launched', 'recovered', 'complete', 'scrubbed', 'failed'];
const RECOVERY_STATUSES: RecoveryStatus[] = [
  'pending',
  'in_progress',
  'recovered',
  'awaiting_data',
  'failed',
  'not_recovered',
];
const RANGE_STATUSES: RangeStatus[] = [
  'range_open',
  'range_hold',
  'loading_pad',
  'recovery',
  'wind_check',
  'weather_hold',
  'next_launch',
  'lunch_break',
  'awards_soon',
];

interface UploadResult {
  dataUrl: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
}

/** Read + validate an image File → returns null (and alerts) on rejection. */
async function readImageFile(file: File): Promise<UploadResult | null> {
  const err = MediaService.validate({ type: file.type, size: file.size });
  if (err) {
    window.alert(err);
    return null;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return { dataUrl, fileName: file.name, mimeType: file.type, byteSize: file.size };
}

function teamLabel(state: EventState, teamId?: string): string {
  const t = teamById(state, teamId);
  if (!t) return '— unknown —';
  return `${t.teamNumber ? `#${t.teamNumber} ` : ''}${t.teamName}`;
}

/** A text field bound directly to a service patch on blur (no local mirror). */
function Field(props: {
  label: string;
  value: string | undefined;
  onCommit: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? props.value ?? '';
  return (
    <label className="in-field">
      <span>{props.label}</span>
      <input
        type={props.type ?? 'text'}
        value={shown}
        placeholder={props.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== (props.value ?? '')) props.onCommit(draft);
          setDraft(null);
        }}
      />
    </label>
  );
}

function NumField(props: { label: string; value: number | undefined; onCommit: (v: number | undefined) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (props.value != null ? String(props.value) : '');
  return (
    <label className="in-field">
      <span>{props.label}</span>
      <input
        type="number"
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) {
            const trimmed = draft.trim();
            props.onCommit(trimmed === '' ? undefined : Number(trimmed));
          }
          setDraft(null);
        }}
      />
    </label>
  );
}

function ColorField(props: { label: string; value: string; onCommit: (v: string) => void }) {
  return (
    <label className="in-field in-color">
      <span>{props.label}</span>
      <input type="color" value={props.value} onChange={(e) => props.onCommit(e.target.value)} />
    </label>
  );
}

// ---------------------------------------------------------------------------
// Lightbox — click any thumbnail to expand it full-screen for easy viewing.
// A single overlay shared across every tab via context (no prop drilling).
// ---------------------------------------------------------------------------

type LightboxItem = { src: string; caption?: string };
const LightboxContext = createContext<(item: LightboxItem) => void>(() => {});
const useLightbox = () => useContext(LightboxContext);

export function LightboxProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<LightboxItem | null>(null);
  const open = useCallback((it: LightboxItem) => setItem(it), []);
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item]);
  return (
    <LightboxContext.Provider value={open}>
      {children}
      {item && (
        <div className="in-lightbox" onClick={() => setItem(null)} role="dialog" aria-modal="true">
          <button className="in-lightbox-close" onClick={() => setItem(null)} aria-label="Close">
            ×
          </button>
          <figure className="in-lightbox-figure" onClick={(e) => e.stopPropagation()}>
            <img src={item.src} alt={item.caption ?? 'expanded media'} />
            {item.caption && <figcaption>{item.caption}</figcaption>}
          </figure>
        </div>
      )}
    </LightboxContext.Provider>
  );
}

/** Clickable media thumbnail — opens the shared lightbox to view full-size. */
function MediaThumb(props: { state: EventState; mediaId?: string }) {
  const m = mediaById(props.state, props.mediaId);
  const openLightbox = useLightbox();
  if (!m) return <span className="in-muted">no image</span>;
  return (
    <button type="button" className="in-thumb-btn" onClick={() => openLightbox({ src: m.url, caption: m.fileName })}>
      <img src={m.url} alt={m.fileName ?? 'media'} />
    </button>
  );
}

// ---------------------------------------------------------------------------
// TEAMS
// ---------------------------------------------------------------------------

export function TeamsTab({ state }: { state: EventState }) {
  const divs = divisions(state);
  return (
    <div className="in-stack">
      <div className="in-bar">
        <button className="in-btn primary" onClick={() => TeamService.create({})}>
          + NEW TEAM
        </button>
        <span className="in-muted">{state.teams.length} teams</span>
      </div>
      {state.teams.map((team) => (
        <TeamRow key={team.id} state={state} team={team} divisions={divs} />
      ))}
    </div>
  );
}

function TeamRow({ state, team, divisions: divs }: { state: EventState; team: Team; divisions: string[] }) {
  const u = (patch: Partial<Team>) => TeamService.update(team.id, patch);

  const onPhoto = async (file: File | null, role: 'team_photo' | 'logo') => {
    if (!file) return;
    const res = await readImageFile(file);
    if (!res) return;
    const media = MediaService.attach('team', team.id, role, res.dataUrl, {
      fileName: res.fileName,
      mimeType: res.mimeType,
      byteSize: res.byteSize,
      approvedForBroadcast: true,
    });
    u(role === 'team_photo' ? { teamPhotoId: media.id } : { logoId: media.id });
  };

  return (
    <details className="in-card">
      <summary>
        <strong>{team.teamNumber ? `#${team.teamNumber} ` : ''}{team.teamName}</strong>
        <span className="in-sub">{team.universityName}</span>
        {team.approvedForBroadcast && <span className="in-pill ok">ON-AIR OK</span>}
        {!team.active && <span className="in-pill warn">INACTIVE</span>}
      </summary>

      <div className="in-grid">
        <Field label="Team #" value={team.teamNumber} onCommit={(v) => u({ teamNumber: v })} />
        <Field label="Team name" value={team.teamName} onCommit={(v) => u({ teamName: v })} />
        <Field label="University" value={team.universityName} onCommit={(v) => u({ universityName: v })} />
        <Field label="City" value={team.city} onCommit={(v) => u({ city: v })} />
        <Field label="State" value={team.state} onCommit={(v) => u({ state: v })} />
        <Field label="Country" value={team.country} onCommit={(v) => u({ country: v })} />
        <label className="in-field">
          <span>Division</span>
          <input
            list={`divs-${team.id}`}
            value={team.division ?? ''}
            onChange={(e) => u({ division: e.target.value })}
          />
          <datalist id={`divs-${team.id}`}>
            {divs.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        <Field label="Category" value={team.category} onCommit={(v) => u({ category: v })} />
        <ColorField label="Primary" value={team.primaryColor} onCommit={(v) => u({ primaryColor: v })} />
        <ColorField label="Secondary" value={team.secondaryColor} onCommit={(v) => u({ secondaryColor: v })} />
        <ColorField label="Accent" value={team.accentColor} onCommit={(v) => u({ accentColor: v })} />
      </div>

      <label className="in-field wide">
        <span>Fun fact</span>
        <textarea
          defaultValue={team.funFact ?? ''}
          onBlur={(e) => e.target.value !== (team.funFact ?? '') && u({ funFact: e.target.value })}
        />
      </label>
      <label className="in-field wide">
        <span>Bio</span>
        <textarea
          defaultValue={team.bio ?? ''}
          onBlur={(e) => e.target.value !== (team.bio ?? '') && u({ bio: e.target.value })}
        />
      </label>

      <div className="in-media-row">
        <div className="in-media-col">
          <span className="in-label">Team photo</span>
          <MediaThumb state={state} mediaId={team.teamPhotoId} />
          <input type="file" accept="image/*" onChange={(e) => onPhoto(e.target.files?.[0] ?? null, 'team_photo')} />
        </div>
        <div className="in-media-col">
          <span className="in-label">Logo</span>
          <MediaThumb state={state} mediaId={team.logoId} />
          <input type="file" accept="image/*" onChange={(e) => onPhoto(e.target.files?.[0] ?? null, 'logo')} />
        </div>
      </div>

      <div className="in-bar">
        <label className="in-check">
          <input type="checkbox" checked={team.active} onChange={(e) => u({ active: e.target.checked })} />
          active
        </label>
        <label className="in-check">
          <input
            type="checkbox"
            checked={team.approvedForBroadcast}
            onChange={(e) => TeamService.setApproved(team.id, e.target.checked)}
          />
          approved for broadcast
        </label>
        <button
          className="in-btn primary"
          onClick={() => RocketService.create(team.id, { rocketName: `${team.teamName} ROCKET` })}
        >
          + ADD ROCKET
        </button>
        {team.validationCode && (
          <button
            className="in-btn"
            onClick={() => {
              const recipients = teamEmails(team);
              if (!recipients.length) {
                window.alert('No member/contact emails on file, so no email will be sent.');
                return;
              }
              if (!window.confirm(`Resend team code "${team.validationCode}" to ${recipients.length} recipient(s)?\n${recipients.join(', ')}`)) return;
              void sendTeamApprovalEmail(team).then((res) => {
                if (!res.ok) window.alert(`Email failed: ${String(res.error)}`);
                else window.alert(`Team code email sent to ${res.recipients} recipient(s).`);
              });
            }}
          >
            RESEND CODE
          </button>
        )}
        <button
          className="in-btn danger"
          onClick={() => {
            if (window.confirm(`Delete ${team.teamName}? This also removes its rockets + queue entries.`))
              TeamService.remove(team.id);
          }}
        >
          DELETE TEAM
        </button>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// ROCKETS
// ---------------------------------------------------------------------------

function RocketsTab({ state }: { state: EventState }) {
  return (
    <div className="in-stack">
      <div className="in-bar">
        <span className="in-muted">{state.rockets.length} rockets. Create rockets from the TEAMS tab or the picker below.</span>
        <NewRocketPicker state={state} />
      </div>
      {state.rockets.map((rocket) => (
        <RocketRow key={rocket.id} state={state} rocket={rocket} />
      ))}
    </div>
  );
}

function NewRocketPicker({ state }: { state: EventState }) {
  const [teamId, setTeamId] = useState('');
  return (
    <div className="in-inline">
      <TeamSelect
        teams={state.teams}
        value={teamId || undefined}
        placeholder="choose team…"
        onChange={(id) => setTeamId(id ?? '')}
      />
      <button
        className="in-btn primary"
        disabled={!teamId}
        onClick={() => {
          if (teamId) RocketService.create(teamId, {});
        }}
      >
        + NEW ROCKET FOR TEAM
      </button>
    </div>
  );
}

function RocketRow({ state, rocket }: { state: EventState; rocket: Rocket }) {
  const u = (patch: Partial<Rocket>) => RocketService.update(rocket.id, patch);

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    const res = await readImageFile(file);
    if (!res) return;
    const media = MediaService.attach('rocket', rocket.id, 'rocket_photo', res.dataUrl, {
      fileName: res.fileName,
      mimeType: res.mimeType,
      byteSize: res.byteSize,
      approvedForBroadcast: true,
    });
    u({ rocketPhotoId: media.id });
  };

  return (
    <details className="in-card">
      <summary>
        <strong>{rocket.rocketName}</strong>
        <span className="in-sub">{teamLabel(state, rocket.teamId)}</span>
        {rocket.approvedForBroadcast && <span className="in-pill ok">ON-AIR OK</span>}
      </summary>

      <div className="in-grid">
        <Field label="Rocket name" value={rocket.rocketName} onCommit={(v) => u({ rocketName: v })} />
        <Field label="Expected altitude" value={rocket.expectedAltitude} onCommit={(v) => u({ expectedAltitude: v })} />
        <NumField label="Expected (ft)" value={rocket.expectedAltitudeFt} onCommit={(v) => u({ expectedAltitudeFt: v })} />
        <Field label="Motor class" value={rocket.motorClass} onCommit={(v) => u({ motorClass: v })} />
        <Field label="Motor type" value={rocket.motorType} onCommit={(v) => u({ motorType: v })} />
        <Field label="Length" value={rocket.length} onCommit={(v) => u({ length: v })} />
        <Field label="Diameter" value={rocket.diameter} onCommit={(v) => u({ diameter: v })} />
        <Field label="Weight" value={rocket.weight} onCommit={(v) => u({ weight: v })} />
        <Field label="Propellant mass" value={rocket.propellantMass} onCommit={(v) => u({ propellantMass: v })} />
        <Field label="Recovery system" value={rocket.recoverySystem} onCommit={(v) => u({ recoverySystem: v })} />
        <Field label="Avionics" value={rocket.avionics} onCommit={(v) => u({ avionics: v })} />
        <Field label="Payload" value={rocket.payload} onCommit={(v) => u({ payload: v })} />
        <Field label="Staging" value={rocket.staging} onCommit={(v) => u({ staging: v })} />
        <Field label="Model URL (.glb/.gltf)" value={rocket.modelUrl} onCommit={(v) => u({ modelUrl: v })} />
      </div>
      <label className="in-field wide">
        <span>Notes</span>
        <textarea
          defaultValue={rocket.notes ?? ''}
          onBlur={(e) => e.target.value !== (rocket.notes ?? '') && u({ notes: e.target.value })}
        />
      </label>

      <div className="in-media-row">
        <div className="in-media-col">
          <span className="in-label">Rocket photo</span>
          <MediaThumb state={state} mediaId={rocket.rocketPhotoId} />
          <input type="file" accept="image/*" onChange={(e) => onPhoto(e.target.files?.[0] ?? null)} />
        </div>
      </div>

      <div className="in-bar">
        <label className="in-check">
          <input
            type="checkbox"
            checked={rocket.approvedForBroadcast}
            onChange={(e) => u({ approvedForBroadcast: e.target.checked })}
          />
          approved for broadcast
        </label>
        <button
          className="in-btn danger"
          onClick={() => {
            if (window.confirm(`Delete rocket ${rocket.rocketName}?`)) RocketService.remove(rocket.id);
          }}
        >
          DELETE ROCKET
        </button>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// PADS
// ---------------------------------------------------------------------------

const PAD_GROUP_LABEL: Record<PadGroup, string> = { solid: 'Solids', hybrid: 'Hybrids', multistage: 'Multi-stage' };
const PAD_GROUP_ORDER: PadGroup[] = ['solid', 'hybrid', 'multistage'];

function PadsTab({ state }: { state: EventState }) {
  const grouped = useMemo(() => padsByGroup(state.pads), [state.pads]);

  return (
    <div className="in-stack">
      <div className="in-bar">
        <button
          className="in-btn primary"
          onClick={() => {
            const label = window.prompt('Pad label (e.g. A1, HB2, MS3)?')?.trim();
            if (label) PadService.create({ label, displayName: `PAD ${label}` });
          }}
        >
          + NEW PAD
        </button>
        <span className="in-muted">{state.pads.length} pads</span>
      </div>

      {PAD_GROUP_ORDER.map((group) => {
        const banks = grouped[group];
        const bankKeys = Object.keys(banks).sort();
        if (bankKeys.length === 0) return null;
        const total = bankKeys.reduce((n, b) => n + banks[b].length, 0);
        return (
          <section className="in-padgroup" key={group}>
            <h3 className="in-grouphead">
              {PAD_GROUP_LABEL[group]} <span className="in-muted">· {total} pads</span>
            </h3>
            {bankKeys.map((bank) => (
              <div className="in-padbank" key={bank}>
                {bank !== '—' && <div className="in-bankhead">Bank {bank}</div>}
                <div className="in-pad-grid">
                  {banks[bank]
                    .slice()
                    .sort((a, b) => (a.padNumber ?? 0) - (b.padNumber ?? 0))
                    .map((pad) => (
                      <PadCard key={pad.id} state={state} pad={pad} />
                    ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function PadCard({ state, pad }: { state: EventState; pad: LaunchPad }) {
  const [teamId, setTeamId] = useState(pad.currentTeamId ?? '');
  const teamRockets = state.rockets.filter((r) => r.teamId === teamId);
  const [rocketId, setRocketId] = useState(pad.currentRocketId ?? '');
  const team = teamById(state, pad.currentTeamId);
  const rocket = state.rockets.find((r) => r.id === pad.currentRocketId);

  return (
    <div className={`in-card pad status-${pad.status}`}>
      <div className="in-pad-head">
        <Field label="Display name" value={pad.displayName} onCommit={(v) => PadService.update(pad.id, { displayName: v })} />
        <span className={`in-pill status-${pad.status}`}>{pad.status.toUpperCase()}</span>
      </div>

      <div className="in-pad-current">
        {team ? (
          <>
            <div><strong>{teamLabel(state, team.id)}</strong></div>
            <div className="in-sub">{rocket?.rocketName ?? 'no rocket'}</div>
          </>
        ) : (
          <span className="in-muted">— pad open —</span>
        )}
      </div>

      <div className="in-assign">
        <TeamSelect
          teams={state.teams}
          value={teamId || undefined}
          placeholder="choose team…"
          onChange={(id) => {
            setTeamId(id ?? '');
            setRocketId('');
          }}
        />
        <select value={rocketId} onChange={(e) => setRocketId(e.target.value)} disabled={!teamId}>
          <option value="">choose rocket…</option>
          {teamRockets.map((r) => (
            <option key={r.id} value={r.id}>
              {r.rocketName}
            </option>
          ))}
        </select>
        <button
          className="in-btn"
          disabled={!teamId || !rocketId}
          onClick={() => {
            if (teamId && rocketId) PadService.assign(pad.id, teamId, rocketId);
          }}
        >
          ASSIGN
        </button>
      </div>

      <label className="in-field">
        <span>Status</span>
        <select value={pad.status} onChange={(e) => PadService.setStatus(pad.id, e.target.value as PadStatus)}>
          {PAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      <Field label="Note" value={pad.note} onCommit={(v) => PadService.update(pad.id, { note: v || undefined })} />

      <div className="in-pad-actions">
        <button
          className="in-btn launch"
          disabled={!pad.currentTeamId || !pad.currentRocketId}
          onClick={() => {
            if (window.confirm(`LAUNCH ${teamLabel(state, pad.currentTeamId)} from ${pad.displayName}?`))
              LaunchService.launchFromPad(pad.id);
          }}
        >
          ▲ LAUNCH FROM PAD
        </button>
        <button
          className="in-btn warn"
          onClick={() => {
            if (window.confirm(`Mark ${pad.displayName} SCRUBBED?`)) PadService.setStatus(pad.id, 'scrubbed');
          }}
        >
          MARK SCRUBBED
        </button>
        <button
          className="in-btn danger"
          onClick={() => {
            if (window.confirm(`Clear ${pad.displayName}?`)) PadService.clear(pad.id);
          }}
        >
          CLEAR PAD
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// QUEUE
// ---------------------------------------------------------------------------

function QueueTab({ state }: { state: EventState }) {
  const queue = queueAssignments(state);
  const [teamId, setTeamId] = useState('');
  const teamRockets = state.rockets.filter((r) => r.teamId === teamId);
  const [rocketId, setRocketId] = useState('');

  return (
    <div className="in-stack">
      <div className="in-bar wrap">
        <TeamSelect
          teams={state.teams}
          value={teamId || undefined}
          placeholder="choose team…"
          onChange={(id) => {
            setTeamId(id ?? '');
            setRocketId('');
          }}
        />
        <select value={rocketId} onChange={(e) => setRocketId(e.target.value)} disabled={!teamId}>
          <option value="">choose rocket…</option>
          {teamRockets.map((r) => (
            <option key={r.id} value={r.id}>
              {r.rocketName}
            </option>
          ))}
        </select>
        <button
          className="in-btn primary"
          disabled={!teamId || !rocketId}
          onClick={() => {
            if (teamId && rocketId) {
              QueueService.add(teamId, rocketId);
              setTeamId('');
              setRocketId('');
            }
          }}
        >
          + ADD TO QUEUE
        </button>
        <span className="in-muted">{queue.length} in queue</span>
      </div>

      {queue.length === 0 && <p className="in-muted">Queue is empty.</p>}

      {(['solid', 'hybrid', 'multistage', 'unassigned'] as const).map((groupKey) => {
        // entries keep their GLOBAL queue index so move/up-down stay correct
        const rows = queue
          .map((a, gi) => ({ a, gi }))
          .filter(({ a }) => {
            const pad = a.padId ? state.pads.find((p) => p.id === a.padId) : null;
            const g = pad?.group ?? 'unassigned';
            return g === groupKey;
          });
        if (rows.length === 0) return null;
        const label = groupKey === 'unassigned' ? 'Awaiting pad' : PAD_GROUP_LABEL[groupKey];
        return (
          <section className="in-queuegroup" key={groupKey}>
            <h3 className="in-grouphead">
              {label} <span className="in-muted">· {rows.length}</span>
            </h3>
            <ol className="in-queue">
              {rows.map(({ a, gi }) => {
                const pad = a.padId ? state.pads.find((p) => p.id === a.padId) : null;
                return (
                  <li key={a.id} className="in-card queue-row">
                    <span className="in-qnum">{gi + 1}</span>
                    <span className="in-qteam">
                      <strong>{teamLabel(state, a.teamId)}</strong>
                      <span className="in-sub">
                        {state.rockets.find((r) => r.id === a.rocketId)?.rocketName ?? '—'}
                        {pad && <span className="in-qpad"> · {pad.label}</span>}
                      </span>
                    </span>
                    <span className={`in-pill status-${a.status}`}>{a.status}</span>
                    <span className="in-qmove">
                      <button className="in-btn" disabled={gi === 0} onClick={() => QueueService.move(a.id, -1)}>
                        ↑
                      </button>
                      <button className="in-btn" disabled={gi === queue.length - 1} onClick={() => QueueService.move(a.id, 1)}>
                        ↓
                      </button>
                    </span>
                    <select value={a.status} onChange={(e) => QueueService.setStatus(a.id, e.target.value as AssignmentStatus)}>
                      {QUEUE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      className="in-btn danger"
                      onClick={() => {
                        if (window.confirm(`Remove ${teamLabel(state, a.teamId)} from queue?`)) QueueService.remove(a.id);
                      }}
                    >
                      REMOVE
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RESULTS
// ---------------------------------------------------------------------------

function ResultsTab({ state }: { state: EventState }) {
  return (
    <div className="in-stack">
      <div className="in-bar">
        <span className="in-muted">{state.flights.length} flights</span>
      </div>
      {state.flights.map((flight) => (
        <FlightRow key={flight.id} state={state} flight={flight} />
      ))}
      {state.flights.length === 0 && <p className="in-muted">No flights yet — launch from a pad to record one.</p>}
    </div>
  );
}

function FlightRow({ state, flight }: { state: EventState; flight: Flight }) {
  const u = (patch: Partial<Flight>) => LaunchService.update(flight.id, patch);
  return (
    <details className="in-card">
      <summary>
        <strong>{teamLabel(state, flight.teamId)}</strong>
        <span className="in-sub">{flight.launchTime ?? '—'}</span>
        <span className={`in-pill status-${flight.status}`}>{flight.status}</span>
        <span className="in-sub">{flight.officialAltitude ?? flight.actualAltitude ?? '—'}</span>
      </summary>

      <div className="in-grid">
        <Field label="Actual altitude" value={flight.actualAltitude} onCommit={(v) => u({ actualAltitude: v })} />
        <NumField label="Actual (ft)" value={flight.actualAltitudeFt} onCommit={(v) => u({ actualAltitudeFt: v })} />
        <Field label="Official altitude" value={flight.officialAltitude} onCommit={(v) => u({ officialAltitude: v })} />
        <NumField label="Official (ft)" value={flight.officialAltitudeFt} onCommit={(v) => u({ officialAltitudeFt: v })} />
        <Field label="Score" value={flight.score} onCommit={(v) => u({ score: v })} />
        <NumField label="Score value" value={flight.scoreValue} onCommit={(v) => u({ scoreValue: v })} />
        <label className="in-field">
          <span>Recovery</span>
          <select
            value={flight.recoveryStatus ?? 'pending'}
            onChange={(e) => LaunchService.setRecovery(flight.id, e.target.value as RecoveryStatus)}
          >
            {RECOVERY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="in-field">
          <span>Status</span>
          <select value={flight.status} onChange={(e) => LaunchService.setStatus(flight.id, e.target.value as FlightStatus)}>
            {FLIGHT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="in-field wide">
        <span>Result notes</span>
        <textarea
          defaultValue={flight.resultNotes ?? ''}
          onBlur={(e) => e.target.value !== (flight.resultNotes ?? '') && u({ resultNotes: e.target.value })}
        />
      </label>

      <div className="in-bar">
        <button className="in-btn primary" onClick={() => LaunchService.setStatus(flight.id, 'complete')}>
          MARK COMPLETE
        </button>
        <button
          className="in-btn danger"
          onClick={() => {
            if (window.confirm('Delete this flight result?')) LaunchService.remove(flight.id);
          }}
        >
          DELETE FLIGHT
        </button>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------
// SUBMISSIONS
// ---------------------------------------------------------------------------

export function SubmissionsTab({ state }: { state: EventState }) {
  const pending = pendingSubmissions(state);
  const openLightbox = useLightbox();
  return (
    <div className="in-stack">
      <div className="in-bar">
        <span className="in-muted">{state.submissions.length} submissions · {pending} pending</span>
      </div>
      {state.submissions.map((sub) => {
        const f = sub.fields;
        return (
          <div key={sub.id} className="in-card">
            <div className="in-bar">
              <strong>{f.teamName ?? '(no name)'}</strong>
              <span className="in-sub">{f.universityName ?? ''}</span>
              <span className={`in-pill sub-${sub.status}`}>{sub.status}</span>
              {sub.targetTeamId && <span className="in-sub">→ claims {teamLabel(state, sub.targetTeamId)}</span>}
              <span className="in-sub">{new Date(sub.submittedAt).toLocaleString()}</span>
            </div>

            <div className="in-sub-fields">
              {(Object.entries(f) as [string, unknown][])
                .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
                .map(([k, v]) => (
                  <span key={k} className="in-kv">
                    <em>{k}</em> {String(v)}
                  </span>
                ))}
              {f.members && f.members.length > 0 && (
                <span className="in-kv">
                  <em>members</em> {f.members.map((m) => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(', ')}
                </span>
              )}
              {f.social &&
                (Object.entries(f.social) as [string, string | undefined][])
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <span key={k} className="in-kv">
                      <em>{k}</em> {v}
                    </span>
                  ))}
            </div>

            {(sub.media.length > 0 || sub.ork) && (
              <div className="in-sub-media">
                <span className="in-label">uploads</span>
                <div className="in-media-grid">
                  {sub.media.map((m) => {
                    const src = m.url ?? m.dataUrl;
                    return (
                      <figure key={m.id} className="in-media-tile">
                        {src ? (
                          <button
                            type="button"
                            className="in-thumb-btn"
                            onClick={() => openLightbox({ src, caption: `${m.role.replace(/_/g, ' ')} · ${m.fileName}` })}
                          >
                            <img src={src} alt={m.fileName} />
                          </button>
                        ) : (
                          <div className="in-thumb-missing">no preview</div>
                        )}
                        <figcaption>{m.role.replace(/_/g, ' ')}</figcaption>
                      </figure>
                    );
                  })}
                  {sub.ork && (
                    <figure className="in-media-tile">
                      {sub.ork.fileUrl ? (
                        <a className="in-doc-tile" href={sub.ork.fileUrl} target="_blank" rel="noreferrer">
                          <span className="in-doc-icon">ORK</span>
                          <span className="in-doc-name">{sub.ork.fileName}</span>
                        </a>
                      ) : (
                        <div className="in-doc-tile is-local">
                          <span className="in-doc-icon">ORK</span>
                          <span className="in-doc-name">{sub.ork.fileName}</span>
                        </div>
                      )}
                      <figcaption>openrocket</figcaption>
                    </figure>
                  )}
                </div>
              </div>
            )}

            {sub.reviewNote && <p className="in-muted">Review note: {sub.reviewNote}</p>}

            <div className="in-bar">
              <button
                className="in-btn primary"
                onClick={() => {
                  const r = PortalService.approve(sub.id);
                  if (!r) return;
                  void RegistrationService.ensureCaptain(r.teamId);
                  const team = getEventStore().get().teams.find((t) => t.id === r.teamId);
                  const recipients = team ? teamEmails(team) : [];
                  const code = team?.validationCode ?? '(none)';
                  const proceed = window.confirm(
                    `Approved — team code "${code}" assigned. Uploaded photos are now live on broadcast.\n\n` +
                      (recipients.length
                        ? `Email the code + self-service instructions to ${recipients.length} recipient(s)?\n${recipients.join(', ')}`
                        : 'No member/contact emails on file, so no email will be sent.'),
                  );
                  if (proceed && team && recipients.length) {
                    void sendTeamApprovalEmail(team).then((res) => {
                      if (!res.ok) window.alert(`Email failed: ${String(res.error)}`);
                    });
                  }
                }}
              >
                APPROVE
              </button>
              <button
                className="in-btn warn"
                onClick={() => {
                  const note = window.prompt('What changes are needed? (sent as review note)') ?? undefined;
                  PortalService.setStatus(sub.id, 'changes_requested', note);
                }}
              >
                REQUEST CHANGES
              </button>
              <button
                className="in-btn warn"
                onClick={() => {
                  if (window.confirm('Reject this submission?')) {
                    const note = window.prompt('Reason (optional)') ?? undefined;
                    PortalService.setStatus(sub.id, 'rejected', note);
                  }
                }}
              >
                REJECT
              </button>
              <button
                className="in-btn danger"
                onClick={() => {
                  if (window.confirm('Permanently delete this submission?')) PortalService.remove(sub.id);
                }}
              >
                DELETE
              </button>
            </div>
          </div>
        );
      })}
      {state.submissions.length === 0 && <p className="in-muted">No submissions yet.</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RANGE + META
// ---------------------------------------------------------------------------

function RangeTab({ state }: { state: EventState }) {
  const { range, meta } = state;
  return (
    <div className="in-stack">
      <div className="in-card">
        <h3>Range state</h3>
        <div className="in-grid">
          <label className="in-field">
            <span>Status</span>
            <select value={range.status} onChange={(e) => EventService.setRange({ status: e.target.value as RangeStatus })}>
              {RANGE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <NumField label="Wind (kt)" value={range.windKt} onCommit={(v) => EventService.setRange({ windKt: v })} />
          <NumField label="Temp (°F)" value={range.temperatureF} onCommit={(v) => EventService.setRange({ temperatureF: v })} />
          <Field label="Ceiling" value={range.ceiling} onCommit={(v) => EventService.setRange({ ceiling: v })} />
        </div>
        <Field label="Message" value={range.message} onCommit={(v) => EventService.setRange({ message: v })} />
        <p className="in-muted">Updated {new Date(range.updatedAt).toLocaleString()}</p>
      </div>

      <div className="in-card">
        <h3>Event meta</h3>
        <div className="in-grid">
          <Field label="Name" value={meta.name} onCommit={(v) => EventService.setMeta({ name: v })} />
          <Field label="Edition" value={meta.edition} onCommit={(v) => EventService.setMeta({ edition: v })} />
          <Field label="Location" value={meta.location} onCommit={(v) => EventService.setMeta({ location: v })} />
          <NumField
            label="Event record (ft)"
            value={meta.eventRecordFt}
            onCommit={(v) => EventService.setMeta({ eventRecordFt: v })}
          />
          <Field
            label="Record holder"
            value={meta.eventRecordHolder}
            onCommit={(v) => EventService.setMeta({ eventRecordHolder: v })}
          />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AUDIT
// ---------------------------------------------------------------------------

function AuditTab({ state }: { state: EventState }) {
  return (
    <div className="in-stack">
      <table className="in-audit">
        <thead>
          <tr>
            <th>Time</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {state.audit.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.at).toLocaleTimeString()}</td>
              <td>{e.actor}</td>
              <td>{e.action}</td>
              <td>{e.detail ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {state.audit.length === 0 && <p className="in-muted">No audit entries yet.</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Voice command review queue (field push-to-talk)
// ---------------------------------------------------------------------------

function actionLine(a: VoiceAction): string {
  const team = a.resolved.teamName
    ? `${a.resolved.teamName}${a.teamNumber != null ? ` (#${a.teamNumber})` : ''}`
    : a.teamNumber != null
      ? `#${a.teamNumber}`
      : '?';
  if (a.padLabel) return `${a.resolved.padLabel ?? a.padLabel} ← ${team}`;
  return `${team} → ${String(a.status ?? '').replace('_', ' ')}`.trim();
}

/** Capture time is the sequence key — show it precisely (with millis). */
function captureTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toLocaleTimeString()}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

function VoiceTab() {
  const [commands, setCommands] = useState<VoiceCommand[]>([]);
  const [autoApply, setAutoApply] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string>('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const refresh = useMemo(
    () => async () => {
      try {
        const list = await fetchVoiceCommands({ limit: 150 });
        setCommands(list);
        setLastSync(new Date().toLocaleTimeString());
        setErr(null);
      } catch (e) {
        setErr(String(e));
      }
    },
    [],
  );

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [refresh]);

  // auto-commit: only fully-confident commands; partial/uncertain wait for review
  useEffect(() => {
    if (!autoApply) return;
    const pending = commands.filter((c) => c.decision === 'auto_commit' && !c.committed);
    if (pending.length === 0) return;
    void (async () => {
      for (const c of pending) await applyVoiceCommand(c);
      await refresh();
    })();
  }, [commands, autoApply, refresh]);

  const apply = async (c: VoiceCommand) => {
    setBusy(c.id);
    const r = await applyVoiceCommand(c, { all: true });
    if (!r.ok) setErr(`Applied ${r.applied}, ${r.failed} failed, ${r.stale} stale`);
    await refresh();
    setBusy(null);
  };
  const dismiss = async (c: VoiceCommand) => {
    setBusy(c.id);
    await dismissVoiceCommand(c);
    await refresh();
    setBusy(null);
  };

  const review = commands.filter((c) => (c.decision === 'needs_review' || c.decision === 'partial') && !c.committed);

  return (
    <div className="in-section">
      <div className="in-bar" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 className="in-h2">Field voice commands</h2>
          <p className="in-muted">
            Operators hold-to-talk in <code>/field-voice</code>; clips are transcribed (OpenAI), parsed to structured
            actions, validated against this event state and scoped by the operator's role. Confident, in-scope commands
            auto-commit; everything else waits for review. Clips are sequenced by capture time, so a delayed clip never
            overwrites newer state.
          </p>
        </div>
        <label className="in-check">
          <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} />
          Auto-commit confident commands
        </label>
      </div>
      {err && <p className="in-error">⚠ {err}</p>}
      <p className="in-muted">
        {commands.length} command{commands.length === 1 ? '' : 's'} · {review.length} awaiting review
        {lastSync && ` · synced ${lastSync}`}
      </p>

      <h3 className="in-h3">Needs review ({review.length})</h3>
      {review.length === 0 && <p className="in-muted">Nothing waiting — all clear.</p>}
      {review.map((c) => (
        <div className="in-voicecard" key={c.id}>
          <div className="in-voicecard__main">
            <div className="in-voicecard__transcript">“{c.transcript || '(no transcript)'}”</div>
            <div className="in-voicecard__meta">
              {c.operatorRole && <span className="in-tag role">{c.operatorRole}</span>}
              <span className="in-tag">{c.decision}</span>
              <span className="in-muted">
                op {c.operatorId ?? '—'} · {captureTime(c.clientTimestamp)} · {c.sttEngine}
                {c.parse.model ? ` · ${c.parse.model}` : ''}
              </span>
            </div>
            {c.actions.map((a, i) => (
              <div key={i} className={`in-voiceact ${a.decision}`}>
                <span className="in-voiceact__line">{actionLine(a)}</span>
                <span className="in-muted">conf {(a.confidence * 100) | 0}%</span>
                {!a.valid && a.errors.length > 0 && <span className="in-voiceact__err">{a.errors.join(' · ')}</span>}
                {a.valid && !a.inScope && <span className="in-voiceact__err">out of role scope — {a.scopeReason}</span>}
              </div>
            ))}
            {c.parse.uncertainties.length > 0 && (
              <div className="in-voicecard__errs">uncertain: {c.parse.uncertainties.join(' · ')}</div>
            )}
            {c.pipelineErrors.length > 0 && <div className="in-voicecard__errs">{c.pipelineErrors.join(' · ')}</div>}
          </div>
          <div className="in-voicecard__actions">
            <button
              className="in-btn primary"
              disabled={busy === c.id || !c.actions.some((a) => a.valid && a.inScope && a.resolved.teamId)}
              onClick={() => void apply(c)}
              title="Apply the valid, in-scope actions in this clip"
            >
              APPLY
            </button>
            <button className="in-btn" disabled={busy === c.id} onClick={() => void dismiss(c)}>
              DISMISS
            </button>
          </div>
        </div>
      ))}

      <h3 className="in-h3">Event log ({commands.length})</h3>
      <p className="in-muted">
        Ordered by capture time — the sequence the field heard them in. Click a row to expand the transcript; play the
        clip to verify.
      </p>
      <table className="in-table in-voicelog">
        <thead>
          <tr>
            <th>Captured</th>
            <th>Clip</th>
            <th>Role</th>
            <th>Transcript</th>
            <th>Action</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {commands.map((c) => {
            const url = audioUrl(c);
            const open = expanded === c.id;
            return (
              <tr key={c.id} className="in-voicelog__row" onClick={() => setExpanded(open ? null : c.id)}>
                <td className="in-mono" title={c.clientTimestamp ?? ''}>{captureTime(c.clientTimestamp)}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  {url ? (
                    <audio className="in-audio" controls preload="none" src={url} />
                  ) : (
                    <span className="in-muted">—</span>
                  )}
                </td>
                <td>{c.operatorRole ?? '—'}</td>
                <td className={open ? '' : 'in-clip'} title={c.transcript}>
                  {c.transcript || '—'}
                </td>
                <td>{c.summary || '—'}</td>
                <td>
                  <span className={`in-pill ${c.committed ? 'ok' : c.decision === 'rejected' ? 'warn' : ''}`}>
                    {c.committed ? 'committed' : c.decision}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {commands.length === 0 && <p className="in-muted">No voice events yet.</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function InputPage() {
  const state = useEventState();
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('tab');
      if (q && TABS.some((t) => t.id === q)) return q as Tab;
    } catch {
      /* default */
    }
    return 'teams';
  });
  const pending = useMemo(() => pendingSubmissions(state), [state]);

  return (
    <LightboxProvider>
    <div className="input-page">
      <header className="input-header">
        <div className="input-title">
          <h1>LAUNCH OPS</h1>
          <span className="input-event">{state.meta.name || 'Untitled event'}{state.meta.edition ? ` · ${state.meta.edition}` : ''}</span>
        </div>
        <div className="input-head-right">
          <EventSelector />
          {pending > 0 && (
            <Link className="in-pill warn clickable" to="/manage?section=submissions">
              {pending} PENDING SUBMISSION{pending === 1 ? '' : 'S'}
            </Link>
          )}
          <Link className="in-muted" to="/manage" style={{ textDecoration: 'underline' }}>Competition Management →</Link>
        </div>
      </header>

      <nav className="input-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`input-tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="input-body">
        {tab === 'teams' && <TeamsTab state={state} />}
        {tab === 'rockets' && <RocketsTab state={state} />}
        {tab === 'pads' && <PadsTab state={state} />}
        {tab === 'queue' && <QueueTab state={state} />}
        {tab === 'results' && <ResultsTab state={state} />}
        {tab === 'ops' && <OpsTab state={state} />}
        {tab === 'voice' && <VoiceTab />}
        {tab === 'range' && <RangeTab state={state} />}
        {tab === 'audit' && <AuditTab state={state} />}
      </main>
    </div>
    </LightboxProvider>
  );
}
