import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { EventState, Membership, OrgRole } from '../../eventData/types';
import { ORG_ROLES, roleLabel } from '../../eventData/roles';
import { Field, Notice } from '../../components/AccountFields';
import { api, useAuth } from '../../lib/auth';
import { ROLE_DESCRIPTIONS } from '../../lib/pageAccess';
import '../../styles/gate.css';

/**
 * Staff & roles — add somebody by email, give them a role, see who has signed
 * in, and (platform administrators) turn an account off. The server decides
 * what each administrator may see and change; this screen only asks.
 */
interface Person {
  id: string;
  email: string;
  displayName?: string;
  active: boolean;
  lastLoginAt?: string;
  invitedAt?: string;
  hasPassword: boolean;
  memberships: Membership[];
}
type Message = { kind: 'ok' | 'error'; text: string; link?: string; undo?: () => void };

const isTeamRole = (m: Membership) => m.role === 'teamCaptain' || m.role === 'teamMember';
const isStaffRole = (m: Membership) => !isTeamRole(m) && m.role !== 'viewer';
const nameOf = (p: Person) => p.displayName || p.email;
const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function signInStatus(p: Person): string {
  if (p.lastLoginAt) return `Last signed in ${when(p.lastLoginAt)}`;
  if (p.invitedAt) return `Invited ${when(p.invitedAt)}, not signed in yet`;
  return 'Not signed in yet';
}

export function StaffConsole({ state }: { state: EventState }) {
  const { realUser: me } = useAuth();
  const eventId = state.eventId;
  const eventName = state.meta.name || 'this event';
  const [people, setPeople] = useState<Person[] | null>(null);
  const [globalAdmin, setGlobalAdmin] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [everyone, setEveryone] = useState(false);

  const scope = `?event=${encodeURIComponent(eventId)}`;
  const load = useCallback(async () => {
    const r = await api<{ people: Person[]; globalAdmin: boolean }>('GET', `/api/auth/staff${scope}`);
    setLoadError(r.ok ? null : r.error!);
    if (!r.ok) return;
    setPeople([...r.people!].sort((a, b) => nameOf(a).localeCompare(nameOf(b))));
    setGlobalAdmin(!!r.globalAdmin);
  }, [scope]);
  useEffect(() => void load(), [load]);

  /** Run one change, show what happened, and reload the list. */
  const act = async (fn: () => Promise<Message>) => {
    setBusy(true);
    setMessage(null);
    const done = await fn();
    await load();
    setMessage(done);
    setBusy(false);
  };

  const grantable = globalAdmin ? ORG_ROLES : ORG_ROLES.filter((r) => r !== 'superAdmin');
  const grant = (userId: string, role: OrgRole) =>
    api('POST', `/api/db/memberships${scope}`, { userId, role, eventId: role === 'superAdmin' ? null : eventId, status: 'active', createdAt: new Date().toISOString() });
  const invite = (userId: string) => api<{ link: string }>('POST', '/api/auth/staff-invite', { userId, eventId });

  const addRole = (p: Person, role: OrgRole) => act(async () => {
    const r = await grant(p.id, role);
    return r.ok ? { kind: 'ok', text: `${nameOf(p)} now has the ${roleLabel(role)} role.` } : { kind: 'error', text: r.error! };
  });
  const removeRole = (p: Person, m: Membership) => act(async () => {
    const r = await api('DELETE', `/api/db/memberships/${encodeURIComponent(m.id)}${scope}`);
    if (!r.ok) return { kind: 'error', text: r.error! };
    return m.status === 'pending'
      ? { kind: 'ok', text: `${nameOf(p)}’s request was declined.` }
      : { kind: 'ok', text: `${nameOf(p)} no longer has the ${roleLabel(m.role)} role.`, undo: () => void addRole(p, m.role as OrgRole) };
  });
  const sendInvite = (p: Person) => act(async () => {
    const r = await invite(p.id);
    return r.ok ? { kind: 'ok', text: `Invitation sent to ${p.email}.` } : { kind: 'error', text: r.error!, link: r.link };
  });
  const setActive = (p: Person, active: boolean) => act(async () => {
    const r = await api('PATCH', `/api/db/users/${encodeURIComponent(p.id)}${scope}`, { active });
    if (!r.ok) return { kind: 'error', text: r.error! };
    return { kind: 'ok', text: active ? `${nameOf(p)} can sign in again.` : `${nameOf(p)} has been signed out and cannot sign in.` };
  });

  if (loadError && !people) return <Notice kind="error">{loadError}</Notice>;
  if (!people) return <p className="acct-hint">Loading…</p>;

  const waiting = people.flatMap((p) => p.memberships.filter((m) => m.status === 'pending' && isStaffRole(m)).map((m) => ({ p, m })));
  const staff = people.filter((p) => p.memberships.some((m) => isStaffRole(m) && m.status !== 'pending') || (p.invitedAt && !p.memberships.some(isTeamRole)));
  const matches = (p: Person) => `${p.displayName ?? ''} ${p.email} ${p.memberships.map((m) => roleLabel(m.role)).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase());
  const listed = (everyone ? people : staff).filter(matches);
  const row = { me: me?.id, busy, globalAdmin, grantable, addRole, removeRole, sendInvite, setActive };

  return (
    <div className="staff">
      <AddPerson eventName={eventName} roles={grantable} busy={busy} onAdd={(input) => act(async () => {
        const user = await api<{ row: { id: string } }>('POST', `/api/db/users${scope}`, { email: input.email, displayName: input.name || undefined, kind: 'org' });
        if (!user.ok) return { kind: 'error', text: user.error! };
        const role = await grant(user.row!.id, input.role);
        if (!role.ok) return { kind: 'error', text: role.error! };
        const added = `${input.name || input.email} is now ${roleLabel(input.role)}.`;
        if (!input.invite) return { kind: 'ok', text: `${added} They can sign in with ${input.email}.` };
        const sent = await invite(user.row!.id);
        return sent.ok ? { kind: 'ok', text: `${added} We emailed them how to sign in.` } : { kind: 'error', text: `${added} ${sent.error}`, link: sent.link };
      })} />

      {message && (
        <Notice kind={message.kind}>
          <span>{message.text}</span>
          {message.undo && <button className="acct-link" onClick={message.undo}>Undo</button>}
          {message.link && <button className="acct-link" onClick={() => void navigator.clipboard.writeText(message.link!)}>Copy sign-in link</button>}
        </Notice>
      )}

      {waiting.length > 0 && (
        <section className="acct-panel staff-waiting">
          <h2>Waiting for you</h2>
          <ul>
            {waiting.map(({ p, m }) => (
              <li key={m.id}>
                <span><strong>{nameOf(p)}</strong> {p.displayName && <span className="acct-hint">{p.email}</span>} asks to be a {roleLabel(m.role)}.</span>
                <span className="acct-row">
                  <button className="acct-btn solid" disabled={busy} onClick={() => void addRole(p, m.role as OrgRole)}>Approve</button>
                  <button className="acct-btn" disabled={busy} onClick={() => void removeRole(p, m)}>Decline</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="acct-panel">
        <div className="staff-head">
          <h2>{everyone ? 'Everyone with an account' : `Staff for ${eventName}`} <span className="acct-hint">{listed.length}</span></h2>
          <input type="search" className="staff-search" aria-label="Find a person" placeholder="Find a person or role" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {listed.length === 0
          ? <p className="acct-hint">{query ? 'Nobody matches that search.' : 'No staff yet. Add the first person above.'}</p>
          : <ul className="staff-list">{listed.map((p) => <PersonRow key={p.id} p={p} {...row} />)}</ul>}
        <button className="acct-link" onClick={() => setEveryone((v) => !v)}>
          {everyone ? 'Show staff only' : `Show everyone with an account, including viewers and teams (${people.length})`}
        </button>
      </section>

      <details className="acct-panel">
        <summary>What each role can do</summary>
        <dl className="staff-roles">{ORG_ROLES.map((r) => <div key={r}><dt>{roleLabel(r)}</dt><dd>{ROLE_DESCRIPTIONS[r]}</dd></div>)}</dl>
      </details>
    </div>
  );
}

function AddPerson({ eventName, roles, busy, onAdd }: { eventName: string; roles: OrgRole[]; busy: boolean; onAdd: (p: { email: string; name: string; role: OrgRole; invite: boolean }) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<OrgRole | ''>('');
  const [invite, setInvite] = useState(true);
  const [problem, setProblem] = useState<'email' | 'role' | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setProblem('email');
    if (!role) return setProblem('role');
    setProblem(null);
    await onAdd({ email: address, name: name.trim(), role, invite });
    setEmail('');
    setName('');
  };
  return (
    <form className="acct-panel" onSubmit={(e) => void submit(e)} noValidate>
      <h2>Add someone</h2>
      <p className="acct-hint">They get this role for {eventName}. If they already have an account, the role is added to it.</p>
      <div className="staff-add">
        <Field label="Email" type="email" name="staff-email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} error={problem === 'email' ? 'Enter a full email address.' : null} />
        <Field label="Name (optional)" name="staff-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="acct-field">
          <label htmlFor="staff-role">Role</label>
          <div className={`acct-box${problem === 'role' ? ' error' : ''}`}>
            <select id="staff-role" value={role} onChange={(e) => setRole(e.target.value as OrgRole)} aria-describedby="staff-role-about">
              <option value="" disabled>Choose a role</option>
              {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
          </div>
          {problem === 'role' && <p className="acct-field-error">Choose a role.</p>}
        </div>
      </div>
      <p id="staff-role-about" className="staff-about" aria-live="polite">{role ? ROLE_DESCRIPTIONS[role] : 'Choose a role to see what it can do.'}</p>
      <div className="acct-row">
        <button type="submit" className="acct-btn solid" disabled={busy}>{busy ? 'One moment…' : invite ? 'Add and send invitation' : 'Add'}</button>
        <label className="acct-check"><input type="checkbox" checked={invite} onChange={(e) => setInvite(e.target.checked)} /> Email them how to sign in</label>
      </div>
    </form>
  );
}

interface RowProps {
  p: Person;
  me?: string;
  busy: boolean;
  globalAdmin: boolean;
  grantable: OrgRole[];
  addRole: (p: Person, role: OrgRole) => Promise<void>;
  removeRole: (p: Person, m: Membership) => Promise<void>;
  sendInvite: (p: Person) => Promise<void>;
  setActive: (p: Person, active: boolean) => Promise<void>;
}

function PersonRow({ p, me, busy, globalAdmin, grantable, addRole, removeRole, sendInvite, setActive }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  const isMe = p.id === me;
  const roles = useMemo(() => p.memberships.filter((m) => m.status !== 'pending' && (m.role !== 'viewer' || !p.memberships.some((x) => x.role !== 'viewer' && x.status !== 'pending'))), [p.memberships]);
  const fixed = (m: Membership) =>
    m.role === 'viewer' || isTeamRole(m) || (m.eventId == null && !globalAdmin) || (isMe && (m.role === 'superAdmin' || m.role === 'eventAdmin'));
  return (
    <li className={p.active ? '' : 'off'}>
      <div className="staff-who">
        <strong>{nameOf(p)}{isMe && ' (you)'}</strong>
        {p.displayName && <span>{p.email}</span>}
        <span className="acct-hint">{p.active ? signInStatus(p) : 'Account turned off'}</span>
      </div>
      <div className="staff-can">
        {roles.map((m) => (
          <span key={m.id} className="staff-chip">
            {roleLabel(m.role)}{m.eventId == null && ' (all events)'}
            {!fixed(m) && <button disabled={busy} aria-label={`Remove ${roleLabel(m.role)} from ${nameOf(p)}`} title="Remove this role" onClick={() => void removeRole(p, m)}>×</button>}
          </span>
        ))}
        {p.active && (
          <select className="staff-more" aria-label={`Add a role to ${nameOf(p)}`} value="" disabled={busy} onChange={(e) => void addRole(p, e.target.value as OrgRole)}>
            <option value="" disabled>Add a role</option>
            {grantable.filter((r) => r !== 'viewer' && !p.memberships.some((m) => m.role === r && m.status !== 'pending')).map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
        )}
      </div>
      <div className="staff-do">
        {p.active && !p.lastLoginAt && p.memberships.some(isStaffRole) && <button className="acct-link" disabled={busy} onClick={() => void sendInvite(p)}>{p.invitedAt ? 'Resend invitation' : 'Send invitation'}</button>}
        {globalAdmin && !isMe && !p.active && <button className="acct-link" disabled={busy} onClick={() => void setActive(p, true)}>Turn account on</button>}
        {globalAdmin && !isMe && p.active && !confirming && <button className="acct-link" disabled={busy} onClick={() => setConfirming(true)}>Turn account off</button>}
        {confirming && (
          <span className="acct-row">
            <span>Sign them out and block sign-in?</span>
            <button className="acct-btn danger" disabled={busy} onClick={() => { setConfirming(false); void setActive(p, false); }}>Turn off</button>
            <button className="acct-btn" onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        )}
      </div>
    </li>
  );
}
