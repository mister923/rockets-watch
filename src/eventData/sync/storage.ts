/**
 * What this browser keeps: edits the server has not confirmed (localStorage,
 * because only that is written before a closing page goes away), and whole
 * event copies (IndexedDB, because localStorage holds about 5 MB).
 */
import type { Op } from './ops';

/** One user action waiting to be confirmed. */
export interface Entry {
  id: string;
  /** Whose edit it is (see userOf); null when made without signing in. */
  user: string | null;
  at: string;
  ops: Op[];
}

let counter = 0;
/** Sorts by creation time, also within one millisecond. */
export function entryId(): string {
  return `${Date.now().toString(36)}-${(counter++ % 1679616).toString(36).padStart(4, '0')}-${Math.random().toString(36).slice(2, 8)}`;
}

export function readToken(): string | null {
  try { return localStorage.getItem('rw-auth-token') || null; } catch { return null; }
}

/** A stable name for whoever holds this token. Not a security check: the server verifies the token. */
export function userOf(token: string | null): string | null {
  if (!token) return null;
  const parts = token.split('.');
  try {
    const body = JSON.parse(atob((parts.length === 3 ? parts[1] : parts[0]).replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    if (body.sub) return String(body.sub);
  } catch { /* not a token we can read */ }
  return 'unknown';
}

// ---- IndexedDB -------------------------------------------------------------

type Store = 'copies' | 'overflow';
let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('rw-event-data', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('copies'); request.result.createObjectStore('overflow'); };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = null; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => { opening = null; throw error; }));
}

/** Run one transaction; `work` may chain requests and returns the value to resolve with once it commits. */
async function transact<T>(store: Store, mode: IDBTransactionMode, work: (s: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error);
    work(tx.objectStore(store), (value) => { result = value; });
  });
}

export interface Copy { state: Record<string, unknown>; user: string | null; scope?: string; savedAt: string }

export const copies = {
  get: (key: string) => transact<Copy | undefined>('copies', 'readonly', (s, done) => { const r = s.get(key); r.onsuccess = () => done(r.result as Copy | undefined); }),
  put: (key: string, copy: Copy) => transact<void>('copies', 'readwrite', (s) => { s.put(copy, key); }),
  remove: (key: string) => transact<void>('copies', 'readwrite', (s) => { s.delete(key); }),
  /** Read, change and write in one transaction, so two tabs cannot lose each other's work. */
  change: (key: string, change: (copy: Copy | undefined) => Copy | undefined) => transact<void>('copies', 'readwrite', (s) => {
    const r = s.get(key);
    r.onsuccess = () => { const next = change(r.result as Copy | undefined); if (next) s.put(next, key); };
  }),
};

// ---- edit log --------------------------------------------------------------

/**
 * A list of entries under one localStorage prefix, one key each. Tabs never
 * rewrite each other's entries, and removing one cannot remove another.
 */
export class EditLog {
  private readonly prefix: string;
  /** Entries too large for localStorage, kept in IndexedDB instead. */
  private readonly overflow = new Set<string>();

  constructor(prefix: string) { this.prefix = prefix; }

  /** Entries already here, oldest first. */
  read(): Entry[] {
    const found: Entry[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(this.prefix)) continue;
        try {
          const entry = JSON.parse(localStorage.getItem(key) ?? '') as Entry;
          if (entry && typeof entry.id === 'string' && Array.isArray(entry.ops)) found.push(entry);
        } catch { /* not ours, or cut short: leave it */ }
      }
    } catch { /* storage unavailable */ }
    return found.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  /** Entries that had to go to IndexedDB. */
  async readOverflow(): Promise<Entry[]> {
    const found = await transact<Entry[]>('overflow', 'readonly', (s, done) => {
      const r = s.getAll(IDBKeyRange.bound(this.prefix, `${this.prefix}\uffff`));
      r.onsuccess = () => done(r.result as Entry[]);
    });
    for (const entry of found) this.overflow.add(entry.id);
    return found;
  }

  /** Store an entry before returning. False when this browser has no room for it, even in IndexedDB. */
  write(entry: Entry): Promise<boolean> | true {
    const key = this.prefix + entry.id;
    if (!this.overflow.has(entry.id)) {
      try { localStorage.setItem(key, JSON.stringify(entry)); return true; } catch { /* full */ }
      try { localStorage.removeItem(key); } catch { /* unavailable */ }
      this.overflow.add(entry.id);
    }
    return transact<void>('overflow', 'readwrite', (s) => { s.put(entry, key); }).then(() => true, () => false);
  }

  remove(id: string): void {
    const key = this.prefix + id;
    try { localStorage.removeItem(key); } catch { /* unavailable */ }
    if (this.overflow.delete(id)) void transact<void>('overflow', 'readwrite', (s) => { s.delete(key); }).catch(() => {});
  }
}

/** Earlier versions kept whole states in localStorage, where they now only take room from unsent edits. */
export async function retireOldCopies(): Promise<void> {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key?.startsWith('rocket-event-state-v')) keys.push(key); }
  for (const key of keys) {
    // ":unsaved" copies hold edits the old version failed to save, so they are moved rather than deleted.
    const text = key.endsWith(':unsaved') ? localStorage.getItem(key) : null;
    if (text) await copies.put(`old/${key}`, { state: JSON.parse(text) as Record<string, unknown>, user: null, savedAt: new Date().toISOString() });
    localStorage.removeItem(key);
  }
}
