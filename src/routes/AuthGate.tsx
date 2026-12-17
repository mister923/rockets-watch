import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SignInCard } from '../components/SignInCard';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { roleLabel } from '../eventData/roles';
import { useAuth } from '../lib/auth';
import { isUnlocked } from '../lib/gate';
import { canOpen, rolesInWords, rolesThatOpen, type PageInfo } from '../lib/pageAccess';

/**
 * Every page a person operates sits behind this: sign in, then hold a role
 * that opens the page. The page's address never changes, so after signing in
 * people are where they meant to be.
 */
export function AuthGate({ page, children }: { page: PageInfo; children: ReactNode }) {
  const { user, memberships, isLoading } = useAuth();
  const { activeEventId } = useActiveEvent();
  if (isLoading) return <main className="acct-page" aria-busy="true" />;
  if (!user) {
    return (
      <main className="acct-page">
        <SignInCard
          note={isUnlocked()
            ? <>{page.label} now opens with your own account instead of the shared display code.</>
            : <>Sign in to open {page.label}.</>}
          footer={<>New here? <Link to="/signup">Create an account</Link></>}
        />
      </main>
    );
  }
  return canOpen(page, memberships, activeEventId) ? <>{children}</> : <NoAccess page={page} />;
}

function NoAccess({ page }: { page: PageInfo }) {
  const { user, memberships, signOut, refresh, isImpersonating } = useAuth();
  const { activeEventId, events } = useActiveEvent();
  const eventName = events.find((e) => e.id === activeEventId)?.name ?? 'this event';
  const waiting = memberships.filter((m) => m.status === 'pending' && m.eventId === activeEventId && rolesThatOpen(page).some((r) => r === m.role));
  return (
    <main className="acct-page">
      <div className="acct-card">
        <p className="gate-kicker">ROCKETS.WATCH</p>
        <h1>{waiting.length ? 'Waiting for approval' : 'You need a different role'}</h1>
        <p className="acct-lede">
          {waiting.length
            ? <>You have asked to be a {waiting.map((m) => roleLabel(m.role)).join(', ')}. {page.label} opens as soon as an event administrator approves you.</>
            : <>{page.label} opens for these roles:</>}
        </p>
        {!waiting.length && <ul className="acct-roles">{rolesThatOpen(page).map((r) => <li key={r}>{roleLabel(r)}</li>)}</ul>}
        <dl className="acct-facts">
          <dt>{isImpersonating ? 'Viewing as' : 'Signed in as'}</dt><dd>{user?.displayName ? `${user.displayName} (${user.email})` : user?.email}</dd>
          <dt>Your role</dt><dd>{rolesInWords(memberships, activeEventId)}</dd>
          <dt>Who to ask</dt><dd>An event administrator for {eventName}. They can add your role under Competition Management, Staff &amp; roles.</dd>
        </dl>
        <button className="gate-btn" onClick={() => void refresh()}>Check again</button>
        <div className="acct-links">
          <Link className="acct-link" to="/account">See what you can open</Link>
          {!isImpersonating && <button className="acct-link" onClick={signOut}>Use a different account</button>}
        </div>
      </div>
    </main>
  );
}
