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
    const isFlagged = staged.some((x) => x.target === key);
    return (
      <div key={String(key)} className={`sd-field${isFlagged ? ' is-flagged' : ''}`}>
        <span className="sd-field-k">{label}</span>
        <span className="sd-field-v">{String(value)}</span>
        <button
          className="sd-flag"
          title={isFlagged ? 'Unflag' : `Flag “${label}” for changes`}
          aria-label={isFlagged ? `Unflag ${label}` : `Flag ${label} for changes`}
          onClick={() => (isFlagged ? unstage(String(key)) : flag(String(key), label))}
        >
          ⚑
        </button>
      </div>
    );
  };

  return (
    <div className="sd-overlay" role="dialog" aria-modal onClick={onClose}>
      <div className="sd-modal" onClick={(e) => e.stopPropagation()}>
        <header className="sd-head">
          <div className="sd-head-title">
            <strong>{f.teamName ?? '(no name)'}</strong>
            <span className="sd-head-sub">{f.universityName ?? ''}</span>
          </div>
          <div className="sd-head-right">
            <span className={`in-pill sub-${sub.status}`}>{sub.status.replace(/_/g, ' ')}</span>
            <button className="sd-close" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </header>

        <div className="sd-body">
          <Section title="Team">{TEAM_FIELDS.map(fieldRow)}</Section>
          <Section title="Rocket">{ROCKET_FIELDS.map(fieldRow)}</Section>

          {f.members && f.members.length > 0 && (
            <Section title="Members">
              <div className={`sd-field${staged.some((x) => x.target === 'members') ? ' is-flagged' : ''}`}>
                <span className="sd-field-k">Roster</span>
                <span className="sd-field-v">{f.members.map((m) => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(', ')}</span>
                <button
                  className="sd-flag"
                  title="Flag the member roster for changes"
                  aria-label="Flag members for changes"
                  onClick={() => (staged.some((x) => x.target === 'members') ? unstage('members') : flag('members', 'Members'))}
                >
                  ⚑
                </button>
              </div>
            </Section>
          )}

          {f.social && Object.values(f.social).some(Boolean) && (
            <Section title="Social">
              {(Object.entries(f.social) as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="sd-field"><span className="sd-field-k">{k}</span><span className="sd-field-v">{v}</span><span /></div>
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
                      <button
                        className={`sd-flag-tile${staged.some((x) => x.target === `media:${m.id}`) ? ' is-flagged' : ''}`}
                        onClick={() => (staged.some((x) => x.target === `media:${m.id}`) ? unstage(`media:${m.id}`) : flag(`media:${m.id}`, `${m.role.replace(/_/g, ' ')} image`))}
                      >
                        ⚑ {staged.some((x) => x.target === `media:${m.id}`) ? 'Flagged' : 'Flag'}
                      </button>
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
                    <button
                      className={`sd-flag-tile${staged.some((x) => x.target === 'ork') ? ' is-flagged' : ''}`}
                      onClick={() => (staged.some((x) => x.target === 'ork') ? unstage('ork') : flag('ork', 'OpenRocket file'))}
                    >
                      ⚑ {staged.some((x) => x.target === 'ork') ? 'Flagged' : 'Flag'}
                    </button>
                  </figure>
                )}
              </div>
            </Section>
          )}

          {/* Staged change requests to send */}
          <Section title="Request changes">
            {staged.length === 0 && !generalNote.trim() && (
              <p className="sd-hint">Flag <span aria-hidden>⚑</span> any field or upload above to request a specific change, or leave a general note below.</p>
            )}
            {staged.map((s) => (
              <div key={s.target} className="sd-staged">
                <span className="sd-staged-target">⚑ {s.targetLabel}</span>
                <input className="sd-note" value={s.body} onChange={(e) => setBody(s.target, e.target.value)} placeholder={`What needs fixing on ${s.targetLabel}?`} />
                <button className="sd-close sm" aria-label={`Remove ${s.targetLabel} flag`} onClick={() => unstage(s.target)}>✕</button>
              </div>
            ))}
            <textarea className="sd-note" value={generalNote} onChange={(e) => setGeneralNote(e.target.value)} placeholder="General note to the team (optional)…" rows={2} />
            <div className="sd-composer-bar">
              <button className="in-btn warn" disabled={busy || (staged.length === 0 && !generalNote.trim())} onClick={submitChanges}>
                Send {staged.length + (generalNote.trim() ? 1 : 0) || ''} change request{staged.length + (generalNote.trim() ? 1 : 0) === 1 ? '' : 's'}
              </button>
            </div>
          </Section>

          {/* Existing threads */}
          {(sub.changeRequests ?? []).length > 0 && (
            <Section title="Change-request threads">
              {(sub.changeRequests ?? []).map((cr) => (
                <ReviewerThread key={cr.id} subId={sub.id} cr={cr} reviewer={reviewerId} />
              ))}
            </Section>
          )}
        </div>

        <footer className="sd-foot">
          <button className="in-btn primary" onClick={onApprove}>Approve</button>
          <button className="in-btn" onClick={onReject}>Reject</button>
          <span className="sd-foot-spacer" />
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
