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
  async acceptInvite(token: string): Promise<{ ok: boolean; error?: string }> {
    const auth = this.getToken();
    if (!auth) return { ok: false, error: 'Please sign in first' };
    const res = await fetch(`${apiBase()}/api/auth/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
      body: JSON.stringify({ token }),
    });
    const data = (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; error?: string };
    return data;
  },
  async joinTeam(eventId: string, joinCode: string): Promise<{ ok: boolean; status?: string; teamId?: string; teamName?: string; error?: string }> {
    const auth = this.getToken();
    if (!auth) return { ok: false, error: 'Please sign in first' };
    const res = await fetch(`${apiBase()}/api/auth/join-team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
      body: JSON.stringify({ eventId, joinCode }),
    });
    return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; status?: string; teamId?: string; teamName?: string; error?: string };
  },
};

/** Authorization header for other fetch helpers to attach. */
export function authHeader(): Record<string, string> {
  const token = authClient.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const IMPERSONATE_KEY = 'rw-impersonate';

async function fetchUserById(id: string): Promise<User | null> {
  try {
    const res = await fetch(`${apiBase()}/api/db/users/${encodeURIComponent(id)}`, { headers: { ...authHeader() } });
    if (!res.ok) return null;
    const data = (await res.json()) as User & { error?: string };
    return data && data.id ? data : null;
  } catch {
    return null;
  }
}

async function fetchMembershipsForUser(userId: string): Promise<Membership[]> {
  try {
    const res = await fetch(`${apiBase()}/api/db/memberships`, { headers: { ...authHeader() } });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as Membership[]).filter((m) => m.userId === userId) : [];
  } catch {
    return [];
  }
}

interface AuthContextValue {
  /** Effective identity — the impersonated user when impersonating, else the real one. */
  user: User | null;
  memberships: Membership[];
  isLoading: boolean;
  requestCode: (email: string) => Promise<boolean>;
  signIn: (email: string, code: string) => Promise<boolean>;
  signOut: () => void;
  refresh: () => Promise<void>;
  /** Accept a team invite by token, then refresh memberships. */
  acceptInvite: (token: string) => Promise<{ ok: boolean; error?: string }>;
  /** Request to join a team by its join code (creates a pending membership). */
  joinTeam: (eventId: string, joinCode: string) => Promise<{ ok: boolean; status?: string; teamId?: string; teamName?: string; error?: string }>;
  // --- View-as (admin impersonation) — client-side only, real token preserved ---
  /** The actually-signed-in user (never the impersonated one). */
  realUser: User | null;
  isImpersonating: boolean;
  /** True when the real user may impersonate (superAdmin / eventAdmin). */
  canImpersonate: boolean;
  impersonate: (user: User) => Promise<void>;
  stopImpersonating: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [impersonation, setImpersonation] = useState<{ user: User; memberships: Membership[] } | null>(null);
  const { activeEventId } = useActiveEvent();

  const refresh = useCallback(async () => {
    setLoading(true);
    const me = await authClient.me().catch(() => null);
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

  // Only superAdmin/eventAdmin (user.manage) may impersonate — evaluated on the REAL identity.
  const canImpersonate = useMemo(
    () => user != null && can(memberships, activeEventId, 'user.manage'),
    [user, memberships, activeEventId],
  );

  // Re-hydrate a stored impersonation once the real user is known and allowed.
  useEffect(() => {
    let cancelled = false;
    if (!canImpersonate) {
      setImpersonation(null);
      return;
    }
    let storedId: string | null = null;
    try {
      storedId = localStorage.getItem(IMPERSONATE_KEY);
    } catch {
      storedId = null;
    }
    if (!storedId) return;
    void (async () => {
      const [target, mems] = await Promise.all([fetchUserById(storedId!), fetchMembershipsForUser(storedId!)]);
      if (!cancelled && target) setImpersonation({ user: target, memberships: mems });
    })();
    return () => {
      cancelled = true;
    };
  }, [canImpersonate]);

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

  const stopImpersonating = useCallback(() => {
    setImpersonation(null);
    try {
      localStorage.removeItem(IMPERSONATE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  const impersonate = useCallback(
    async (target: User) => {
      const mems = await fetchMembershipsForUser(target.id);
      setImpersonation({ user: target, memberships: mems });
      try {
        localStorage.setItem(IMPERSONATE_KEY, target.id);
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const signOut = useCallback(() => {
    authClient.setToken(null);
    setUser(null);
    setMemberships([]);
    stopImpersonating();
  }, [stopImpersonating]);

  const acceptInvite = useCallback(
    async (token: string) => {
      const result = await authClient.acceptInvite(token);
      if (result.ok) await refresh();
      return result;
    },
    [refresh],
  );

  const joinTeam = useCallback(
    async (eventId: string, joinCode: string) => {
      const result = await authClient.joinTeam(eventId, joinCode);
      if (result.ok) await refresh();
      return result;
    },
    [refresh],
  );

  const effectiveUser = impersonation?.user ?? user;
  const effectiveMemberships = impersonation ? impersonation.memberships : memberships;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: effectiveUser,
      memberships: effectiveMemberships,
      isLoading,
      requestCode: authClient.requestCode.bind(authClient),
      signIn,
      signOut,
      refresh,
      acceptInvite,
      joinTeam,
      realUser: user,
      isImpersonating: impersonation != null,
      canImpersonate,
      impersonate,
      stopImpersonating,
    }),
    [effectiveUser, effectiveMemberships, isLoading, signIn, signOut, refresh, acceptInvite, joinTeam, user, impersonation, canImpersonate, impersonate, stopImpersonating],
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
      acceptInvite: async () => ({ ok: false }),
      joinTeam: async () => ({ ok: false }),
      realUser: null,
      isImpersonating: false,
      canImpersonate: false,
      impersonate: async () => {},
      stopImpersonating: () => {},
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
