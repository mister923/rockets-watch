import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Event, EventStatus } from '../../eventData/types';
import { useActiveEvent } from '../../eventData/ActiveEventProvider';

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
  const [busy, setBusy] = useState(false);

  const onCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const evt = await createEvent({ name, slug: slug || undefined, status });
    setBusy(false);
    if (evt) {
      setName('');
      setSlug('');
      setStatus('draft');
    }
  };

  const onStatusChange = async (evt: Event, next: EventStatus) => {
    try {
      await fetch(`${apiBase()}/api/db/events/${encodeURIComponent(evt.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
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
            </div>
            <button className="in-btn primary" disabled={busy || !name.trim()} onClick={onCreate}>
              {busy ? 'Creating…' : 'Create event'}
            </button>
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
