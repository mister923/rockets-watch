import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Field, Notice } from '../components/AccountFields';
import { SignInCard } from '../components/SignInCard';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { membershipsForEvent } from '../eventData/roles';
import { authClient, useAuth } from '../lib/auth';

/**
 * /signup — say why you are here, make an account, then take the one step that
 * reason needs. ?as=manager|member|judge skips the question.
 *  - manager → register a team (becomes captain when staff approve it)
 *  - member  → join a team with its code (the captain confirms)
 *  - judge   → ask to judge (an event administrator approves)
 */
const REASONS = {
  manager: { title: 'Register a team', blurb: 'You run a student team. Send in your entry and manage it here.', note: 'First make your account. Then you fill in your team’s entry.' },
  member: { title: 'Join my team', blurb: 'Your team is already registered. You need the join code from your captain.', note: 'First make your account. Then you enter your team’s join code.' },
  judge: { title: 'Judge or volunteer', blurb: 'You are helping at the event. The organisers approve your access.', note: 'First make your account. Then we let the organisers know you are here.' },
} as const;
type Reason = keyof typeof REASONS;

export function SignupPage() {
  const { user, isLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const as = params.get('as');
  const reason = as && as in REASONS ? (as as Reason) : null;
  const choose = (next: Reason | null) => setParams(next ? { as: next } : {});

  let body: ReactNode;
  if (isLoading) body = null;
  else if (!reason) {
    body = (
      <div className="acct-card">
        <p className="gate-kicker">ROCKETS.WATCH</p>
        <h1>What brings you here?</h1>
        {(Object.keys(REASONS) as Reason[]).map((id) => (
          <button key={id} className="acct-choice" onClick={() => choose(id)}><strong>{REASONS[id].title}</strong><span>{REASONS[id].blurb}</span></button>
        ))}
        {!user && <div className="acct-foot">Already have an account? <Link to="/login">Sign in</Link></div>}
      </div>
    );
  } else if (!user) {
    body = (
      <SignInCard
        key={reason}
        title={REASONS[reason].title}
        note={REASONS[reason].note}
        first
        newAccount
        footer={<button type="button" className="acct-link" onClick={() => choose(null)}>Back to the choices</button>}
      />
    );
  } else {
    body = (
      <div className="acct-card">
        <p className="gate-kicker">ROCKETS.WATCH</p>
        <h1>{REASONS[reason].title}</h1>
        <p className="acct-lede">You are signed in as <strong>{user.displayName || user.email}</strong>.</p>
        {reason === 'manager' && <RegisterStep />}
        {reason === 'member' && <JoinStep />}
        {reason === 'judge' && <JudgeStep />}
        <div className="acct-foot"><button type="button" className="acct-link" onClick={() => choose(null)}>Back to the choices</button></div>
      </div>
    );
  }
  return <main className="acct-page">{body}</main>;
}

function RegisterStep() {
  return (
    <>
      <p>Next, choose <strong>Submit / claim a team</strong> at the top of the team portal and fill in your entry. Have these ready:</p>
      <ul>
        <li>your OpenRocket (.ork) file</li>
        <li>a photo of you with your event badge</li>
      </ul>
      <p>When the organisers approve the entry you become the team captain.</p>
      <Link className="gate-btn" to="/team-portal">Open the team portal</Link>
    </>
  );
}

function JoinStep() {
  const { joinTeam } = useAuth();
  const { activeEventId } = useActiveEvent();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [joined, setJoined] = useState<{ team: string; active: boolean } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setProblem('Enter the join code your captain gave you.');
    setBusy(true);
    const r = await joinTeam(activeEventId, code.trim());
    setBusy(false);
    if (r.ok) setJoined({ team: r.teamName ?? 'your team', active: r.status === 'active' });
    else setProblem(r.error ?? 'That did not work. Please try again.');
  };
  if (joined) {
    return (
      <>
        <Notice kind="ok">{joined.active ? `You are on ${joined.team}.` : `We have asked ${joined.team}. Your captain confirms you, and then your team opens here.`}</Notice>
        <Link className="gate-btn" to="/team-portal">Go to my team</Link>
      </>
    );
  }
  return (
    <form className="acct-form" onSubmit={(e) => void submit(e)}>
      <Field label="Team join code" name="join-code" autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus value={code} onChange={(e) => { setCode(e.target.value); setProblem(null); }} error={problem} hint="Two words, like sample-comet. If your captain sent you an invite link, open that instead." />
      <button type="submit" className="gate-btn" disabled={busy}>{busy ? 'One moment…' : 'Ask to join'}</button>
    </form>
  );
}

function JudgeStep() {
  const { memberships, refresh } = useAuth();
  const { activeEventId } = useActiveEvent();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const request = membershipsForEvent(memberships, activeEventId).find((m) => m.role === 'judge');
  if (request && request.status !== 'pending') {
    return (
      <>
        <Notice kind="ok">You are a judge for this event.</Notice>
        <Link className="gate-btn" to="/judge">Open the judge portal</Link>
      </>
    );
  }
  if (request) {
    return (
      <>
        <Notice kind="ok">Your request is in. An event administrator will approve you, and then the judge portal opens for you.</Notice>
        <button className="acct-btn" onClick={() => void refresh()}>Check again</button>
      </>
    );
  }
  const ask = async () => {
    setBusy(true);
    const r = await authClient.requestJudge(activeEventId);
    if (r.ok) await refresh();
    else setProblem(r.error!);
    setBusy(false);
  };
  return (
    <>
      <p>Ask the organisers for judge access. If you are helping with something else, ask them to add your role instead.</p>
      {problem && <Notice kind="error">{problem}</Notice>}
      <button className="gate-btn" disabled={busy} onClick={() => void ask()}>{busy ? 'One moment…' : 'Ask to be a judge'}</button>
    </>
  );
}
