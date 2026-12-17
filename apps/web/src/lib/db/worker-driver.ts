import type { SqlDriver } from '@trailclock/sync';
import type { WorkerRequest, WorkerResponse } from './sqlite-worker';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

export class DatabaseLockedError extends Error {}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Main-thread proxy for the SQLite worker. */
export class WorkerDriver implements SqlDriver {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL('./sqlite-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(msg.code === 'locked' ? new DatabaseLockedError(msg.error) : new Error(msg.error));
    };
    this.worker.onerror = (event) => {
      const err = new Error(event.message || 'The database worker failed to start.');
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }

  private call<T>(req: WithoutId<WorkerRequest>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...req, id });
    });
  }

  open(): Promise<{ mode: 'opfs' | 'indexeddb'; sqlite: string }> {
    return this.call({ op: 'open' });
  }

  async exec(sql: string, params?: unknown[]): Promise<void> {
    await this.call({ op: 'exec', sql, params });
  }

  all<T>(sql: string, params?: unknown[]): Promise<T[]> {
    return this.call<T[]>({ op: 'all', sql, params });
  }

  batch(statements: { sql: string; params?: unknown[] }[]): Promise<number[]> {
    return this.call<number[]>({ op: 'batch', statements });
  }

  /** A copy of the whole database file, for backups. */
  export(): Promise<Uint8Array> {
    return this.call<Uint8Array>({ op: 'export' });
  }
}
