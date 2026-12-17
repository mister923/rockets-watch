import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';

/**
 * Passwordless sign-in: request a one-time code by email, then verify it.
 * In dev the code is printed to the relay console. Clerk replaces this later.
 */
export function LoginPage() {
  const [params] = useSearchParams();
  const next = params.get('next');
  const { user, memberships, requestCode, signIn, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onRequest = async () => {
    if (!email.trim()) return;
    setBusy(true);
    const ok = await requestCode(email.trim()).catch(() => false);
    setBusy(false);
    setMsg(ok ? 'Code sent — check your email.' : 'Could not send a code. Please try again shortly.');
    if (ok) setStage('code');
  };

  const onVerify = async () => {
    setBusy(true);
    const ok = await signIn(email.trim(), code.trim()).catch(() => false);
    setBusy(false);
    setMsg(ok ? null : 'Invalid or expired code.');
  };

  if (user) {
    if (next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login')) return <Navigate replace to={next} />;
    return (
      <div className="input-page">
        <main className="input-body">
          <div className="in-card" style={{ maxWidth: 480, margin: '3rem auto' }}>
            <h3>Signed in</h3>
            <p>
              {user.displayName || user.email} <span className="in-muted">({user.email})</span>
            </p>
            <p className="in-muted">{memberships.map((m) => `${m.role} · ${m.eventId ?? 'all events'}`).join(', ') || 'Viewing access is being prepared. Refresh to retry.'}</p>
            <p>View <Link to="/salvo">Launch Ops</Link> or the <Link to="/freq">frequency desk</Link>. An event administrator grants editing roles.</p>
            <div className="in-bar">
              <Link className="in-btn" to="/input">
                Go to Input
              </Link>
              <button className="in-btn" onClick={signOut}>
                Sign out
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="input-page">
      <main className="input-body">
        <div className="in-card" style={{ maxWidth: 420, margin: '3rem auto' }}>
          <h3>Sign in</h3>
          <p>Use your email code for viewing access. A shared access code is not needed for Launch Ops or the frequency desk.</p>
          <label className="in-field wide">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={stage === 'code'}
              placeholder="you@school.edu"
            />
          </label>
          {stage === 'code' && (
            <label className="in-field wide">
              <span>6-digit code</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="123456" />
            </label>
          )}
          <div className="in-bar">
            {stage === 'email' ? (
              <button className="in-btn primary" disabled={busy || !email.trim()} onClick={onRequest}>
                {busy ? 'Sending…' : 'Send code'}
              </button>
            ) : (
              <>
                <button className="in-btn primary" disabled={busy || code.length < 6} onClick={onVerify}>
                  {busy ? 'Verifying…' : 'Verify & sign in'}
                </button>
                <button className="in-btn" onClick={() => setStage('email')}>
                  Back
                </button>
              </>
            )}
          </div>
          {msg && <p className="in-muted">{msg}</p>}
          <p className="in-muted" style={{ marginTop: '1rem' }}>
            New here? <Link to="/signup">Create an account</Link>.
          </p>
        </div>
      </main>
    </div>
  );
}
