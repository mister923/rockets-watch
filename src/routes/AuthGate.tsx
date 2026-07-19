import { type ReactNode } from 'react';
import { useAuth, RequireRole } from '../lib/auth';
import type { Permission } from '../eventData/roles';
import { LoginPage } from './LoginPage';

/**
 * Real per-user gate for the ops/management surfaces — replaces the shared
 * password gate (PageGate) on those routes. Unauthenticated visitors get the
 * passwordless sign-in; authenticated users are checked against `perm` for the
 * active event. Machine surfaces (OBS overlay, field voice) keep PageGate since
 * they can't sign in interactively.
 */
export function AuthGate({ perm = 'read', children }: { perm?: Permission; children: ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="input-page">
        <main className="input-body">
          <p className="in-muted" style={{ margin: '3rem auto', textAlign: 'center' }}>Loading…</p>
        </main>
      </div>
    );
  }
  if (!user) return <LoginPage />;
  return <RequireRole perm={perm}>{children}</RequireRole>;
}
