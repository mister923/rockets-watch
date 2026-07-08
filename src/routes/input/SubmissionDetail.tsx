import { useState } from 'react';
import type { ChangeRequest, EventState, PortalSubmission, User } from '../../eventData/types';
import { PortalService } from '../../eventData/services';

/**
 * Reviewer's submission-detail modal — a curated read of the submission (Team,
 * Rocket, Members, Social, Media, OpenRocket) with a per-item "Flag" affordance
 * that stages a change request, plus the existing back-and-forth threads with
 * reply + resolve. Replaces the old flat key/value dump + window.prompt flow.
 */

const TEAM_FIELDS: [keyof PortalSubmission['fields'], string][] = [
  ['teamName', 'Team name'], ['teamNumber', 'Team number'], ['universityName', 'University'],
  ['city', 'City'], ['state', 'State'], ['country', 'Country'], ['division', 'Division'],
  ['category', 'Category'], ['contactName', 'Contact name'], ['contactEmail', 'Contact email'],
  ['funFact', 'Fun fact'], ['bio', 'Bio'],
];
const ROCKET_FIELDS: [keyof PortalSubmission['fields'], string][] = [
  ['rocketName', 'Rocket name'], ['expectedAltitude', 'Target apogee'], ['motorClass', 'Motor class'],
  ['motorType', 'Motor type'], ['length', 'Length'], ['diameter', 'Diameter'], ['weight', 'Weight'],
  ['propellantMass', 'Propellant mass'], ['recoverySystem', 'Recovery'], ['avionics', 'Avionics'],
  ['payload', 'Payload'], ['staging', 'Staging'],
];

interface StagedFlag { target: string; targetLabel: string; body: string }

export function SubmissionDetail({
  sub,
  reviewer,
  openLightbox,
  onClose,
  onApprove,
  onReject,
  onDelete,
}: {
  sub: PortalSubmission;
  state: EventState;
  reviewer?: User | null;
  openLightbox: (o: { src: string; caption?: string }) => void;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
  onDelete: () => void;
}) {
  const [staged, setStaged] = useState<StagedFlag[]>([]);
  const [generalNote, setGeneralNote] = useState('');
  const [busy, setBusy] = useState(false);

  const f = sub.fields;
  const reviewerId = { id: reviewer?.id, name: reviewer?.displayName || reviewer?.email, email: reviewer?.email };

  const flag = (target: string, targetLabel: string) => {
    setStaged((s) => (s.some((x) => x.target === target) ? s : [...s, { target, targetLabel, body: '' }]));
  };
  const setBody = (target: string, body: string) => setStaged((s) => s.map((x) => (x.target === target ? { ...x, body } : x)));
  const unstage = (target: string) => setStaged((s) => s.filter((x) => x.target !== target));

  const submitChanges = async () => {
    const items = [...staged];
    if (generalNote.trim()) items.push({ target: 'general', targetLabel: 'General', body: generalNote.trim() });
    if (items.length === 0) return;
    setBusy(true);
    await PortalService.requestChanges(sub.id, items, reviewerId);
    setBusy(false);
    setStaged([]);
    setGeneralNote('');
  };

  const fieldRow = ([key, label]: [keyof PortalSubmission['fields'], string]) => {
    const value = f[key];
    if (value == null || value === '' || typeof value === 'object') return null;
    const staged1 = staged.find((x) => x.target === key);
    return (
      <div key={String(key)} className="sd-field">
        <span className="sd-field-k">{label}</span>
        <span className="sd-field-v">{String(value)}</span>
        <button className="in-btn sm ghost" onClick={() => flag(String(key), label)} disabled={!!staged1}>Flag</button>
      </div>
    );
  };

  return (
    <div className="sd-overlay" role="dialog" aria-modal onClick={onClose}>
      <div className="sd-modal" onClick={(e) => e.stopPropagation()}>
        <header className="sd-head">
          <div>
            <strong>{f.teamName ?? '(no name)'}</strong>{' '}
            <span className="in-sub">{f.universityName ?? ''}</span>{' '}
            <span className={`in-pill sub-${sub.status}`}>{sub.status.replace(/_/g, ' ')}</span>
          </div>
          <button className="in-btn ghost" onClick={onClose}>Close ✕</button>
        </header>

        <div className="sd-body">
          <Section title="Team">{TEAM_FIELDS.map(fieldRow)}</Section>
          <Section title="Rocket">{ROCKET_FIELDS.map(fieldRow)}</Section>

          {f.members && f.members.length > 0 && (
            <Section title="Members">
              <div className="sd-field">
                <span className="sd-field-v">{f.members.map((m) => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(', ')}</span>
                <button className="in-btn sm ghost" onClick={() => flag('members', 'Members')} disabled={staged.some((x) => x.target === 'members')}>Flag</button>
              </div>
            </Section>
          )}

          {f.social && Object.values(f.social).some(Boolean) && (
            <Section title="Social">
              {(Object.entries(f.social) as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="sd-field"><span className="sd-field-k">{k}</span><span className="sd-field-v">{v}</span></div>
              ))}
            </Section>
          )}

          {(sub.media.length > 0 || sub.ork) && (
            <Section title="Uploads">
              <div className="in-media-grid">
                {sub.media.map((m) => {
                  const src = m.url ?? m.dataUrl;
                  return (
                    <figure key={m.id} className="in-media-tile">
                      {src ? (
                        <button type="button" className="in-thumb-btn" onClick={() => openLightbox({ src, caption: `${m.role.replace(/_/g, ' ')} · ${m.fileName}` })}>
                          <img src={src} alt={m.fileName} />
                        </button>
                      ) : (
                        <div className="in-thumb-missing">no preview</div>
                      )}
                      <figcaption>{m.role.replace(/_/g, ' ')}</figcaption>
                      <button className="in-btn sm ghost" onClick={() => flag(`media:${m.id}`, `${m.role.replace(/_/g, ' ')} image`)} disabled={staged.some((x) => x.target === `media:${m.id}`)}>Flag</button>
                    </figure>
                  );
                })}
                {sub.ork && (
                  <figure className="in-media-tile">
                    {sub.ork.fileUrl ? (
                      <a className="in-doc-tile" href={sub.ork.fileUrl} target="_blank" rel="noreferrer"><span className="in-doc-icon">ORK</span><span className="in-doc-name">{sub.ork.fileName}</span></a>
                    ) : (
                      <div className="in-doc-tile is-local"><span className="in-doc-icon">ORK</span><span className="in-doc-name">{sub.ork.fileName}</span></div>
                    )}
                    <figcaption>openrocket</figcaption>
                    <button className="in-btn sm ghost" onClick={() => flag('ork', 'OpenRocket file')} disabled={staged.some((x) => x.target === 'ork')}>Flag</button>
                  </figure>
                )}
              </div>
            </Section>
          )}

          {/* Staged change requests to send */}
          {(staged.length > 0 || true) && (
            <Section title="Request changes">
              {staged.map((s) => (
                <div key={s.target} className="sd-staged">
                  <span className="in-pill">{s.targetLabel}</span>
                  <input className="sd-note" value={s.body} onChange={(e) => setBody(s.target, e.target.value)} placeholder={`What needs fixing on ${s.targetLabel}?`} />
                  <button className="in-btn sm ghost" onClick={() => unstage(s.target)}>✕</button>
                </div>
              ))}
              <textarea className="sd-note" value={generalNote} onChange={(e) => setGeneralNote(e.target.value)} placeholder="General note to the team (optional)…" rows={2} />
              <div className="in-bar">
                <button className="in-btn warn" disabled={busy || (staged.length === 0 && !generalNote.trim())} onClick={submitChanges}>
                  Send {staged.length + (generalNote.trim() ? 1 : 0)} change request{staged.length + (generalNote.trim() ? 1 : 0) === 1 ? '' : 's'}
                </button>
              </div>
            </Section>
          )}

          {/* Existing threads */}
          {(sub.changeRequests ?? []).length > 0 && (
            <Section title="Change-request threads">
              {(sub.changeRequests ?? []).map((cr) => (
                <ReviewerThread key={cr.id} subId={sub.id} cr={cr} reviewer={reviewerId} />
              ))}
            </Section>
          )}
        </div>

        <footer className="sd-foot in-bar">
          <button className="in-btn primary" onClick={onApprove}>Approve</button>
          <button className="in-btn warn" onClick={onReject}>Reject</button>
          <button className="in-btn danger" onClick={onDelete}>Delete</button>
        </footer>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sd-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function ReviewerThread({ subId, cr, reviewer }: { subId: string; cr: ChangeRequest; reviewer: { id?: string; name?: string; email?: string } }) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className={`sd-cr ${cr.status === 'resolved' ? 'resolved' : ''}`}>
      <div className="sd-cr-head">
        <strong>{cr.targetLabel ?? cr.target}</strong>
        <span className={`in-pill ${cr.status === 'open' ? 'sub-changes_requested' : 'sub-approved'}`}>{cr.status}</span>
      </div>
      <ul className="sd-cr-thread">
        {cr.messages.map((m) => (
          <li key={m.id} className={`sd-cr-msg ${m.author}`}><span className="sd-cr-author">{m.author === 'reviewer' ? 'You' : m.authorName || 'Team'}</span><span>{m.body}</span></li>
        ))}
      </ul>
      {cr.status === 'open' && (
        <div className="in-bar">
          <input className="sd-note" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply…" />
          <button className="in-btn sm" disabled={busy || !reply.trim()} onClick={async () => { setBusy(true); await PortalService.addChangeMessage(subId, cr.id, { author: 'reviewer', body: reply.trim(), userId: reviewer.id, name: reviewer.name }); setReply(''); setBusy(false); }}>Reply</button>
          <button className="in-btn sm ghost" disabled={busy} onClick={async () => { setBusy(true); await PortalService.resolveChangeRequest(subId, cr.id, reviewer); setBusy(false); }}>Mark resolved</button>
        </div>
      )}
    </div>
  );
}
