import { useAuth } from '../lib/auth';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { primaryRole, roleLabel } from '../eventData/roles';

/**
 * Persistent banner shown across the app whenever an admin is impersonating,
 * with the effective identity/role and a one-click exit. Mounted once at the
 * app root so it appears on every console.
 */
export function ViewAsBar() {
  const { isImpersonating, user, memberships, stopImpersonating } = useAuth();
  const { activeEventId } = useActiveEvent();
  if (!isImpersonating || !user) return null;
  const role = primaryRole(memberships, activeEventId);
  return (
    <div className="va-bar" role="status">
      <span>
        👁 Viewing as <strong>{user.displayName || user.email}</strong>
        {role ? <> · {roleLabel(role)}</> : null} · look only, nothing you change is saved
      </span>
      <button className="va-bar-exit" onClick={stopImpersonating}>Exit view-as</button>
    </div>
  );
}
