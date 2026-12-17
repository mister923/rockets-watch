import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authHeader } from '../../lib/auth';
import type { Event, EventStatus } from '../../eventData/types';
import { useActiveEvent } from '../../eventData/ActiveEventProvider';
import { listPresets, getPreset, PresetService, DEFAULT_PRESET_ID } from '../../eventData/presets';

/**
 * Events registry admin — create events, set the active one, and see status.
 * Multi-event control plane; the per-event data is managed on the usual
 * operator surfaces once an event is active.
 */

const STATUSES: EventStatus[] = ['draft', 'registration_open', 'live', 'archived'];

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export function EventsAdminPage() {
  const { activeEventId, events, loading, setActiveEvent, createEvent, refresh } = useActiveEvent();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [status, setStatus] = useState<EventStatus>('draft');
  const [preset, setPreset] = useState<string>(DEFAULT_PRESET_ID);
  const [busy, setBusy] = useState(false);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);
  const presets = listPresets();

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const evt = await createEvent({ name, slug: slug || undefined, status, preset: preset === '__none__' ? null : preset });
    setBusy(false);
    if (evt) {
      setName('');
      setSlug('');
      setStatus('draft');
    }
  };

  const applyPreset = async (evt: Event) => {
    const p = getPreset(DEFAULT_PRESET_ID);
    if (!p) return;
    if (!window.confirm(`Apply the "${p.name}" preset to ${evt.name}? Existing checkpoints/rubrics/fees/ops are left untouched (fill-empty).`)) return;
    setBusy(true);
    const res = await PresetService.applyToEvent(evt.id, p, 'fill-empty');
    setBusy(false);
    const applied = Object.entries(res.applied).map(([k, n]) => `${n} ${k}`).join(', ');
    setApplyMsg(`${evt.name}: ${applied || 'nothing added'}${res.skipped.length ? ` · skipped ${res.skipped.join(', ')} (already present)` : ''}`);
    await refresh();
  };

  const onStatusChange = async (evt: Event, next: EventStatus) => {
    try {
      await fetch(`${apiBase()}/api/db/events/${encodeURIComponent(evt.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeader() },
        body: JSON.stringify({ status: next, updatedAt: new Date().toISOString() }),
      });
      await refresh();
    } catch {
      /* offline — no-op */
    }
  };

  return (
    <div className="input-page">
      <header className="input-header">
        <div className="input-title">
          <h1>EVENTS</h1>
          <span className="input-event">Multi-event registry</span>
        </div>
        <div className="input-head-right">
          <Link to="/input" className="in-muted">
            ← Back to Input
          </Link>
        </div>
      </header>

      <main className="input-body">
        <div className="in-stack">
          <div className="in-card">
            <h3>Create event</h3>
            <div className="in-grid">
              <label className="in-field">
                <span>Name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="IREC 2027" />
              </label>
              <label className="in-field">
                <span>Slug (optional)</span>
                <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="irec-2027" />
              </label>
              <label className="in-field">
                <span>Status</span>
                <select value={status} onChange={(e) => setStatus(e.target.value as EventStatus)}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="in-field">
                <span>Starter preset</span>
                <select value={preset} onChange={(e) => setPreset(e.target.value)}>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                  <option value="__none__">None (blank event)</option>
                </select>
              </label>
            </div>
            <p className="in-muted">A preset seeds the event's checkpoints, rubrics, fees and launch-ops pipeline so it isn't blank.</p>
            <button className="in-btn primary" disabled={busy || !name.trim()} onClick={onCreate}>
              {busy ? 'Creating…' : 'Create event'}
            </button>
          </div>

          <div className="in-card">
            <h3>IREC 2026 preset</h3>
            <p className="in-muted">The built-in default. Apply it to any event to fill in the standard checkpoint schedule, Appendix-B rubrics, fee schedule and ops pipeline.</p>
            <details>
              <summary>Preview contents</summary>
              <PresetPreview />
            </details>
            {applyMsg && <p className="in-muted" style={{ marginTop: '0.5rem' }}>{applyMsg}</p>}
          </div>

          <div className="in-card">
            <h3>Events {loading && <span className="in-muted">· loading…</span>}</h3>
            {events.length === 0 && !loading && <p className="in-muted">No events yet — create one above.</p>}
            {events.map((e) => (
              <div key={e.id} className="in-bar" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{e.name || e.id}</strong>{' '}
                  <span className="in-muted">/{e.slug}</span>{' '}
                  {e.id === activeEventId && <span className="in-pill ok">ACTIVE</span>}
                </div>
                <div className="in-bar">
                  <select value={e.status} onChange={(ev) => onStatusChange(e, ev.target.value as EventStatus)}>
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button className="in-btn" disabled={busy} onClick={() => void applyPreset(e)} title="Seed checkpoints/rubrics/fees/ops from the IREC preset (fill-empty)">
                    Apply IREC preset
                  </button>
                  {e.id !== activeEventId && (
                    <button className="in-btn" onClick={() => setActiveEvent(e.id)}>
                      Make active
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

function PresetPreview() {
  const p = getPreset(DEFAULT_PRESET_ID);
  if (!p) return null;
  const c = p.build('preview');
  return (
    <div className="in-stack" style={{ marginTop: '0.5rem' }}>
      <div>
        <strong>Checkpoints</strong>
        <ul>{c.checkpoints.map((cp) => <li key={cp.id}>{cp.name} <span className="in-muted">({cp.submissionType})</span></li>)}</ul>
      </div>
      <div>
        <strong>Rubrics</strong>
        <ul>{c.rubrics.map((r) => <li key={r.id}>{r.name} <span className="in-muted">· {r.sections.reduce((n, s) => n + s.maxPoints, 0)} pts</span></li>)}</ul>
      </div>
      <div>
        <strong>Fees</strong>
        <ul>{c.fees.map((f) => <li key={f.id}>{f.label} — ${f.amount.toLocaleString()}</li>)}</ul>
      </div>
      <div>
        <strong>Ops pipeline</strong>
        <ul>{c.opsPipelines[0]?.steps.map((s) => <li key={s.key}>{s.label}</li>)}</ul>
      </div>
    </div>
  );
}
