import type { ReactNode } from 'react';
import { can, primaryRole, roleLabel, type Permission } from '../../eventData/roles';
import { useActiveEvent } from '../../eventData/ActiveEventProvider';
import { useAuth } from '../../lib/auth';

/**
 * Shows its content read-only when the signed-in role may not change it, instead
 * of letting an edit look accepted and then be refused by the server.
 */
export function EditGate({ perm, what, children }: { perm: Permission | Permission[]; what: string; children: ReactNode }) {
  const { user, memberships } = useAuth();
  const { activeEventId } = useActiveEvent();
  const allowed = [perm].flat().some((p) => can(memberships, activeEventId, p));
  if (allowed || !user) return <>{children}</>;
  return (
    <>
      <p className="in-viewonly" role="note">
        View only. The {roleLabel(primaryRole(memberships, activeEventId))} role cannot change {what}.
      </p>
      <fieldset className="in-lock" disabled>
        {children}
      </fieldset>
    </>
  );
}
