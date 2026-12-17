import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Notice, PasswordField } from '../components/AccountFields';
import { useAuth } from '../lib/auth';
import { isUnlocked, unlock } from '../lib/gate';
import '../styles/gate.css';

/**
 * /overlay only. OBS loads it unattended, so its address carries the display
 * key (?gate=<hash>). Anyone signed in can open it too. The key shows graphics
 * and nothing else: it is not an account and cannot change event data.
 */
export function PageGate({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const [ok, setOk] = useState(isUnlocked);
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  if (user || ok) return <>{children}</>;
  if (isLoading) return null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await unlock(code.trim()).catch(() => false)) setOk(true);
    else setWrong(true);
  };
  return (
    <main className="acct-page">
      <form className="acct-card" onSubmit={(e) => void submit(e)}>
        <p className="gate-kicker">ROCKETS.WATCH</p>
        <h1>Broadcast overlay</h1>
        <p className="acct-lede">This page is for OBS and display screens.</p>
        <Link className="gate-btn" to={`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}>Sign in</Link>
        <p className="acct-or">or, on a display screen</p>
        {wrong && <Notice kind="error">That display code is not right.</Notice>}
        <PasswordField label="Display code" name="display-code" autoComplete="off" value={code} onChange={(e) => { setCode(e.target.value); setWrong(false); }} />
        <button type="submit" className="acct-btn" disabled={!code.trim()}>Open with the display code</button>
      </form>
    </main>
  );
}
