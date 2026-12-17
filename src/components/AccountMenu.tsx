import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { useAuth } from '../lib/auth';
import { rolesInWords } from '../lib/pageAccess';
import '../styles/gate.css';

/** Who is signed in, with the way to their account and out. Fits in any page header. */
export function AccountMenu({ className = '' }: { className?: string }) {
  const { user, memberships, isLoading, signOut } = useAuth();
  const { activeEventId } = useActiveEvent();
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (isLoading) return null;
  if (!user) return <Link className={`acct-menu-button ${className}`} to={pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname + search)}`}>Sign in</Link>;
  return (
    <div className="acct-menu" ref={root}>
      <button type="button" className={`acct-menu-button ${className}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="acct-menu-name">{user.displayName || user.email}</span> <span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="acct-menu-pop">
          <p><strong>{user.displayName || user.email}</strong>{user.displayName && <span>{user.email}</span>}<span>{rolesInWords(memberships, activeEventId)}</span></p>
          <Link to="/account" onClick={() => setOpen(false)}>Account and password</Link>
          <button type="button" onClick={() => { setOpen(false); signOut(); }}>Sign out</button>
        </div>
      )}
    </div>
  );
}
