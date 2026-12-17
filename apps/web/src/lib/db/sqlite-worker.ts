/// <reference lib="webworker" />
/**
 * SQLite in a dedicated worker.
 *
 * Storage is the Origin Private File System through the `opfs-sahpool` VFS,
 * which needs no special HTTP headers and survives reloads and power loss.
 * Where OPFS is missing, the database lives in memory and a snapshot is saved
 * to IndexedDB after every write. A Web Lock keeps a second tab from opening
 * the same database.
 */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';

type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
type Db = InstanceType<Sqlite3['oo1']['DB']>;

export type WorkerRequest =
  | { id: number; op: 'open' }
  | { id: number; op: 'exec'; sql: string; params?: unknown[] }
  | { id: number; op: 'all'; sql: string; params?: unknown[] }
  | { id: number; op: 'batch'; statements: { sql: string; params?: unknown[] }[] }
  | { id: number; op: 'export' };

export type WorkerResponse =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string; code?: 'locked' | 'unsupported' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const DB_FILE = '/trailclock.sqlite3';
const IDB_NAME = 'trailclock-fallback';

let sqlite3: Sqlite3;
let db: Db;
let mode: 'opfs' | 'indexeddb' = 'opfs';
let opening: Promise<{ mode: string; sqlite: string }> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

class LockedError extends Error {}

function holdLock(): Promise<void> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return Promise.resolve();
  return new Promise((resolve, reject) => {
    locks
      .request('trailclock-database', { ifAvailable: true }, (lock) => {
        if (!lock) {
          reject(new LockedError('Trailclock is already open in another tab or window.'));
          return undefined;
        }
        resolve();
        // Hold the lock for the life of this worker.
        return new Promise<void>(() => undefined);
      })
      .catch(reject);
  });
}

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('snapshots');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadSnapshot(): Promise<Uint8Array | undefined> {
  const store = (await idb()).transaction('snapshots').objectStore('snapshots');
  return new Promise((resolve, reject) => {
    const req = store.get('main');
    req.onsuccess = () => resolve(req.result as Uint8Array | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function saveSnapshot(): Promise<void> {
  const bytes = sqlite3.capi.sqlite3_js_db_export(db.pointer!);
  const tx = (await idb()).transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put(bytes, 'main');
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function scheduleSave(): void {
  if (mode !== 'indexeddb') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveSnapshot(), 250);
}

async function open(): Promise<{ mode: string; sqlite: string }> {
  await holdLock();
  sqlite3 = await sqlite3InitModule();
  try {
    const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'trailclock', initialCapacity: 6 });
    db = new pool.OpfsSAHPoolDb(DB_FILE);
    mode = 'opfs';
  } catch {
    db = new sqlite3.oo1.DB(':memory:', 'c');
    mode = 'indexeddb';
    const snapshot = await loadSnapshot().catch(() => undefined);
    if (snapshot?.byteLength) {
      const ptr = sqlite3.wasm.allocFromTypedArray(snapshot);
      const rc = sqlite3.capi.sqlite3_deserialize(
        db.pointer!,
        'main',
        ptr,
        snapshot.byteLength,
        snapshot.byteLength,
        sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
      );
      db.checkRc(rc);
    }
  }
  db.exec('PRAGMA foreign_keys = ON');
  return { mode, sqlite: sqlite3.version.libVersion };
}

function run(sql: string, params?: unknown[]): number {
  if (params?.length) {
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params as never);
      stmt.stepReset();
    } finally {
      stmt.finalize();
    }
  } else {
    db.exec(sql);
  }
  return db.changes();
}

function handle(req: WorkerRequest): unknown {
  switch (req.op) {
    case 'exec': {
      run(req.sql, req.params);
      scheduleSave();
      return null;
    }
    case 'all':
      return db.selectObjects(req.sql, (req.params ?? []) as never);
    case 'batch': {
      const changes: number[] = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const s of req.statements) changes.push(run(s.sql, s.params));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      scheduleSave();
      return changes;
    }
    case 'export':
      return sqlite3.capi.sqlite3_js_db_export(db.pointer!);
    default:
      throw new Error('Unknown operation');
  }
}

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.op === 'open') {
      opening ??= open();
      scope.postMessage({ id: req.id, ok: true, result: await opening } satisfies WorkerResponse);
      return;
    }
    await opening;
    scope.postMessage({ id: req.id, ok: true, result: handle(req) } satisfies WorkerResponse);
  } catch (err) {
    scope.postMessage({
      id: req.id,
      ok: false,
      error: (err as Error)?.message ?? String(err),
      code: err instanceof LockedError ? 'locked' : undefined,
    } satisfies WorkerResponse);
  }
};
