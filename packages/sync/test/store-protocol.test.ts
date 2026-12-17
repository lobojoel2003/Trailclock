import { describe, expect, it } from 'vitest';
import {
  EventStore,
  PROTOCOL_VERSION,
  contiguousVector,
  handleSyncRequest,
  materialize,
  parseEvent,
  syncWithHub,
  type Replica,
} from '@trailclock/sync';
import { NodeSqliteDriver } from '@trailclock/sync/node';
import { RACE, T0, config, device } from './helpers.js';

/** A fetch that routes /api/sync to an in-process hub store. */
function hubFetch(hub: EventStore, opts: { offline?: () => boolean; token?: string } = {}): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    if (opts.offline?.()) throw new TypeError('network down');
    expect(String(url)).toMatch(/\/api\/sync$/);
    const headers = new Headers(init?.headers);
    if (opts.token && headers.get('authorization') !== `Bearer ${opts.token}`) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    }
    let text: string;
    if (headers.get('content-encoding') === 'gzip') {
      const stream = new Blob([init!.body as Uint8Array]).stream().pipeThrough(new DecompressionStream('gzip'));
      text = await new Response(stream).text();
    } else {
      text = String(init!.body);
    }
    const reply = await handleSyncRequest(hub, JSON.parse(text), T0 + 60_000);
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

async function hubStore() {
  const s = new EventStore(new NodeSqliteDriver(), () => T0);
  await s.init();
  return s;
}

async function setup(replica: Replica) {
  const { id: _id, ...cfg } = config();
  await replica.append(RACE, [
    { type: 'race.config', data: cfg },
    ...[1, 2, 3, 4, 5].map((bib) => ({ type: 'team.upsert' as const, data: { bib, musher: `Musher ${bib}` } })),
  ]);
}

describe('EventStore', () => {
  it('inserts idempotently and tracks contiguous vectors', async () => {
    const r = await device('dev001');
    await setup(r);
    const events = await r.store.events(RACE);
    expect(events).toHaveLength(6);
    expect(await r.store.insert(events)).toEqual([]);
    expect(await r.store.vector(RACE)).toEqual({ dev001: 6 });
    expect(await r.store.nextSeq(RACE, 'dev001')).toBe(7);
    expect(await r.store.nextSeq(RACE, 'other1')).toBe(1);
    expect(
      contiguousVector([
        { node: 'a', seq: 1 },
        { node: 'a', seq: 2 },
        { node: 'a', seq: 4 },
        { node: 'b', seq: 2 },
      ]),
    ).toEqual({ a: 2, b: 0 });
    const after = await r.store.eventsAfter(RACE, { dev001: 2 }, 2);
    expect(after.map((e) => e.seq)).toEqual([3, 4]);
    const races = await r.store.races();
    expect(races).toEqual([expect.objectContaining({ race: RACE, name: 'Boreal Ridge 300', events: 6 })]);
  });

  it('stores metadata', async () => {
    const r = await device('dev001');
    expect(await r.store.getMeta('x')).toBeUndefined();
    await r.store.setMeta('x', { a: 1 });
    await r.store.setMeta('x', { a: 2 });
    expect(await r.store.getMeta('x')).toEqual({ a: 2 });
    await r.store.deleteMeta('x');
    expect(await r.store.getMeta('x')).toBeUndefined();
  });

  it('runs migrations once', async () => {
    const driver = new NodeSqliteDriver();
    const s = new EventStore(driver);
    await s.init();
    await s.init();
    expect(await driver.all('PRAGMA user_version')).toEqual([{ user_version: 1 }]);
  });
});

describe('parseEvent', () => {
  it('accepts valid events and rejects malformed ones', async () => {
    const r = await device('dev001');
    await setup(r);
    const [e] = await r.store.events(RACE);
    expect('event' in parseEvent(e)).toBe(true);
    const bad = [
      null,
      { ...e, race: 'Bad Race' },
      { ...e, id: 'x.1' },
      { ...e, hlc: '000000000-0000-other1' },
      { ...e, type: 'record.delete' },
      { ...e, type: 'record.add', data: { bib: 1, checkpointId: 'x', kind: 'sideways', at: T0 } },
      { ...e, type: 'record.add', data: { bib: 1, checkpointId: 'x', kind: 'in', at: T0, dogs: 900 } },
      { ...e, type: 'record.amend', data: { target: 'nope', patch: {} } },
      { ...e, type: 'team.upsert', data: { bib: 1, status: 'asleep' } },
      { ...e, type: 'race.config', data: { id: 'hijack' } },
    ];
    for (const b of bad) expect('error' in parseEvent(b)).toBe(true);
  });
});

describe('sync protocol', () => {
  it('pushes and pulls until every replica converges', async () => {
    const hub = await hubStore();
    const hq = await device('hq0001', 'HQ');
    const a = await device('tab00a', 'Caribou Flats');
    const b = await device('tab00b', 'Raven Lake');
    const fetchHub = hubFetch(hub, { token: 's3cret' });
    const opts = { url: 'https://hub.test/', token: 's3cret', fetch: fetchHub };

    await setup(hq);
    expect((await syncWithHub({ ...opts, replica: hq, race: RACE })).sent).toBe(6);
    expect((await syncWithHub({ ...opts, replica: a, race: RACE })).received).toBe(6);
    expect((await syncWithHub({ ...opts, replica: b, race: RACE })).received).toBe(6);

    await a.append(RACE, [
      { type: 'record.add', data: { bib: 1, checkpointId: 'caribou-flats', kind: 'in', at: T0 + 5e6, dogs: 12 } },
    ]);
    await b.append(RACE, [
      { type: 'record.add', data: { bib: 1, checkpointId: 'raven-lake', kind: 'in', at: T0 + 9e6, dogs: 12 } },
    ]);

    const ra = await syncWithHub({ ...opts, replica: a, race: RACE });
    expect(ra).toMatchObject({ sent: 1, received: 0 });
    expect(ra.clockOffsetMs).toBeGreaterThan(0);
    const rb = await syncWithHub({ ...opts, replica: b, race: RACE });
    expect(rb).toMatchObject({ sent: 1, received: 1 });
    await syncWithHub({ ...opts, replica: a, race: RACE });
    await syncWithHub({ ...opts, replica: hq, race: RACE });

    const states = await Promise.all(
      [hub, a.store, b.store, hq.store].map(async (s) => materialize(RACE, await s.events(RACE))),
    );
    const json = states.map((s) => JSON.stringify(s.records));
    expect(new Set(json).size).toBe(1);
    expect(states[0]!.records).toHaveLength(2);

    // A second sync is a no-op.
    expect(await syncWithHub({ ...opts, replica: a, race: RACE })).toMatchObject({ sent: 0, received: 0, rounds: 1 });
  });

  it('re-sends everything when the hub lost its data', async () => {
    const hub = await hubStore();
    const a = await device('tab00a');
    await setup(a);
    await syncWithHub({ replica: a, race: RACE, url: 'https://hub.test', fetch: hubFetch(hub) });
    const fresh = await hubStore();
    const r = await syncWithHub({ replica: a, race: RACE, url: 'https://hub.test', fetch: hubFetch(fresh) });
    expect(r.sent).toBe(6);
    expect(await fresh.vector(RACE)).toEqual({ tab00a: 6 });
  });

  it('compresses large requests and pages through large backlogs', async () => {
    const hub = await hubStore();
    const a = await device('tab00a');
    await setup(a);
    const many = Array.from({ length: 1_500 }, (_, i) => ({
      type: 'record.add' as const,
      data: { bib: (i % 5) + 1, checkpointId: 'caribou-flats', kind: 'in' as const, at: T0 + i * 1000, dogs: 12 },
    }));
    await a.append(RACE, many);
    const r = await syncWithHub({ replica: a, race: RACE, url: 'https://hub.test', fetch: hubFetch(hub) });
    expect(r.sent).toBe(1_506);
    expect(r.rounds).toBeGreaterThan(1);
    const b = await device('tab00b');
    const rb = await syncWithHub({ replica: b, race: RACE, url: 'https://hub.test', fetch: hubFetch(hub) });
    expect(rb.received).toBe(1_506);
  });

  it('reports auth failures and unreachable hubs', async () => {
    const hub = await hubStore();
    const a = await device('tab00a');
    await setup(a);
    await expect(
      syncWithHub({ replica: a, race: RACE, url: 'https://hub.test', fetch: hubFetch(hub, { token: 'x' }) }),
    ).rejects.toMatchObject({ status: 401, message: 'Unauthorized' });
    await expect(
      syncWithHub({ replica: a, race: RACE, url: 'https://hub.test', fetch: hubFetch(hub, { offline: () => true }) }),
    ).rejects.toThrow(/unreachable/);
  });

  it('rejects malformed requests and events on the hub', async () => {
    const hub = await hubStore();
    await expect(handleSyncRequest(hub, null)).rejects.toMatchObject({ status: 400 });
    await expect(handleSyncRequest(hub, { protocol: 99 })).rejects.toMatchObject({ status: 400 });
    await expect(
      handleSyncRequest(hub, { protocol: PROTOCOL_VERSION, race: 'ok-race', vector: { 'BAD!': 1 }, events: [] }),
    ).rejects.toMatchObject({ status: 400 });
    const a = await device('tab00a');
    await setup(a);
    const [good] = await a.store.events(RACE);
    const reply = await handleSyncRequest(hub, {
      protocol: PROTOCOL_VERSION,
      race: RACE,
      vector: {},
      events: [good, { ...good, race: 'other-race' }, { junk: true }],
    });
    expect(reply.accepted).toBe(1);
    expect(reply.rejected).toHaveLength(2);
  });
});
