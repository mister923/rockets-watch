import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { isUnlocked, unlock } from '../lib/gate';
import { useAuth } from '../lib/auth';
import '../styles/gate.css';

/** Machine/OBS surfaces retain display-code access; operator pages use AuthGate.
 * A display code never creates an account or confers event write permissions. */
export function PageGate({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const [ok, setOk] = useState(isUnlocked());
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  if (user || ok) return <>{children}</>;
  if (isLoading) return <p>Checking your account…</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const good = await unlock(pw).catch(() => false);
    setBusy(false);
    if (good) setOk(true); else { setErr(true); setPw(''); }
  };
  return <div className="gate-page"><form className="gate-card" onSubmit={submit}>
    <p className="gate-kicker">ROCKETS.WATCH</p><h1>Display access</h1>
    <p className="gate-lede">For an OBS or display browser, enter its display access code. Operators can <Link to={`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}>sign in with their email</Link>.</p>
    <input type="password" className={`gate-input${err ? ' error' : ''}`} placeholder="Display access code" value={pw} autoFocus onChange={(e) => { setPw(e.target.value); setErr(false); }} />
    {err && <p className="gate-err">Incorrect code — try again.</p>}
    <button type="submit" className="gate-btn" disabled={busy || !pw}>{busy ? 'Checking…' : 'Open display'}</button>
    <p className="gate-credit">Display access does not grant account or event editing permissions.</p>
  </form></div>;
}
