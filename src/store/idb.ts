import { del as idbDel, get as idbGet, set as idbSet, type UseStore } from 'idb-keyval';
import { useSyncExternalStore } from 'react';

/**
 * Like idb-keyval's createStore, but the connection closes when the browser
 * asks (another tab or the device wipe is deleting the database) and reopens
 * on next use. Without this an open connection blocks the delete.
 */
export function createStore(dbName: string, storeName: string): UseStore {
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => {
    const request = indexedDB.open(dbName);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (dbp === p) dbp = null;
        };
        db.onclose = () => {
          if (dbp === p) dbp = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    });
    dbp = p;
    return p;
  };
  return (mode, callback) =>
    (dbp ?? open()).then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          tx.onerror = tx.onabort = () => reject(tx.error);
          Promise.resolve(callback(tx.objectStore(storeName))).then(resolve, reject);
        }),
    );
}

// ---------- When the browser blocks storage ----------
// Some private or locked-down browser profiles refuse IndexedDB. The app then keeps everything in memory for the
// visit (and on the server, when signed in) and says so, instead of showing a blank screen.

let blocked: boolean | null = null;
const listeners = new Set<() => void>();

/** Resolves true if this browser lets the app store data on the device. Asked once. */
export const storageReady: Promise<boolean> = new Promise<boolean>((resolve) => {
  const done = (ok: boolean) => {
    blocked = !ok;
    for (const fn of listeners) fn();
    resolve(ok);
  };
  try {
    const req = indexedDB.open('pp-probe');
    req.onsuccess = () => {
      req.result.close();
      done(true);
    };
    req.onerror = () => done(false);
    req.onblocked = () => done(true);
    setTimeout(() => blocked === null && done(false), 4000);
  } catch {
    done(false);
  }
});

export const storageBlocked = () => blocked === true;

export function useStorageBlocked(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    storageBlocked,
  );
}

const memory = new WeakMap<UseStore, Map<IDBValidKey, unknown>>();
const mem = (store: UseStore) => memory.get(store) ?? memory.set(store, new Map()).get(store)!;

/** idb-keyval's get, set and del, kept in memory instead when the browser blocks storage. */
export async function get<T = unknown>(key: IDBValidKey, store: UseStore): Promise<T | undefined> {
  return (await storageReady) ? idbGet<T>(key, store) : (mem(store).get(key) as T | undefined);
}
export async function set(key: IDBValidKey, value: unknown, store: UseStore): Promise<void> {
  if (await storageReady) return idbSet(key, value, store);
  mem(store).set(key, value);
}
export async function del(key: IDBValidKey, store: UseStore): Promise<void> {
  if (await storageReady) return idbDel(key, store);
  mem(store).delete(key);
}
