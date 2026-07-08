import { useState } from 'react';
import type { ChangeRequest, EventState, PortalSubmission, Team, User } from '../../eventData/types';
import { PortalService } from '../../eventData/services';

/**
 * Team-side view of the registration submissions they've made, with live status
 * and the reviewer's threaded change requests. The team replies per-item and, for
 * a field-targeted request, can edit the value inline.
 */
export function MySubmissionsPanel({ team, state, user }: { team: Team; state: EventState; user?: User | null }) {
  const subs = state.submissions.filter((s) => s.targetTeamId === team.id || s.fields.teamName === team.teamName);
  if (subs.length === 0) {
    return (
      <section className="portal-card">
        <h2>Submissions</h2>
        <p className="portal-help">You haven't submitted anything for review yet. Use “Submit / claim a team” to register.</p>
      </section>
    );
  }
  return (
    <>
      {subs.map((sub) => (
        <SubmissionCard key={sub.id} sub={sub} user={user} />
      ))}
    </>
  );
}

function SubmissionCard({ sub, user }: { sub: PortalSubmission; user?: User | null }) {
  const open = (sub.changeRequests ?? []).filter((c) => c.status === 'open');
  return (
    <section className="portal-card">
      <div className="portal-inline" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Submission</h2>
        <span className={`portal-pill ${statusTone(sub.status)}`}>{sub.status.replace(/_/g, ' ')}</span>
      </div>
      {sub.reviewNote && <p className="portal-help">Reviewer note: {sub.reviewNote}</p>}
      {(sub.changeRequests ?? []).length === 0 ? (
        <p className="portal-help">No change requests. {sub.status === 'approved' ? 'Approved — you’re all set.' : 'We’ll email you if anything is needed.'}</p>
      ) : (
        <div className="portal-crlist">
          {(sub.changeRequests ?? []).map((cr) => (
            <ChangeRequestThread key={cr.id} sub={sub} cr={cr} user={user} />
          ))}
        </div>
      )}
      {open.length > 0 && <p className="portal-savemsg">{open.length} item{open.length === 1 ? '' : 's'} need your attention.</p>}
    </section>
  );
}

function ChangeRequestThread({ sub, cr, user }: { sub: PortalSubmission; cr: ChangeRequest; user?: User | null }) {
  const [reply, setReply] = useState('');
  const [fieldVal, setFieldVal] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const isFieldTarget = cr.target in (sub.fields as Record<string, unknown>);

  const send = async () => {
    if (!reply.trim()) return;
    setBusy(true);
    await PortalService.replyToChangeRequest(sub.id, cr.id, reply.trim(), { userId: user?.id, name: user?.displayName || user?.email });
    setReply('');
    setBusy(false);
  };

  const saveField = async () => {
    setBusy(true);
    await PortalService.updateSubmissionField(sub.id, cr.target, fieldVal);
    await PortalService.replyToChangeRequest(sub.id, cr.id, `Updated ${cr.targetLabel ?? cr.target} to "${fieldVal}".`, { userId: user?.id, name: user?.displayName || user?.email });
    setBusy(false);
  };

  return (
    <div className={`portal-cr ${cr.status === 'resolved' ? 'resolved' : ''}`}>
      <div className="portal-cr-head">
        <strong>{cr.targetLabel ?? cr.target}</strong>
        <span className={`portal-pill ${cr.status === 'open' ? 'warn' : 'ok'}`}>{cr.status}</span>
      </div>
      <ul className="portal-cr-thread">
        {cr.messages.map((m) => (
          <li key={m.id} className={`portal-cr-msg ${m.author}`}>
            <span className="portal-cr-author">{m.author === 'reviewer' ? 'Reviewer' : m.authorName || 'You'}</span>
            <span>{m.body}</span>
          </li>
        ))}
      </ul>
      {cr.status === 'open' && (
        <>
          {isFieldTarget && (
            <div className="portal-inline">
              <input value={fieldVal} onChange={(e) => setFieldVal(e.target.value)} placeholder={`New ${cr.targetLabel ?? cr.target}`} />
              <button className="portal-btn ghost sm" disabled={busy || !fieldVal.trim()} onClick={saveField}>Save value</button>
            </div>
          )}
          <div className="portal-inline">
            <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to the reviewer…" />
            <button className="portal-btn primary sm" disabled={busy || !reply.trim()} onClick={send}>Reply</button>
          </div>
        </>
      )}
    </div>
  );
}

function statusTone(status: PortalSubmission['status']): string {
  if (status === 'approved') return 'ok';
  if (status === 'rejected') return 'warn';
  if (status === 'changes_requested') return 'warn';
  return '';
}
