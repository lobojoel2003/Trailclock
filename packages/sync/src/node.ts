import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SqlDriver } from './store.js';

/** A {@link SqlDriver} backed by Node's built-in `node:sqlite` (Node 22.13+). */
export class NodeSqliteDriver implements SqlDriver {
  readonly db: DatabaseSync;

  constructor(path: string = ':memory:') {
    this.db = new DatabaseSync(path);
    if (path !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL');
      this.db.exec('PRAGMA synchronous = NORMAL');
    }
    this.db.exec('PRAGMA busy_timeout = 5000');
  }

  async exec(sql: string, params: unknown[] = []): Promise<void> {
    if (params.length) this.db.prepare(sql).run(...(params as SQLInputValue[]));
    else this.db.exec(sql);
  }

  async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as SQLInputValue[])) as T[];
  }

  async batch(statements: { sql: string; params?: unknown[] }[]): Promise<number[]> {
    const changes: number[] = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const s of statements) {
        const result = this.db.prepare(s.sql).run(...((s.params ?? []) as SQLInputValue[]));
        changes.push(Number(result.changes));
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return changes;
  }

  close(): void {
    this.db.close();
  }
}
