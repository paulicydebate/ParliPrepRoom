import { IndexeddbPersistence } from 'y-indexeddb';
import { storageBlocked, storageReady } from './idb';
import type { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { loadAccount, syncing } from './account';
import { ensureOnServer } from './docs';
import { connect } from './sync';
import { saveVersion } from './versions';

// Open documents, shared between panes. Two panes showing the same document
// use the same Y.Doc, so they stay in sync the same way partners will.

const AUTO_VERSION_MS = 2 * 60 * 1000;

interface Entry {
  doc: Y.Doc;
  /** The copy kept on this device (null when the browser blocks storage). */
  persistence: IndexeddbPersistence | null;
  /** Live connection to the server, when the app is served by it. */
  provider: WebsocketProvider | null;
  ready: Promise<void>;
  refs: number;
  dirty: boolean;
  timer: ReturnType<typeof setInterval>;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

const open = new Map<string, Entry>();

export function ydbName(docId: string) {
  return `pp-doc-${docId}`;
}

async function autoVersion(docId: string, entry: Entry) {
  if (!entry.dirty) return;
  entry.dirty = false;
  await saveVersion(docId, entry.doc, { auto: true });
}

/** Close the device copy; a browser that blocks storage must not make closing a doc fail or hang. */
function quietly(p: IndexeddbPersistence | null): Promise<unknown> {
  if (!p || storageBlocked()) return Promise.resolve();
  return p.destroy().catch(() => {});
}

export function acquireDoc(docId: string): { doc: Y.Doc; ready: Promise<void>; provider: () => WebsocketProvider | null } {
  let entry = open.get(docId);
  if (!entry) {
    const doc = new Y.Doc();
    let persistence: IndexeddbPersistence | null = null;
    try {
      persistence = new IndexeddbPersistence(ydbName(docId), doc);
    } catch {
      persistence = null; // the browser refuses storage: the doc lives in memory (and on the server)
    }
    const local = persistence;
    // Ready once the local copy is loaded and, if the server is there, the
    // connection is set up (the editor needs it for live cursors).
    const ready = storageReady
      .then((ok) => (ok && local ? local.whenSynced : undefined))
      .then(async () => {
      await loadAccount();
      if (syncing() && (await ensureOnServer(docId)) && !doc.isDestroyed) created.provider = connect(docId, doc);
    });
    const created: Entry = {
      doc,
      persistence,
      provider: null,
      ready,
      refs: 0,
      dirty: false,
      timer: setInterval(() => void autoVersion(docId, created), AUTO_VERSION_MS),
      closeTimer: null,
    };
    doc.on('update', (_u: Uint8Array, origin: unknown) => {
      if (origin !== local) created.dirty = true;
    });
    // A baseline version each session (skipped if nothing changed since the last one).
    void ready.then(() => saveVersion(docId, doc, { auto: true }));
    entry = created;
    open.set(docId, entry);
  }
  if (entry.closeTimer) {
    clearTimeout(entry.closeTimer);
    entry.closeTimer = null;
  }
  entry.refs++;
  const e = entry;
  return { doc: entry.doc, ready: entry.ready, provider: () => e.provider };
}

export function releaseDoc(docId: string) {
  const entry = open.get(docId);
  if (!entry) return;
  entry.refs--;
  if (entry.refs > 0) return;
  // Wait a moment: React may remount the same pane right away.
  entry.closeTimer = setTimeout(async () => {
    if (entry.refs > 0) return;
    open.delete(docId);
    clearInterval(entry.timer);
    await autoVersion(docId, entry);
    entry.provider?.destroy();
    await quietly(entry.persistence);
    entry.doc.destroy();
  }, 1500);
}

/** Save an auto version of every open document (used when the tab is hidden). */
export async function flushAutoVersions() {
  await Promise.all([...open.entries()].map(([id, e]) => autoVersion(id, e)));
}

export async function destroyDocData(docId: string) {
  const entry = open.get(docId);
  if (entry) {
    open.delete(docId);
    clearInterval(entry.timer);
    entry.provider?.destroy();
    await quietly(entry.persistence);
    entry.doc.destroy();
  }
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(ydbName(docId));
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Close every open document without touching what is stored (before wiping the device). */
export function closeAllDocs() {
  for (const entry of open.values()) {
    clearInterval(entry.timer);
    if (entry.closeTimer) clearTimeout(entry.closeTimer);
    entry.provider?.destroy();
    void quietly(entry.persistence);
    entry.doc.destroy();
  }
  open.clear();
}

/** How many open docs have changes that may not have reached the server (offline or still connecting). */
export function unsyncedOpenDocs(): number {
  let n = 0;
  for (const e of open.values()) if (e.provider && (!e.provider.wsconnected || !e.provider.synced)) n++;
  return n;
}
