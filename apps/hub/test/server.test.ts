import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { midDistance300 } from '@trailclock/rules';
import { EventStore, Replica, encodeMessages, materialize, syncWithHub } from '@trailclock/sync';
import { NodeSqliteDriver } from '@trailclock/sync/node';
import { createHubServer } from '../src/server.js';

const RACE = 'hub-test-race';
const T0 = Date.UTC(2027, 1, 20, 19);
const TOKEN = 'race-token-123';

let base = '';
let hubStore: EventStore;
let close: () => Promise<void>;
const logs: string[] = [];

async function replica(node: string) {
  const store = new EventStore(new NodeSqliteDriver());
  await store.init();
  return new Replica(store, node, `Device ${node}`);
}

beforeAll(async () => {
  const web = mkdtempSync(join(tmpdir(), 'tc-web-'));
  mkdirSync(join(web, '_app', 'immutable'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>Trailclock</title>');
  writeFileSync(join(web, '_app', 'immutable', 'app.js'), 'console.log(1)');
  writeFileSync(join(web, 'service-worker.js'), 'self.x=1');
  hubStore = new EventStore(new NodeSqliteDriver());
  await hubStore.init();
  const server = createHubServer({
    store: hubStore,
    token: TOKEN,
    staticDir: web,
    corsOrigins: ['https://lobojoel2003.github.io'],
    version: { version: '1.0.0', build: '42', commit: 'abc1234' },
    log: (l) => logs.push(l),
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((r) => server.close(() => r()));
});

afterAll(() => close());

const auth = { authorization: `Bearer ${TOKEN}` };

describe('hub HTTP API', () => {
  it('reports health and version without auth', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, version: '1.0.0', build: '42', commit: 'abc1234' });
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('requires the race token for everything else', async () => {
    expect((await fetch(`${base}/api/races`)).status).toBe(401);
    expect((await fetch(`${base}/api/races`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    expect((await fetch(`${base}/api/races`, { headers: auth })).status).toBe(200);
  });

  it('syncs replicas through the hub over HTTP', async () => {
    const hq = await replica('hq0001');
    const tab = await replica('tab001');
    const { id: _id, ...cfg } = midDistance300.create({ id: RACE, startAt: T0 });
    await hq.append(RACE, [
      { type: 'race.config', data: cfg },
      { type: 'team.upsert', data: { bib: 1, musher: 'Ada Lind' } },
    ]);
    const opts = { url: base, token: TOKEN, race: RACE };
    expect((await syncWithHub({ ...opts, replica: hq })).sent).toBe(2);
    expect((await syncWithHub({ ...opts, replica: tab })).received).toBe(2);
    await tab.append(RACE, [
      { type: 'record.add', data: { bib: 1, checkpointId: 'caribou-flats', kind: 'in', at: T0 + 5 * 3.6e6, dogs: 12 } },
    ]);
    expect((await syncWithHub({ ...opts, replica: tab })).sent).toBe(1);
    expect((await syncWithHub({ ...opts, replica: hq })).received).toBe(1);
    const state = materialize(RACE, await hub().events(RACE));
    expect(state.records).toHaveLength(1);

    const races = (await (await fetch(`${base}/api/races`, { headers: auth })).json()) as { races: unknown[] };
    expect(races.races).toEqual([expect.objectContaining({ race: RACE, name: 'Boreal Ridge 300', events: 3 })]);
  });

  it('accepts gzip request bodies and rejects bad JSON', async () => {
    const body = gzipSync(JSON.stringify({ protocol: 1, race: RACE, vector: {}, events: [] }));
    const ok = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json', 'content-encoding': 'gzip' },
      body,
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { events: unknown[] }).events).toHaveLength(3);
    const bad = await fetch(`${base}/api/sync`, { method: 'POST', headers: auth, body: '{nope' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'Request body must be JSON.' });
  });

  it('imports satellite messages pasted or forwarded by email', async () => {
    const tab = await replica('sat001');
    const events = await tab.append(RACE, [
      { type: 'record.add', data: { bib: 1, checkpointId: 'raven-lake', kind: 'in', at: T0 + 11 * 3.6e6, dogs: 11 } },
    ]);
    const { messages } = encodeMessages(events, midDistance300.create({ id: RACE, startAt: T0 }));
    const res = await fetch(`${base}/api/messages?race=${RACE}`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'text/plain' },
      body: `Fwd: inReach message\n\n${messages[0]}\n\nReply from your inReach`,
    });
    expect(await res.json()).toEqual({ messages: 1, events: 1, inserted: 1, errors: [] });
    const again = await fetch(`${base}/api/messages?race=${RACE}`, {
      method: 'POST',
      headers: auth,
      body: messages[0],
    });
    expect(((await again.json()) as { inserted: number }).inserted).toBe(0);
    expect(
      (await fetch(`${base}/api/messages?race=unknown-race`, { method: 'POST', headers: auth, body: 'x' })).status,
    ).toBe(404);
  });

  it('exports a race as a bundle', async () => {
    const res = await fetch(`${base}/api/races/${RACE}/export`, { headers: auth });
    expect(res.headers.get('content-disposition')).toContain(`${RACE}.trailclock.json`);
    const bundle = (await res.json()) as { format: string; events: unknown[] };
    expect(bundle.format).toBe('trailclock-bundle');
    expect(bundle.events.length).toBeGreaterThanOrEqual(4);
    expect((await fetch(`${base}/api/races/nope/export`, { headers: auth })).status).toBe(404);
  });

  it('serves the web app with SPA fallback and caching headers', async () => {
    const index = await fetch(`${base}/standings`);
    expect(index.status).toBe(200);
    expect(await index.text()).toContain('<title>Trailclock</title>');
    expect(index.headers.get('cache-control')).toBe('no-cache');
    const asset = await fetch(`${base}/_app/immutable/app.js`);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(asset.headers.get('content-type')).toContain('text/javascript');
    const sw = await fetch(`${base}/service-worker.js`);
    expect(sw.headers.get('service-worker-allowed')).toBe('/');
    const traversal = await fetch(`${base}/..%2f..%2fetc%2fpasswd`);
    expect([403, 200]).toContain(traversal.status);
    expect(await traversal.text()).not.toContain('root:');
  });

  it('answers CORS preflights for allowed origins only', async () => {
    const allowed = await fetch(`${base}/api/sync`, {
      method: 'OPTIONS',
      headers: { origin: 'https://lobojoel2003.github.io' },
    });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://lobojoel2003.github.io');
    const denied = await fetch(`${base}/api/sync`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('logs API traffic', () => {
    expect(logs.some((l) => l.startsWith('sync hub-test-race'))).toBe(true);
  });
});

function hub() {
  return hubStore;
}
