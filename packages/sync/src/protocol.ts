import { parseEvent, RACE_RE, type TrailEvent, type Vector } from './events.js';
import type { Replica } from './replica.js';
import type { EventStore } from './store.js';

export const PROTOCOL_VERSION = 1;

export interface SyncRequest {
  protocol: number;
  race: string;
  /** What the client already holds. */
  vector: Vector;
  /** Events the client believes the hub is missing. */
  events: TrailEvent[];
  client?: { node: string; label?: string; app?: string };
}

export interface SyncResponse {
  protocol: number;
  race: string;
  /** Events the client is missing. */
  events: TrailEvent[];
  /** What the hub holds after applying the request. */
  vector: Vector;
  accepted: number;
  rejected: { id?: string; error: string }[];
  /** True when more events are waiting; sync again. */
  hasMore: boolean;
  serverTime: number;
}

export const MAX_EVENTS_PER_REQUEST = 1_000;
export const MAX_EVENTS_PER_RESPONSE = 2_000;

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

function isVector(v: unknown): v is Vector {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    Object.entries(v).every(([k, n]) => /^[0-9a-z]{4,16}$/.test(k) && Number.isInteger(n) && (n as number) >= 0)
  );
}

/**
 * Handle a sync request on the hub. Validates every incoming event, stores the
 * new ones and replies with what the client is missing.
 */
export async function handleSyncRequest(
  store: EventStore,
  body: unknown,
  now: number = Date.now(),
): Promise<SyncResponse> {
  if (typeof body !== 'object' || body === null) throw new SyncError('Request body must be JSON.', 400);
  const req = body as Partial<SyncRequest>;
  if (req.protocol !== PROTOCOL_VERSION) throw new SyncError(`Unsupported protocol ${String(req.protocol)}.`, 400);
  if (typeof req.race !== 'string' || !RACE_RE.test(req.race)) throw new SyncError('Invalid race id.', 400);
  if (!isVector(req.vector)) throw new SyncError('Invalid vector.', 400);
  if (!Array.isArray(req.events)) throw new SyncError('Events must be an array.', 400);
  if (req.events.length > MAX_EVENTS_PER_REQUEST)
    throw new SyncError(`At most ${MAX_EVENTS_PER_REQUEST} events per request.`, 413);

  const valid: TrailEvent[] = [];
  const rejected: SyncResponse['rejected'] = [];
  for (const raw of req.events) {
    const parsed = parseEvent(raw);
    if ('error' in parsed) {
      rejected.push({ id: (raw as { id?: string })?.id, error: parsed.error });
    } else if (parsed.event.race !== req.race) {
      rejected.push({ id: parsed.event.id, error: 'event belongs to another race' });
    } else {
      valid.push(parsed.event);
    }
  }
  const inserted = await store.insert(valid);

  // Reply with what the client lacks, minus what it just sent.
  const clientHas = { ...req.vector };
  const sent = new Set(valid.map((e) => `${e.node}.${e.seq}`));
  const missing = (await store.eventsAfter(req.race, clientHas, MAX_EVENTS_PER_RESPONSE + sent.size)).filter(
    (e) => !sent.has(e.id),
  );
  const events = missing.slice(0, MAX_EVENTS_PER_RESPONSE);
  return {
    protocol: PROTOCOL_VERSION,
    race: req.race,
    events,
    vector: await store.vector(req.race),
    accepted: inserted.length,
    rejected,
    hasMore: missing.length > MAX_EVENTS_PER_RESPONSE,
    serverTime: now,
  };
}

export interface SyncOptions {
  replica: Replica;
  race: string;
  /** Hub base URL, e.g. `https://hub.example.org`. */
  url: string;
  token?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Compress request bodies with gzip when the platform supports it. */
  compress?: boolean;
  app?: string;
  /** Meta key under which the hub's last known vector is stored. */
  metaKey?: string;
}

export interface SyncResult {
  sent: number;
  received: number;
  rounds: number;
  /** Hub clock minus device clock, in ms (positive: device is behind). */
  clockOffsetMs: number;
  serverTime: number;
  rejected: SyncResponse['rejected'];
  hubVector: Vector;
}

async function gzip(text: string): Promise<Uint8Array | undefined> {
  const CS = (globalThis as { CompressionStream?: typeof CompressionStream }).CompressionStream;
  if (!CS) return undefined;
  const stream = new Blob([text]).stream().pipeThrough(new CS('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function hubVectorKey(url: string, race: string): string {
  return `hub-vector:${url.replace(/\/+$/, '')}:${race}`;
}

/**
 * Sync one race with a hub. Pushes local events the hub lacks and pulls events
 * this device lacks, in as many rounds as it takes. Safe to retry at any time:
 * every step is idempotent.
 */
export async function syncWithHub(opts: SyncOptions): Promise<SyncResult> {
  const { replica, race } = opts;
  const store = replica.store;
  const doFetch = opts.fetch ?? fetch;
  const base = opts.url.replace(/\/+$/, '');
  const key = opts.metaKey ?? hubVectorKey(base, race);
  let hubVector: Vector = (await store.getMeta<Vector>(key)) ?? {};
  let sent = 0;
  let received = 0;
  let rounds = 0;
  let clockOffsetMs = 0;
  let serverTime = 0;
  const rejected: SyncResponse['rejected'] = [];

  for (; rounds < 25;) {
    rounds += 1;
    const outgoing = await store.eventsAfter(race, hubVector, MAX_EVENTS_PER_REQUEST);
    const request: SyncRequest = {
      protocol: PROTOCOL_VERSION,
      race,
      vector: await store.vector(race),
      events: outgoing,
      client: { node: replica.node, label: replica.by, app: opts.app },
    };
    const json = JSON.stringify(request);
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let body: BodyInit = json;
    if (opts.compress !== false && json.length > 1024) {
      const zipped = await gzip(json);
      if (zipped) {
        body = zipped as unknown as BodyInit;
        headers['content-encoding'] = 'gzip';
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);
    const sentAt = Date.now();
    let res: Response;
    try {
      res = await doFetch(`${base}/api/sync`, { method: 'POST', headers, body, signal: controller.signal });
    } catch (err) {
      throw new SyncError(
        controller.signal.aborted ? 'Hub did not answer in time.' : `Hub unreachable: ${(err as Error).message}`,
      );
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      let message = `Hub answered ${res.status}`;
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        /* not JSON */
      }
      throw new SyncError(message, res.status);
    }
    const reply = (await res.json()) as SyncResponse;
    const receivedAt = Date.now();
    serverTime = reply.serverTime;
    clockOffsetMs = Math.round(reply.serverTime - (sentAt + receivedAt) / 2);

    const incoming: TrailEvent[] = [];
    for (const raw of reply.events ?? []) {
      const parsed = parseEvent(raw);
      if ('event' in parsed && parsed.event.race === race) incoming.push(parsed.event);
    }
    const fresh = await replica.merge(incoming);
    received += fresh.length;
    sent += reply.accepted;
    rejected.push(...(reply.rejected ?? []));
    hubVector = reply.vector ?? {};
    await store.setMeta(key, hubVector);

    if (reply.hasMore) continue;
    const stillOutgoing = await store.countMissing(race, hubVector);
    if (stillOutgoing === 0) break;
    // The hub refused what we sent: stop rather than loop.
    if (outgoing.length > 0 && reply.accepted === 0) break;
    // Otherwise our idea of the hub was stale (or a batch was full): go again.
  }

  return { sent, received, rounds, clockOffsetMs, serverTime, rejected, hubVector };
}
