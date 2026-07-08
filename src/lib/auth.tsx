import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Membership, User } from '../eventData/types';
import { can, type CanContext, type Permission } from '../eventData/roles';
import { useActiveEvent } from '../eventData/ActiveEventProvider';

/**
 * Client auth seam. Every surface uses `useAuth` / `useCan` / `<RequireRole>`;
 * the swappable `authClient` holds the token and talks to /api/auth/*. Migrating
 * to Clerk later means replacing `authClient` + `AuthProvider` internals and the
 * server `verifyToken` — no call site changes.
 */

const TOKEN_KEY = 'rw-auth-token';

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export const authClient = {
  getToken(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  setToken(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore storage errors */
    }
  },
  async requestCode(email: string): Promise<boolean> {
    const res = await fetch(`${apiBase()}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    return res.ok;
  },
  async verify(email: string, code: string): Promise<{ token: string; user: User } | null> {
    const res = await fetch(`${apiBase()}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; token: string; user: User };
    return data.ok ? { token: data.token, user: data.user } : null;
  },
  async me(): Promise<{ user: User; memberships: Membership[] } | null> {
    const token = this.getToken();
    if (!token) return null;
    const res = await fetch(`${apiBase()}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; user: User; memberships: Membership[] };
    return data.ok ? { user: data.user, memberships: data.memberships } : null;
  },
};

/** Authorization header for other fetch helpers to attach. */
export function authHeader(): Record<string, string> {
  const token = authClient.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface AuthContextValue {
  user: User | null;
  memberships: Membership[];
  isLoading: boolean;
  requestCode: (email: string) => Promise<boolean>;
  signIn: (email: string, code: string) => Promise<boolean>;
  signOut: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [isLoading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const me = await authClient.me();
    if (me) {
      setUser(me.user);
      setMemberships(me.memberships);
    } else {
      setUser(null);
      setMemberships([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(
    async (email: string, code: string): Promise<boolean> => {
      const result = await authClient.verify(email, code);
      if (!result) return false;
      authClient.setToken(result.token);
      await refresh();
      return true;
    },
    [refresh],
  );

  const signOut = useCallback(() => {
    authClient.setToken(null);
    setUser(null);
    setMemberships([]);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, memberships, isLoading, requestCode: authClient.requestCode.bind(authClient), signIn, signOut, refresh }),
    [user, memberships, isLoading, signIn, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return {
      user: null,
      memberships: [],
      isLoading: false,
      requestCode: async () => false,
      signIn: async () => false,
      signOut: () => {},
      refresh: async () => {},
    };
  }
  return ctx;
}

/** Does the current user have `perm` for the active event? */
export function useCan(perm: Permission, ctx?: CanContext): boolean {
  const { memberships } = useAuth();
  const { activeEventId } = useActiveEvent();
  return useMemo(() => can(memberships, activeEventId, perm, ctx), [memberships, activeEventId, perm, ctx]);
}

/** Gate children on a permission. During the log-only rollout this is advisory
 *  UI protection; server enforcement lands in the Clerk/hardening phase. */
export function RequireRole({ perm, ctx, children, fallback }: { perm: Permission; ctx?: CanContext; children: ReactNode; fallback?: ReactNode }) {
  const allowed = useCan(perm, ctx);
  if (!allowed) {
    return (
      <>
        {fallback ?? (
          <div className="in-card" style={{ margin: '2rem auto', maxWidth: 480, textAlign: 'center' }}>
            <h3>Not authorized</h3>
            <p className="in-muted">You don’t have the required role for this view on this event.</p>
          </div>
        )}
      </>
    );
  }
  return <>{children}</>;
}
