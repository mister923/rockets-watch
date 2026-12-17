import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { SignInCard } from '../components/SignInCard';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { useAuth } from '../lib/auth';
import { homePath, safeNext } from '../lib/pageAccess';

/**
 * /login — sign in, then carry on to ?next= or the person's usual page.
 * Invitation links arrive as ?email=…&first=1.
 */
export function LoginPage() {
  const [params] = useSearchParams();
  const { realUser, memberships, isLoading, signOut } = useAuth();
  const { activeEventId } = useActiveEvent();
  const email = params.get('email') ?? '';
  const first = params.get('first') === '1';

  if (isLoading) return <main className="acct-page" aria-busy="true" />;
  if (realUser) {
    // An invitation opened on a shared computer where somebody else is signed in.
    if (first && email && email.toLowerCase() !== realUser.email.toLowerCase()) {
      return (
        <main className="acct-page">
          <div className="acct-card">
            <p className="gate-kicker">ROCKETS.WATCH</p>
            <h1>Is this you?</h1>
            <p className="acct-lede">This invitation is for <strong>{email}</strong>, but this device is signed in as <strong>{realUser.displayName || realUser.email}</strong>.</p>
            <button className="gate-btn" onClick={signOut}>Sign out and use the invitation</button>
            <Link className="acct-btn" to={homePath(memberships, activeEventId)}>Stay signed in</Link>
          </div>
        </main>
      );
    }
    return <Navigate replace to={safeNext(params.get('next')) ?? homePath(memberships, activeEventId)} />;
  }
  return (
    <main className="acct-page">
      <SignInCard initialEmail={email} first={first} footer={<>New here? <Link to="/signup">Create an account</Link></>} />
    </main>
  );
}
