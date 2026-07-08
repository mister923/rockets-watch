import { useCallback, useEffect, useState } from 'react';
import type { EventState, Team, TeamInvite } from '../../eventData/types';
import {
  InviteService,
  MembershipService,
  TeamAccountService,
  WaiverService,
  regenerateJoinCode,
  type TeamMemberAccount,
} from '../../eventData/services';

/**
 * Team collaboration — the roster (members + roles + pending/active status), the
 * shareable join code, email invites, and (for the captain) confirm/promote/remove
 * controls. Members and invites are GLOBAL rows (users/memberships/invites), so
 * this fetches them directly rather than reading EventState.
 */
export function TeamCollaborationPanel({ team, isCaptain, currentUserId, state, onChanged }: { team: Team; isCaptain: boolean; currentUserId?: string; state: EventState; onChanged?: () => void }) {
  const [roster, setRoster] = useState<TeamMemberAccount[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [r, inv] = await Promise.all([TeamAccountService.roster(team.id), InviteService.listForTeam(team.id)]);
    setRoster(r);
    setInvites(inv.filter((i) => i.status === 'pending'));
    setLoading(false);
  }, [team.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const joinCode = team.joinCode ?? '';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const signedCount = roster.filter((r) => r.membership.waiverSignedAt).length;

  const act = async (fn: () => Promise<unknown>, note: string) => {
    setBusy(true);
    try {
      await fn();
      setMsg(note);
      await load();
      onChanged?.();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="portal-card">
        <h2>Your team</h2>
        <p className="portal-help">Everyone here can collaborate on your entry. Share the join code (or an invite link) so teammates can join — you confirm them.</p>
        <div className="portal-grid">
          <label className="portal-field">
            <span>Join code</span>
            <div className="portal-inline">
              <input readOnly value={joinCode || '—'} />
              {isCaptain && (
                <button className="portal-btn ghost" disabled={busy} onClick={() => act(async () => { regenerateJoinCode(team.id); }, joinCode ? 'New join code generated.' : 'Join code ready.')}>
                  {joinCode ? 'Regenerate' : 'Generate'}
                </button>
              )}
            </div>
          </label>
        </div>
      </section>

      <section className="portal-card">
        <h2>Members &amp; waivers</h2>
        <p className="portal-help">Every attendee must sign the IREC waiver to participate — <strong>{signedCount} of {roster.length}</strong> signed.</p>
        {loading ? (
          <p className="portal-help">Loading roster…</p>
        ) : roster.length === 0 ? (
          <p className="portal-help">No accounts linked yet.</p>
        ) : (
          <table className="portal-table">
            <thead className="portal-memberhead">
              <tr><th>Member</th><th>Role</th><th>Status</th><th>Waiver</th>{isCaptain && <th></th>}</tr>
            </thead>
            <tbody>
              {roster.map(({ membership, user }) => {
                const pending = membership.status === 'pending';
                const isSelf = user?.id === currentUserId;
                const signed = !!membership.waiverSignedAt;
                return (
                  <tr key={membership.id}>
                    <td>{user?.displayName || user?.email || membership.userId}{isSelf ? ' (you)' : ''}</td>
                    <td>{membership.role === 'teamCaptain' ? 'Captain' : 'Member'}</td>
                    <td><span className={`portal-pill ${pending ? 'warn' : 'ok'}`}>{pending ? 'pending' : 'active'}</span></td>
                    <td>
                      {signed ? <span className="portal-pill ok">signed</span>
                        : isSelf ? <button className="portal-btn primary sm" disabled={busy} onClick={() => act(() => WaiverService.sign(membership.id), 'Waiver signed.')}>Sign</button>
                        : <span className="portal-pill warn">pending</span>}
                    </td>
                    {isCaptain && (
                      <td className="portal-rowactions">
                        {pending && <button className="portal-btn ghost sm" disabled={busy} onClick={() => act(() => MembershipService.confirm(membership.id), 'Member confirmed.')}>Confirm</button>}
                        {!pending && membership.role === 'teamMember' && <button className="portal-btn ghost sm" disabled={busy} onClick={() => act(() => MembershipService.setRole(membership.id, 'teamCaptain'), 'Promoted to captain.')}>Make captain</button>}
                        {!isSelf && <button className="portal-btn ghost sm" disabled={busy} onClick={() => act(() => MembershipService.revoke(membership.id), 'Member removed.')}>Remove</button>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {isCaptain && (
        <section className="portal-card">
          <h2>Invite a teammate</h2>
          <div className="portal-grid">
            <label className="portal-field">
              <span>Email</span>
              <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="teammate@school.edu" />
            </label>
          </div>
          <div className="portal-bar">
            <button
              className="portal-btn primary"
              disabled={busy || !inviteEmail.trim()}
              onClick={() => act(async () => { await InviteService.create({ teamId: team.id, email: inviteEmail.trim() }); setInviteEmail(''); }, 'Invite created.')}
            >
              Send invite
            </button>
          </div>
          {invites.length > 0 && (
            <ul className="portal-list">
              {invites.map((inv) => (
                <li key={inv.id}>
                  <span>{inv.email}</span>
                  <span className="portal-inline">
                    <button className="portal-btn ghost sm" onClick={() => navigator.clipboard?.writeText(`${origin}/team-portal?tab=manage&invite=${inv.token}`)}>Copy link</button>
                    <button className="portal-btn ghost sm" disabled={busy} onClick={() => act(() => InviteService.revoke(inv.id), 'Invite revoked.')}>Revoke</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="portal-card">
        <h2>Activity</h2>
        <TeamActivity team={team} state={state} />
      </section>

      {msg && <p className="portal-savemsg">{msg}</p>}
    </>
  );
}

function TeamActivity({ team, state }: { team: Team; state: EventState }) {
  const entries = (state.audit ?? []).filter((a) => a.teamId === team.id).slice(0, 20);
  if (entries.length === 0) return <p className="portal-help">No recorded activity yet.</p>;
  return (
    <ul className="portal-list">
      {entries.map((a) => (
        <li key={a.id}>
          <span>{a.action}{a.detail ? ` — ${a.detail}` : ''}</span>
          <span className="portal-tl-when">{new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        </li>
      ))}
    </ul>
  );
}
