import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { MembershipService } from '../eventData/services';
import { membershipsForEvent } from '../eventData/roles';
import '../styles/teamPortal.css';

/**
 * Public sign-up landing. Makes the "what kind of account do I create?" choice
 * obvious, then runs the passwordless email flow and grants the right role:
 *  - Student Team Manager → register a team (becomes teamCaptain on approval)
 *  - Team Member          → join a team by code / invite (captain confirms)
 *  - Volunteer / Judge     → self-serve judge access, active immediately
 */
type AccountType = 'manager' | 'member' | 'judge';

const TYPES: { id: AccountType; icon: string; title: string; blurb: string }[] = [
  { id: 'manager', icon: '🚀', title: 'Student Team Manager', blurb: 'Register your team, manage your rocket, submissions, checkpoints and judge feedback in one place.' },
  { id: 'member', icon: '👥', title: 'Team Member', blurb: 'Join your team to collaborate on the entry — your captain confirms you with a join code or invite link.' },
  { id: 'judge', icon: '⭐', title: 'Volunteer / Judge', blurb: 'Score technical reports, design & build and podium sessions using the rubric. Access is granted right away.' },
];

export function SignupPage() {
  const { user, memberships, requestCode, signIn, joinTeam, refresh } = useAuth();
  const { activeEventId } = useActiveEvent();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [type, setType] = useState<AccountType | null>((params.get('as') as AccountType) || null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Join-team (member) + judge-grant state
  const [joinCode, setJoinCode] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const alreadyRoles = useMemo(() => membershipsForEvent(memberships, activeEventId).map((m) => m.role), [memberships, activeEventId]);

  const onRequest = async () => {
    if (!email.trim()) return;
    setBusy(true);
    const ok = await requestCode(email.trim());
    setBusy(false);
    setMsg(ok ? 'Code sent — check your email (or the dev relay console).' : 'Could not send a code.');
    if (ok) setStage('code');
  };

  const onVerify = async () => {
    setBusy(true);
    const ok = await signIn(email.trim(), code.trim());
    setBusy(false);
    if (!ok) setMsg('Invalid or expired code.');
    else setMsg(null);
  };

  // Once the judge type is chosen and the user is signed in, self-grant judge access.
  useEffect(() => {
    if (type !== 'judge' || !user) return;
    if (alreadyRoles.includes('judge')) {
      setDone('You already have judge access for this event.');
      return;
    }
    let cancelled = false;
    void (async () => {
      // Deterministic id → re-running upserts the same row rather than duplicating.
      await MembershipService.add({ id: `mem-judge-${user.id}-${activeEventId}`, userId: user.id, role: 'judge', eventId: activeEventId, status: 'active' });
      await refresh();
      if (!cancelled) setDone('Judge access granted.');
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, user?.id]);

  const onJoin = async () => {
    if (!joinCode.trim()) return;
    setBusy(true);
    const res = await joinTeam(activeEventId, joinCode.trim());
    setBusy(false);
    if (!res.ok) setMsg(res.error || 'That join code did not match a team.');
    else setDone(`Request sent to ${res.teamName ?? 'your team'} — your captain will confirm you.`);
  };

  // ---- Type picker ---------------------------------------------------------
  if (!type) {
    return (
      <Shell>
        <section className="portal-card">
          <h2>Create your account</h2>
          <p className="portal-help">Pick the option that describes you. You can hold more than one role.</p>
          <div className="signup-type-grid">
            {TYPES.map((t) => (
              <button key={t.id} className="signup-type" onClick={() => setType(t.id)}>
                <span className="signup-type-icon" aria-hidden>{t.icon}</span>
                <span className="signup-type-title">{t.title}</span>
                <span className="signup-type-blurb">{t.blurb}</span>
              </button>
            ))}
          </div>
          <p className="portal-help" style={{ marginTop: '1.25rem' }}>
            Already have an account? <Link className="portal-link" to="/login">Sign in</Link>. Organising the event?{' '}
            <Link className="portal-link" to="/login">Staff sign-in</Link>.
          </p>
        </section>
      </Shell>
    );
  }

  const chosen = TYPES.find((t) => t.id === type)!;

  // ---- Signed-in: role-specific next step ---------------------------------
  const signedInStep = user && (
    <section className="portal-card">
      <div className="portal-banner ok" style={{ marginBottom: '1rem' }}>
        Signed in as <strong>{user.displayName || user.email}</strong>.
      </div>
      {type === 'manager' && (
        <>
          <h2>Register your team</h2>
          <p className="portal-help">
            Next, submit your team's entry (identity, colours, members and your OpenRocket file). Once an organiser approves it,
            you become the team captain and can manage everything from your team dashboard.
          </p>
          <div className="portal-bar">
            <button className="portal-btn primary" onClick={() => navigate('/team-portal')}>Register my team →</button>
          </div>
        </>
      )}
      {type === 'member' && (
        <>
          <h2>Join your team</h2>
          <p className="portal-help">Enter the join code your captain shared (or open the invite link they emailed you).</p>
          {done ? (
            <div className="portal-banner ok">{done} <Link className="portal-link" to="/team-portal">Go to my team →</Link></div>
          ) : (
            <>
              <label className="portal-field">
                <span>Team join code</span>
                <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="e.g. cedar-comet" />
              </label>
              <div className="portal-bar">
                <button className="portal-btn primary" disabled={busy || !joinCode.trim()} onClick={onJoin}>
                  {busy ? 'Sending…' : 'Request to join'}
                </button>
              </div>
              {msg && <p className="portal-orkerr">⚠ {msg}</p>}
            </>
          )}
        </>
      )}
      {type === 'judge' && (
        <>
          <h2>Judge access</h2>
          <p className="portal-help">{done ?? 'Setting up your judge access…'}</p>
          <div className="portal-bar">
            <button className="portal-btn primary" onClick={() => navigate('/judge')}>Open the judging console →</button>
          </div>
        </>
      )}
    </section>
  );

  // ---- Not signed in: passwordless flow -----------------------------------
  const signInStep = !user && (
    <section className="portal-card">
      <h2>{chosen.title}</h2>
      <p className="portal-help">{chosen.blurb}</p>
      <label className="portal-field">
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={stage === 'code'} placeholder="you@school.edu" />
      </label>
      {stage === 'code' && (
        <label className="portal-field">
          <span>6-digit code</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="123456" />
        </label>
      )}
      <div className="portal-bar">
        {stage === 'email' ? (
          <button className="portal-btn primary" disabled={busy || !email.trim()} onClick={onRequest}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
        ) : (
          <>
            <button className="portal-btn primary" disabled={busy || code.trim().length < 6} onClick={onVerify}>
              {busy ? 'Verifying…' : 'Verify & continue'}
            </button>
            <button className="portal-btn ghost" onClick={() => setStage('email')}>Back</button>
          </>
        )}
      </div>
      {msg && <p className="portal-help">{msg}</p>}
    </section>
  );

  return (
    <Shell>
      <button className="portal-link" style={{ marginBottom: '1rem', background: 'none', border: 0, cursor: 'pointer' }} onClick={() => setType(null)}>
        ← Choose a different account type
      </button>
      {signInStep}
      {signedInStep}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="portal-page">
      <header className="portal-hero">
        <div className="portal-hero-inner">
          <h1>Join ROCKETS.watch</h1>
          <p>Sign up to compete, collaborate or judge at the Intercollegiate Rocket Engineering Competition.</p>
        </div>
      </header>
      <main className="portal-main" style={{ maxWidth: 760 }}>{children}</main>
    </div>
  );
}
