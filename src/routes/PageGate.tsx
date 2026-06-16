import { useState, type ReactNode } from 'react';
import { isUnlocked, unlock } from '../lib/gate';
import '../styles/gate.css';

/**
 * Wraps a protected page. If the shared access code hasn't been entered
 * (this browser), it renders the sign-in screen instead of the page. Once
 * unlocked, every protected page stays unlocked until the browser is cleared.
 */
export function PageGate({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(isUnlocked());
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);

  if (ok) return <>{children}</>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const good = await unlock(pw);
    setBusy(false);
    if (good) setOk(true);
    else {
      setErr(true);
      setPw('');
    }
  };

  return (
    <div className="gate-page">
      <form className="gate-card" onSubmit={submit}>
        <p className="gate-kicker">ROCKETS.WATCH</p>
        <h1>Sign in</h1>
        <p className="gate-lede">This area is private. Enter the access code to continue.</p>
        <input
          type="password"
          className={`gate-input${err ? ' error' : ''}`}
          placeholder="Access code"
          value={pw}
          autoFocus
          onChange={(e) => {
            setPw(e.target.value);
            setErr(false);
          }}
        />
        {err && <p className="gate-err">Incorrect code — try again.</p>}
        <button type="submit" className="gate-btn" disabled={busy || !pw}>
          {busy ? 'Checking…' : 'Enter'}
        </button>
        <p className="gate-credit">a hobby project by Matt Ryan</p>
      </form>
    </div>
  );
}
