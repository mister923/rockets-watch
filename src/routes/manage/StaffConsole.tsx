import { useEffect, useMemo, useState } from 'react';
import type { EventState, Membership, OrgRole, User } from '../../eventData/types';
import { UserService, MembershipService } from '../../eventData/services';
import { ORG_ROLES, ROLE_LABELS, roleLabel } from '../../eventData/roles';
import { useAuth } from '../../lib/auth';

/**
 * Staff & access — the org-side counterpart to team roster management. List
 * every staff account, grant/revoke any org role for this event, and provision
 * new staff by email. Because sign-in is passwordless, granting a role IS the
 * invite: the person signs in with that email and their memberships appear.
 *
 * The bootstrap card seeds the first Super Admin so enforcement can be turned on
 * without locking anyone out (see [[round3-launchops-decisions]]).
 */

const GRANTABLE: OrgRole[] = ORG_ROLES; // includes superAdmin/eventAdmin — restrict via can() at call sites if needed

interface StaffRow {
  user: User;
  memberships: Membership[]; // org memberships for this event
}

export function StaffConsole({ state }: { state: EventState }) {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('rso');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const [u, m] = await Promise.all([UserService.list(), MembershipService.listForEvent(state.eventId)]);
      setUsers(Array.isArray(u) ? u : []);
      setMemberships(Array.isArray(m) ? m : []);
    } catch {
      /* relay offline */
    }
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.eventId]);

  // Staff = users holding at least one ORG role for this event (exclude team roles).
  const rows: StaffRow[] = useMemo(() => {
    const orgMems = memberships.filter((m) => m.role !== 'teamCaptain' && m.role !== 'teamMember');
    const byUser = new Map<string, Membership[]>();
    for (const m of orgMems) byUser.set(m.userId, [...(byUser.get(m.userId) ?? []), m]);
    const byId = new Map(users.map((u) => [u.id, u]));
    return [...byUser.entries()]
      .map(([userId, mems]) => ({ user: byId.get(userId), memberships: mems }))
      .filter((r): r is StaffRow => !!r.user)
      .sort((a, b) => (a.user.displayName || a.user.email).localeCompare(b.user.displayName || b.user.email));
  }, [users, memberships]);

  const grant = async (targetEmail: string, targetRole: OrgRole) => {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean) return;
    setBusy(true);
    setMsg(null);
    try {
      const user = await UserService.upsert({ email: clean, kind: 'org' });
      // Avoid a duplicate identical grant.
      const dup = memberships.find((m) => m.userId === user.id && m.role === targetRole);
      if (!dup) await MembershipService.grant(user.id, targetRole, { eventId: state.eventId, status: 'active' });
      setEmail('');
      await refresh();
      setMsg(`${clean} is now ${roleLabel(targetRole)}. They can sign in with this email.`);
    } finally {
      setBusy(false);
    }
  };

  const addRole = async (user: User, targetRole: OrgRole) => {
    setBusy(true);
    try {
      const dup = memberships.find((m) => m.userId === user.id && m.role === targetRole);
      if (!dup) await MembershipService.grant(user.id, targetRole, { eventId: state.eventId, status: 'active' });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (m: Membership) => {
    setBusy(true);
    try {
      await MembershipService.revoke(m.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const bootstrapSelf = async () => {
    if (!me?.email) return;
    await grant(me.email, 'superAdmin');
  };

  const superAdmins = memberships.filter((m) => m.role === 'superAdmin').length;

  return (
    <div className="cx-section">
      {/* Bootstrap — seed the first admin so enforcement can't lock everyone out */}
      {superAdmins === 0 && (
        <div className="cx-card cx-warn" style={{ marginBottom: '1rem' }}>
          <h2 style={{ marginTop: 0 }}>No Super Admin yet</h2>
          <p className="cx-section-desc">
            Server-side enforcement requires at least one Super Admin, or nobody can sign in to manage roles.
            {me ? ' Bootstrap yourself as the first admin:' : ' Sign in first, then bootstrap.'}
          </p>
          {me && (
            <button className="cx-btn primary" disabled={busy} onClick={() => void bootstrapSelf()}>
              Make {me.email} a Super Admin
            </button>
          )}
        </div>
      )}

      <div className="cx-card">
        <h2 style={{ marginTop: 0 }}>Add staff</h2>
        <p className="cx-section-desc">
          Grant a role by email — this provisions their sign-in account. Sign-in is passwordless, so there is no
          separate invite step: they sign in with this email and their access appears.
        </p>
        <div className="cx-row">
          <input placeholder="person@org.edu" value={email} onChange={(e) => setEmail(e.target.value)} style={{ minWidth: 240 }} />
          <select value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
            {GRANTABLE.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
          <button className="cx-btn primary" disabled={busy || !email.trim()} onClick={() => void grant(email, role)}>
            {busy ? 'Granting…' : 'Grant role'}
          </button>
        </div>
        {msg && <p className="cx-muted" style={{ marginTop: '0.5rem' }}>{msg}</p>}
      </div>

      <div className="cx-card" style={{ marginTop: '1rem' }}>
        <div className="cx-row cx-between">
          <h2 style={{ margin: 0 }}>Staff for {state.meta.name || 'this event'}</h2>
          <span className="cx-muted">{rows.length} account{rows.length === 1 ? '' : 's'}</span>
        </div>
        {rows.length === 0 ? (
          <p className="cx-empty">No staff yet — grant a role above.</p>
        ) : (
          <table className="cx-table" style={{ marginTop: '0.75rem' }}>
            <thead>
              <tr><th>Person</th><th>Roles</th><th>Add role</th></tr>
            </thead>
            <tbody>
              {rows.map(({ user, memberships: mems }) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.displayName || user.email}</strong>
                    {user.displayName && <div className="cx-muted">{user.email}</div>}
                  </td>
                  <td>
                    <div className="cx-chips">
                      {mems.map((m) => (
                        <span key={m.id} className="cx-chip">
                          {roleLabel(m.role)}
                          {m.eventId == null && <em title="platform-global"> · global</em>}
                          <button className="cx-chip-x" title="Revoke" aria-label={`Revoke ${roleLabel(m.role)}`}
                            disabled={busy} onClick={() => void revoke(m)}>×</button>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <select defaultValue="" disabled={busy}
                      onChange={(e) => { if (e.target.value) { void addRole(user, e.target.value as OrgRole); e.target.value = ''; } }}>
                      <option value="">+ add role…</option>
                      {GRANTABLE.filter((r) => !mems.some((m) => m.role === r)).map((r) => (
                        <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
