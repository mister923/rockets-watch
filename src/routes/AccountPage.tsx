import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Field, Notice, PasswordField } from '../components/AccountFields';
import { SignInCard } from '../components/SignInCard';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { membershipsForEvent, roleLabel } from '../eventData/roles';
import { authClient, useAuth } from '../lib/auth';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../lib/passwordRules';
import { canOpen, PAGES, ROLE_DESCRIPTIONS, type PageInfo } from '../lib/pageAccess';

/** /account — who you are here, what you can open, your password, and signing out. */
export function AccountPage() {
  // Always the real account: "view as" never shows or changes somebody else's settings.
  const { realUser: user, isLoading, hasPassword, signOut } = useAuth();
  if (isLoading) return <main className="acct-page" aria-busy="true" />;
  if (!user) return <main className="acct-page"><SignInCard footer={<>New here? <Link to="/signup">Create an account</Link></>} /></main>;
  return (
    <main className="acct-page">
      <div className="acct-wide">
        <header className="acct-head">
          <div>
            <p className="gate-kicker"><Link to="/">ROCKETS.WATCH</Link></p>
            <h1>Your account</h1>
          </div>
          <button className="acct-btn" onClick={signOut}>Sign out</button>
        </header>
        {!hasPassword && <FirstPassword />}
        <div className="acct-columns">
          <div>
            <Roles />
            <NameForm key={user.displayName} name={user.displayName ?? ''} email={user.email} />
          </div>
          <div>
            {hasPassword && <PasswordForm />}
            <Everywhere />
          </div>
        </div>
      </div>
    </main>
  );
}

function Roles() {
  const { memberships } = useAuth();
  const { activeEventId, events } = useActiveEvent();
  const held = membershipsForEvent(memberships, activeEventId).filter((m, _i, all) => m.role !== 'viewer' || all.length === 1);
  const pages = (Object.values(PAGES) as PageInfo[]).filter((p) => p.perms && canOpen(p, memberships, activeEventId));
  return (
    <section className="acct-panel">
      <h2>What you can do</h2>
      <p className="acct-hint">For {events.find((e) => e.id === activeEventId)?.name ?? 'this event'}.</p>
      {held.length === 0 && <p>You have no role yet. Ask an event administrator to add one.</p>}
      <ul className="acct-held">
        {held.map((m) => (
          <li key={m.id}><strong>{roleLabel(m.role)}{m.status === 'pending' && ' (waiting for approval)'}</strong><span>{ROLE_DESCRIPTIONS[m.role]}</span></li>
        ))}
      </ul>
      {pages.length > 0 && (
        <nav className="acct-pages" aria-label="Pages you can open">
          {pages.map((p) => <Link key={p.path} to={p.path}>{p.label}</Link>)}
        </nav>
      )}
    </section>
  );
}

function NameForm({ name, email }: { name: string; email: string }) {
  const { refresh } = useAuth();
  const [value, setValue] = useState(name);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await authClient.saveName(value);
    if (r.ok) await refresh();
    setBusy(false);
    setResult(r.ok ? { ok: true, text: 'Name saved.' } : { ok: false, text: r.error! });
  };
  return (
    <form className="acct-panel" onSubmit={(e) => void submit(e)}>
      <h2>Your details</h2>
      <Field label="Name" name="name" autoComplete="name" value={value} onChange={(e) => { setValue(e.target.value); setResult(null); }} error={result && !result.ok ? result.text : null} />
      <Field label="Email" type="email" value={email} readOnly hint="You sign in with this address. To use another one, create an account with it." />
      <div className="acct-row">
        <button type="submit" className="acct-btn" disabled={busy || !value.trim() || value.trim() === name}>Save name</button>
        {result?.ok && <span role="status">{result.text}</span>}
      </div>
    </form>
  );
}

function PasswordForm() {
  const { realUser, refresh } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<{ field: 'current' | 'next'; text: string } | null>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const fail = (field: 'current' | 'next', text: string) => {
    setProblem({ field, text });
    (field === 'current' ? currentRef : nextRef).current?.focus();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setDone(false);
    if (!current) return fail('current', 'Enter your current password.');
    const weak = passwordProblem(next, realUser?.email);
    if (weak) return fail('next', weak);
    setBusy(true);
    const r = await authClient.changePassword(current, next);
    setBusy(false);
    if (!r.ok || !r.token) return fail(r.code === 'weak_password' ? 'next' : 'current', r.error!);
    authClient.setToken(r.token);
    setCurrent('');
    setNext('');
    setProblem(null);
    setDone(true);
    void refresh();
  };
  return (
    <form className="acct-panel" onSubmit={(e) => void submit(e)} noValidate>
      <h2>Change password</h2>
      {done && <Notice kind="ok">Password changed. Your other devices have been signed out.</Notice>}
      <input type="email" name="email" autoComplete="username" value={realUser?.email ?? ''} readOnly hidden />
      <PasswordField ref={currentRef} label="Current password" name="current-password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={problem?.field === 'current' ? problem.text : null} />
      <PasswordField ref={nextRef} label="New password" name="new-password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={problem?.field === 'next' ? problem.text : null} hint={`At least ${MIN_PASSWORD_LENGTH} characters.`} />
      <button type="submit" className="acct-btn" disabled={busy}>{busy ? 'One moment…' : 'Change password'}</button>
    </form>
  );
}

/** Signed in since before passwords existed: choose one now rather than when this session runs out. */
function FirstPassword() {
  const { realUser } = useAuth();
  const [choosing, setChoosing] = useState(false);
  if (choosing) return <SignInCard title="Choose a password" initialEmail={realUser?.email} first />;
  return (
    <section className="acct-panel">
      <h2>Choose a password</h2>
      <p>You last signed in with an emailed code. Sign-in now uses a password, so choose one while you are here.</p>
      <button className="gate-btn" onClick={() => setChoosing(true)}>Choose a password</button>
    </section>
  );
}

function Everywhere() {
  const { signOut } = useAuth();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <section className="acct-panel">
      <h2>Lost a device?</h2>
      <p>This signs you out on every phone and computer, including this one.</p>
      {problem && <Notice kind="error">{problem}</Notice>}
      <button className="acct-btn" onClick={() => void authClient.signOutEverywhere().then((r) => (r.ok ? signOut() : setProblem(r.error!)))}>Sign out everywhere</button>
    </section>
  );
}
