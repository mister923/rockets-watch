/**
 * outbox.ts — durable pending-upload queue backed by IndexedDB.
 *
 * Field operators are on flaky networks; a captured clip must survive a
 * failed upload (and a page reload). Each item carries everything needed
 * to (re)POST it, including a stable client_command_id for server dedupe.
 */

const DB_NAME = 'field-voice';
const DB_VERSION = 1;
const STORE = 'outbox';

/** A queued (or in-flight) voice command awaiting server acceptance. */
export interface OutboxItem {
  /** Auto-increment primary key, assigned on add(). */
  localId: number;
  /** Idempotency key the server uses to dedupe (uuid). */
  clientCommandId: string;
  operatorId: string;
  /** Operator role — scopes what the command can change (server-enforced). */
  operatorRole: string;
  eventId: string;
  commandType: string;
  /** ISO timestamp captured client-side. */
  clientTimestamp: string;
  mimeType: string;
  /** Clip length in ms (best effort). */
  durationMs: number;
  blob: Blob;
  retryCount: number;
}

/** Fields supplied at enqueue time; localId is assigned by the store. */
export type NewOutboxItem = Omit<OutboxItem, 'localId'>;

let dbPromise: Promise<IDBDatabase> | null = null;

function supported(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (!supported()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'localId', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('open failed'));
  });
  return dbPromise;
}

function tx(db: IDBDatabase, mode: IDBTransactionMode): IDBObjectStore {
  return db.transaction(STORE, mode).objectStore(STORE);
}

/** Enqueue a new pending item; resolves with its assigned localId. */
export async function add(item: NewOutboxItem): Promise<number> {
  const db = await openDb();
  return new Promise<number>((resolve, reject) => {
    // keyPath is autoIncrement, so localId is assigned by the store.
    const req = tx(db, 'readwrite').add(item);
    req.onsuccess = () => resolve(Number(req.result));
    req.onerror = () => reject(req.error ?? new Error('add failed'));
  });
}

/** Return all pending items (oldest first). */
export async function all(): Promise<OutboxItem[]> {
  const db = await openDb();
  return new Promise<OutboxItem[]>((resolve, reject) => {
    const req = tx(db, 'readonly').getAll();
    req.onsuccess = () => resolve((req.result as OutboxItem[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('getAll failed'));
  });
}

/** Count of pending items (cheap convenience over all().length). */
export async function count(): Promise<number> {
  const db = await openDb();
  return new Promise<number>((resolve, reject) => {
    const req = tx(db, 'readonly').count();
    req.onsuccess = () => resolve(Number(req.result));
    req.onerror = () => reject(req.error ?? new Error('count failed'));
  });
}

/** Remove an item once the server has accepted it. */
export async function remove(localId: number): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const req = tx(db, 'readwrite').delete(localId);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('remove failed'));
  });
}

/** Increment an item's retryCount after a failed attempt. */
export async function bumpRetry(localId: number): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const store = tx(db, 'readwrite');
    const getReq = store.get(localId);
    getReq.onsuccess = () => {
      const item = getReq.result as OutboxItem | undefined;
      if (!item) {
        resolve();
        return;
      }
      item.retryCount += 1;
      const putReq = store.put(item);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error ?? new Error('bumpRetry put failed'));
    };
    getReq.onerror = () => reject(getReq.error ?? new Error('bumpRetry get failed'));
  });
}
