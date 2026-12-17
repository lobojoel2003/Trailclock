import { compareEvents, type TrailEvent, type Vector } from './events.js';

/** The minimal SQL interface the event store needs (SQLite dialect). */
export interface SqlDriver {
  exec(sql: string, params?: unknown[]): Promise<void>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run statements atomically. Returns the number of rows changed by each. */
  batch(statements: { sql: string; params?: unknown[] }[]): Promise<number[]>;
}

interface EventRow {
  race: string;
  node: string;
  seq: number;
  hlc: string;
  type: string;
  data: string;
  author: string | null;
}

export interface RaceSummary {
  race: string;
  name?: string;
  events: number;
  lastHlc: string;
}

const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS events (
      race TEXT NOT NULL,
      node TEXT NOT NULL,
      seq INTEGER NOT NULL,
      hlc TEXT NOT NULL,
      type TEXT NOT NULL,
      data TEXT NOT NULL,
      author TEXT,
      received_at INTEGER NOT NULL,
      PRIMARY KEY (race, node, seq)
    )`,
    `CREATE INDEX IF NOT EXISTS events_race_hlc ON events (race, hlc)`,
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  ],
];

function toEvent(row: EventRow): TrailEvent {
  return {
    id: `${row.node}.${row.seq}`,
    race: row.race,
    node: row.node,
    seq: Number(row.seq),
    hlc: row.hlc,
    type: row.type,
    data: JSON.parse(row.data),
    ...(row.author ? { by: row.author } : {}),
  } as TrailEvent;
}

/** Highest sequence number per node such that every lower number is present. */
export function contiguousVector(pairs: Iterable<{ node: string; seq: number }>): Vector {
  const byNode = new Map<string, number[]>();
  for (const { node, seq } of pairs) {
    const list = byNode.get(node);
    if (list) list.push(seq);
    else byNode.set(node, [seq]);
  }
  const vector: Vector = {};
  for (const [node, seqs] of byNode) {
    seqs.sort((a, b) => a - b);
    let top = 0;
    for (const s of seqs) {
      if (s === top + 1) top = s;
      else if (s > top + 1) break;
    }
    vector[node] = top;
  }
  return vector;
}

/** Append-only store of race events, shared by the tablets and the hub. */
export class EventStore {
  constructor(
    readonly db: SqlDriver,
    private readonly clock: () => number = Date.now,
  ) {}

  async init(): Promise<void> {
    const [row] = await this.db.all<{ user_version: number }>('PRAGMA user_version');
    const version = Number(row?.user_version ?? 0);
    for (let v = version; v < MIGRATIONS.length; v++) {
      await this.db.batch([...MIGRATIONS[v]!.map((sql) => ({ sql })), { sql: `PRAGMA user_version = ${v + 1}` }]);
    }
  }

  /** Insert events, ignoring ones already held. Returns the events that were new. */
  async insert(events: TrailEvent[]): Promise<TrailEvent[]> {
    if (!events.length) return [];
    const now = this.clock();
    const changes = await this.db.batch(
      events.map((e) => ({
        sql: `INSERT OR IGNORE INTO events (race, node, seq, hlc, type, data, author, received_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [e.race, e.node, e.seq, e.hlc, e.type, JSON.stringify(e.data), e.by ?? null, now],
      })),
    );
    return events.filter((_, i) => (changes[i] ?? 0) > 0);
  }

  async events(race: string): Promise<TrailEvent[]> {
    const rows = await this.db.all<EventRow>(
      'SELECT race, node, seq, hlc, type, data, author FROM events WHERE race = ? ORDER BY hlc, node, seq',
      [race],
    );
    return rows.map(toEvent);
  }

  /** Events this store holds that a peer with `vector` is missing. */
  async eventsAfter(race: string, vector: Vector, limit = Number.MAX_SAFE_INTEGER): Promise<TrailEvent[]> {
    const rows = await this.db.all<EventRow>(
      'SELECT race, node, seq, hlc, type, data, author FROM events WHERE race = ? ORDER BY node, seq',
      [race],
    );
    const out: TrailEvent[] = [];
    for (const row of rows) {
      if (Number(row.seq) > (vector[row.node] ?? 0)) out.push(toEvent(row));
    }
    // Send whole node prefixes in order so a partial batch still extends the peer's vector.
    out.sort((a, b) => a.seq - b.seq || (a.node < b.node ? -1 : 1));
    return out.slice(0, limit).sort(compareEvents);
  }

  async vector(race: string): Promise<Vector> {
    const rows = await this.db.all<{ node: string; seq: number }>(
      'SELECT node, seq FROM events WHERE race = ? ORDER BY node, seq',
      [race],
    );
    return contiguousVector(rows.map((r) => ({ node: r.node, seq: Number(r.seq) })));
  }

  /** Next sequence number for a device's events in a race. */
  async nextSeq(race: string, node: string): Promise<number> {
    const [row] = await this.db.all<{ s: number | null }>(
      'SELECT MAX(seq) AS s FROM events WHERE race = ? AND node = ?',
      [race, node],
    );
    return Number(row?.s ?? 0) + 1;
  }

  /** Number of events held here that a peer with `vector` lacks. */
  async countMissing(race: string, vector: Vector): Promise<number> {
    const rows = await this.db.all<{ node: string; seq: number }>('SELECT node, seq FROM events WHERE race = ?', [
      race,
    ]);
    return rows.filter((r) => Number(r.seq) > (vector[r.node] ?? 0)).length;
  }

  async races(): Promise<RaceSummary[]> {
    const rows = await this.db.all<{ race: string; n: number; last: string }>(
      'SELECT race, COUNT(*) AS n, MAX(hlc) AS last FROM events GROUP BY race ORDER BY last DESC',
    );
    const out: RaceSummary[] = [];
    for (const r of rows) {
      const names = await this.db.all<{ data: string }>(
        `SELECT data FROM events WHERE race = ? AND type = 'race.config' ORDER BY hlc DESC`,
        [r.race],
      );
      let name: string | undefined;
      for (const n of names) {
        const parsed = JSON.parse(n.data) as { name?: string };
        if (parsed.name) {
          name = parsed.name;
          break;
        }
      }
      out.push({ race: r.race, name, events: Number(r.n), lastHlc: r.last });
    }
    return out;
  }

  async deleteRace(race: string): Promise<void> {
    await this.db.exec('DELETE FROM events WHERE race = ?', [race]);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const [row] = await this.db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
    return row ? (JSON.parse(row.value) as T) : undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.exec(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, JSON.stringify(value)],
    );
  }

  async deleteMeta(key: string): Promise<void> {
    await this.db.exec('DELETE FROM meta WHERE key = ?', [key]);
  }
}
