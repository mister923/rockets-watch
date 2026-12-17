import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Membership, User } from '../eventData/types';
import { can, type CanContext, type Permission } from '../eventData/roles';
import { useActiveEvent } from '../eventData/ActiveEventProvider';

/**
 * Client auth seam. Every surface uses `useAuth` / `useCan` / `<RequireRole>`;
 * `authClient` holds the session token and talks to /api/auth/*.
 */

const TOKEN_KEY = 'rw-auth-token';
const IDENTITY_KEY = 'rw-auth-identity';
const IMPERSONATE_KEY = 'rw-impersonate';
/** How often an open page checks that its session still stands. */
const RECHECK_MS = 5 * 60 * 1000;
const OFFLINE_RETRY_MS = 15 * 1000;

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode: works for this page load only */
  }
}
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Authorization header for other fetch helpers to attach. */
export function authHeader(): Record<string, string> {
  const token = authClient.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** `http` is the HTTP status (0 when the server was not reached). */
export type ApiResult<T = object> = { ok: boolean; http: number; code?: string; error?: string; retryAfter?: number } & Partial<T>;

/** JSON request that never throws: `error` is always a sentence that can be shown as it is. */
export async function api<T = object>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...authHeader() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, http: 0, code: 'offline', error: 'We cannot reach the server. Check your connection and try again.' } as ApiResult<T>;
  }
  const data = ((await res.json().catch(() => null)) ?? {}) as object;
  const result = { ...data, ok: res.ok, http: res.status } as ApiResult<T>;
  if (!res.ok && !result.error) result.error = 'Something went wrong. Please try again in a moment.';
  return result;
}

export interface Session {
  token: string;
  user: User;
  memberships: Membership[];
}
type Identity = { user: User; memberships: Membership[]; hasPassword: boolean };
type JoinResult = { ok: boolean; status?: string; teamId?: string; teamName?: string; error?: string };

export const authClient = {
  getToken: (): string | null => stored(TOKEN_KEY),
  setToken: (token: string | null): void => store(TOKEN_KEY, token),
  /** Email a single-use code. It proves the address before a password is chosen. */
  sendCode: (email: string) => api('POST', '/api/auth/request-code', { email }),
  setPassword: (input: { email: string; code: string; password: string; displayName?: string }) => api<Session>('POST', '/api/auth/set-password', input),
  login: (email: string, password: string) => api<Session>('POST', '/api/auth/login', { email, password }),
  changePassword: (currentPassword: string, newPassword: string) => api<{ token: string }>('POST', '/api/auth/change-password', { currentPassword, newPassword }),
  signOutEverywhere: () => api('POST', '/api/auth/sign-out-everywhere', {}),
  saveName: (displayName: string) => api<{ user: User }>('POST', '/api/auth/profile', { displayName }),
  requestJudge: (eventId: string) => api<{ status: 'pending' | 'active' }>('POST', '/api/auth/request-judge', { eventId }),
  me: () => api<Identity>('GET', '/api/auth/me'),
  acceptInvite: (token: string): Promise<{ ok: boolean; error?: string }> => api('POST', '/api/auth/accept-invite', { token }),
  joinTeam: (eventId: string, joinCode: string): Promise<JoinResult> => api<Omit<JoinResult, 'ok'>>('POST', '/api/auth/join-team', { eventId, joinCode }),
};

// ---- view-as ------------------------------------------------------------------

async function loadPerson(userId: string, eventId: string): Promise<{ user: User; memberships: Membership[] } | null> {
  const event = `?event=${encodeURIComponent(eventId)}`;
  const read = async (path: string): Promise<unknown> => {
    const res = await fetch(`${apiBase()}/api/db/${path}${event}`, { headers: authHeader() });
    return res.ok ? res.json() : null;
  };
  try {
    const [user, memberships] = await Promise.all([read(`users/${encodeURIComponent(userId)}`), read('memberships')]);
    if (!(user as User | null)?.id) return null;
    return { user: user as User, memberships: Array.isArray(memberships) ? (memberships as Membership[]).filter((m) => m.userId === userId) : [] };
  } catch {
    return null;
  }
}

/**
 * Looking at the app as somebody else is look-only. Pages save as "the current
 * user", so without this a judge's score sheet could be written in their name
 * with the administrator's rights. Returns the function that lifts the block.
 */
function blockWrites(): () => void {
  const original = window.fetch;
  const guarded: typeof window.fetch = (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (method === 'GET' || !url.pathname.startsWith('/api/') || url.pathname.startsWith('/api/auth/')) return original(input, init);
    const error = 'You are viewing as someone else, so nothing was changed. Exit view-as to make changes.';
    return Promise.resolve(new Response(JSON.stringify({ ok: false, error }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
  };
  window.fetch = guarded;
  return () => {
    if (window.fetch === guarded) window.fetch = original;
  };
}

// ---- context ---------------------------------------------------------------------

interface AuthContextValue {
  /** Effective identity — the impersonated user when impersonating, else the real one. */
  user: User | null;
  memberships: Membership[];
  isLoading: boolean;
  /** True when a session that was working has ended (signed out elsewhere, password changed, expired). */
  sessionEnded: boolean;
  /** False for an account that has not chosen a password yet. */
  hasPassword: boolean;
  /** Start using a session returned by the server. */
  startSession: (session: Session) => void;
  signIn: (email: string, password: string) => Promise<boolean>;
  signOut: () => void;
  refresh: () => Promise<void>;
  /**
   * @deprecated Opens the sign-in page with this address filled in and returns
   * here afterwards. Forms that ask for a code themselves should render
   * <SignInCard> instead.
   */
  requestCode: (email: string) => Promise<boolean>;
  /** Accept a team invite by token, then refresh memberships. */
  acceptInvite: (token: string) => Promise<{ ok: boolean; error?: string }>;
  /** Request to join a team by its join code (creates a pending membership). */
  joinTeam: (eventId: string, joinCode: string) => Promise<JoinResult>;
  // --- View-as (admin impersonation) — client-side only, and look-only ---
  /** The actually-signed-in user (never the impersonated one). */
  realUser: User | null;
  isImpersonating: boolean;
  /** True when the real user may impersonate (superAdmin / eventAdmin). */
  canImpersonate: boolean;
  impersonate: (user: User) => Promise<void>;
  stopImpersonating: () => void;
}

const SIGNED_OUT: AuthContextValue = {
  user: null,
  memberships: [],
  isLoading: false,
  sessionEnded: false,
  hasPassword: false,
  startSession: () => {},
  signIn: async () => false,
  signOut: () => {},
  refresh: async () => {},
  requestCode: async () => false,
  acceptInvite: async () => ({ ok: false }),
  joinTeam: async () => ({ ok: false }),
  realUser: null,
  isImpersonating: false,
  canImpersonate: false,
  impersonate: async () => {},
  stopImpersonating: () => {},
};
const AuthContext = createContext<AuthContextValue>(SIGNED_OUT);

function cachedIdentity(): Identity | null {
  try {
    return JSON.parse(stored(IDENTITY_KEY) ?? 'null') as Identity | null;
  } catch {
    return null;
  }
}

function openSignInPage(email: string): Promise<boolean> {
  const here = new URL(window.location.href);
  // The portal's sign-in form sits behind its "Manage your team" switch; come back to that side.
  if (here.pathname === '/team-portal') here.searchParams.set('tab', 'manage');
  const query = new URLSearchParams({ email, next: here.pathname + here.search });
  window.location.assign(`/login?${query}`);
  return new Promise(() => {}); // the page is leaving
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [isLoading, setLoading] = useState(() => authClient.getToken() !== null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [impersonation, setImpersonation] = useState<{ user: User; memberships: Membership[] } | null>(null);
  const { activeEventId } = useActiveEvent();
  const retry = useRef<ReturnType<typeof setTimeout>>();

  const adopt = useCallback((next: Identity | null) => {
    // Keep the same object when nothing changed, so a routine check does not re-render every page.
    setIdentity((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    store(IDENTITY_KEY, next && JSON.stringify(next));
  }, []);

  /** Ask the server who is signed in. Quiet: pages stay mounted while it runs. */
  const refresh = useCallback(async () => {
    clearTimeout(retry.current);
    const token = authClient.getToken();
    if (!token) {
      adopt(null);
      setLoading(false);
      return;
    }
    const r = await authClient.me();
    if (authClient.getToken() !== token) return; // signed in or out meanwhile; that result wins
    if (r.ok && r.user) {
      adopt({ user: r.user, memberships: r.memberships ?? [], hasPassword: r.hasPassword ?? false });
      setSessionEnded(false);
    } else if (r.http === 401) {
      authClient.setToken(null);
      adopt(null);
      setSessionEnded(true);
    } else {
      // No answer is not a sign-out: carry on as the last known person (the
      // server still checks every save) and ask again shortly.
      setIdentity((now) => now ?? cachedIdentity());
      retry.current = setTimeout(() => void refresh(), OFFLINE_RETRY_MS);
    }
    setLoading(false);
  }, [adopt]);

  useEffect(() => {
    void refresh();
    const recheck = () => {
      if (document.visibilityState === 'visible' && authClient.getToken()) void refresh();
    };
    // Signing in or out in another tab applies here too.
    const onStorage = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY || e.key === null) void refresh();
    };
    const timer = setInterval(recheck, RECHECK_MS);
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      clearTimeout(retry.current);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);

  const user = identity?.user ?? null;
  const memberships = useMemo(() => identity?.memberships ?? [], [identity]);

  // Only superAdmin/eventAdmin (user.manage) may impersonate — evaluated on the REAL identity.
  const canImpersonate = useMemo(
    () => user != null && can(memberships, activeEventId, 'user.manage'),
    [user, memberships, activeEventId],
  );

  // Re-hydrate a stored impersonation once the real user is known and allowed.
  useEffect(() => {
    if (!canImpersonate) {
      setImpersonation(null);
      return;
    }
    const target = stored(IMPERSONATE_KEY);
    if (!target) return;
    let cancelled = false;
    void loadPerson(target, activeEventId).then((person) => {
      if (!cancelled && person) setImpersonation(person);
    });
    return () => {
      cancelled = true;
    };
  }, [canImpersonate, activeEventId]);

  const impersonating = impersonation != null;
  useEffect(() => (impersonating ? blockWrites() : undefined), [impersonating]);

  const stopImpersonating = useCallback(() => {
    setImpersonation(null);
    store(IMPERSONATE_KEY, null);
  }, []);

  const impersonate = useCallback(
    async (target: User) => {
      const person = await loadPerson(target.id, activeEventId);
      if (!person) return;
      setImpersonation(person);
      store(IMPERSONATE_KEY, target.id);
    },
    [activeEventId],
  );

  const startSession = useCallback(
    (session: Session) => {
      stopImpersonating();
      authClient.setToken(session.token);
      adopt({ user: session.user, memberships: session.memberships, hasPassword: true });
      setSessionEnded(false);
      setLoading(false);
    },
    [adopt, stopImpersonating],
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      const r = await authClient.login(email, password);
      if (!r.ok) return false;
      startSession(r as unknown as Session);
      return true;
    },
    [startSession],
  );

  const signOut = useCallback(() => {
    clearTimeout(retry.current);
    authClient.setToken(null);
    adopt(null);
    setSessionEnded(false);
    stopImpersonating();
  }, [adopt, stopImpersonating]);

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

  const value = useMemo<AuthContextValue>(
    () => ({
      user: impersonation?.user ?? user,
      memberships: impersonation ? impersonation.memberships : memberships,
      isLoading,
      sessionEnded,
      hasPassword: identity?.hasPassword ?? false,
      startSession,
      signIn,
      signOut,
      refresh,
      requestCode: openSignInPage,
      acceptInvite,
      joinTeam,
      realUser: user,
      isImpersonating: impersonating,
      canImpersonate,
      impersonate,
      stopImpersonating,
    }),
    [identity, impersonation, impersonating, user, memberships, isLoading, sessionEnded, startSession, signIn, signOut, refresh, acceptInvite, joinTeam, canImpersonate, impersonate, stopImpersonating],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

/** Does the current user have `perm` for the active event? */
export function useCan(perm: Permission, ctx?: CanContext): boolean {
  const { memberships } = useAuth();
  const { activeEventId } = useActiveEvent();
  return useMemo(() => can(memberships, activeEventId, perm, ctx), [memberships, activeEventId, perm, ctx]);
}

/** Show children only to people who hold a permission. The server makes the same check on every save. */
export function RequireRole({ perm, ctx, children, fallback = null }: { perm: Permission; ctx?: CanContext; children: ReactNode; fallback?: ReactNode }) {
  return <>{useCan(perm, ctx) ? children : fallback}</>;
}
