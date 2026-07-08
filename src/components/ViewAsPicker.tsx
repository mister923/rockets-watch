import { useEffect, useMemo, useState } from 'react';
import type { Membership, User } from '../eventData/types';
import { useAuth } from '../lib/auth';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { listEntity } from '../eventData/services';
import { primaryRole } from '../eventData/roles';
import { searchUsers } from '../lib/fuzzy';

/**
 * Admin "View as" launcher — pick any user and re-render the whole app as them
 * (client-side context swap; the real admin token still signs every API call).
 * Only rendered when the real user may impersonate (superAdmin / eventAdmin).
 */
export function ViewAsPicker() {
  const { canImpersonate, impersonate, isImpersonating } = useAuth();
  const { activeEventId } = useActiveEvent();
  const [open, setOpen] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const [u, m] = await Promise.all([listEntity<User>('users'), listEntity<Membership>('memberships')]);
      setUsers(u);
      setMemberships(m);
    })();
  }, [open]);

  const rows = useMemo(() => {
    const ranked = searchUsers(users, query).slice(0, 40);
    return ranked.map((u) => ({
      user: u,
      role: primaryRole(memberships.filter((m) => m.userId === u.id), activeEventId),
    }));
  }, [users, memberships, query, activeEventId]);

  if (!canImpersonate) return null;

  return (
    <div className="va-picker">
      <button className="cx-btn ghost sm" onClick={() => setOpen((o) => !o)}>
        {isImpersonating ? 'Switch view…' : 'View as…'}
      </button>
      {open && (
        <div className="va-pop" role="dialog">
          <input autoFocus className="va-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people…" aria-label="Search users" />
          <ul className="va-list">
            {rows.length === 0 ? (
              <li className="va-empty">No users match.</li>
            ) : (
              rows.map(({ user, role }) => (
                <li key={user.id}>
                  <button
                    className="va-opt"
                    onClick={async () => {
                      await impersonate(user);
                      setOpen(false);
                    }}
                  >
                    <span className="va-opt-name">{user.displayName || user.email}</span>
                    <span className="va-opt-role">{role ?? user.kind}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
