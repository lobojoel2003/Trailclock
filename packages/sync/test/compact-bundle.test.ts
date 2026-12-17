import { describe, expect, it } from 'vitest';
import {
  createBundle,
  decodeMessages,
  encodeMessages,
  parseBundle,
  bundleFileName,
  type TrailEvent,
} from '@trailclock/sync';
import { RACE, T0, config, device } from './helpers.js';

async function sampleEvents(): Promise<TrailEvent[]> {
  let t = T0 + 9e6;
  const tab = await device('tab00a', 'Frost Gap', () => (t += 1500));
  const [arrival] = await tab.append(RACE, [
    {
      type: 'record.add',
      data: {
        bib: 7,
        checkpointId: 'frost-gap',
        kind: 'in',
        at: T0 + 9e6 - 60_000,
        dogs: 11,
        vet: true,
        rest: 'halfway-6',
        note: 'Dropped 1; wrist, ok*',
      },
    },
  ]);
  return [
    arrival!,
    ...(await tab.append(RACE, [
      {
        type: 'record.add',
        data: { bib: 7, checkpointId: 'frost-gap', kind: 'out', at: T0 + 9e6 + 6 * 3.6e6, dogs: 10 },
      },
      {
        type: 'record.amend',
        data: {
          target: arrival!.id,
          patch: {
            dogs: 12,
            at: T0 + 9e6 - 120_000,
            rest: null,
            vet: false,
            note: 'fixed',
            kind: 'in',
            bib: 8,
            checkpointId: 'raven-lake',
          },
        },
      },
      { type: 'record.void', data: { target: arrival!.id, voided: true, reason: 'double entry' } },
      {
        type: 'team.upsert',
        data: { bib: 9, status: 'scratched', statusAt: T0 + 8e6, statusReason: 'Musher decision' },
      },
      { type: 'record.add', data: { bib: 3, checkpointId: 'frost-gap', kind: 'in', at: T0 + 9e6 } },
    ])),
  ];
}

describe('compact satellite messages', () => {
  it('round-trips every supported event exactly', async () => {
    const events = await sampleEvents();
    const { messages, skipped } = encodeMessages(events, config());
    expect(skipped).toEqual([]);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(160);
    const decoded = decodeMessages(`From inReach:\n${messages.join('\n\nsent via satellite\n')}`, config());
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages).toBe(messages.length);
    const strip = (e: TrailEvent) => ({ ...e, by: undefined });
    expect(decoded.events.map(strip)).toEqual(events.map(strip));
  });

  it('fits several sign-ins in one 160-character message', async () => {
    const tab = await device('tab00a');
    const events = await tab.append(
      RACE,
      [1, 2, 3, 4].map((bib) => ({
        type: 'record.add' as const,
        data: { bib, checkpointId: 'raven-lake', kind: 'in' as const, at: T0, dogs: 12 },
      })),
    );
    const { messages } = encodeMessages(events, config());
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/^TC1 boreal-ridge-300-test tab00a /);
  });

  it('skips events that cannot travel by message', async () => {
    const tab = await device('tab00a');
    const events = await tab.append(RACE, [{ type: 'team.upsert', data: { bib: 1, musher: 'Someone' } }]);
    expect(encodeMessages(events, config()).skipped).toHaveLength(1);
  });

  it('detects typing mistakes and messages for other races', async () => {
    const events = await sampleEvents();
    const [first] = encodeMessages(events, config()).messages;
    const typo = first!.replace(',I,FRG,7,', ',I,FRG,1,');
    expect(decodeMessages(typo, config()).errors[0]).toMatch(/checksum/);
    const other = { ...config(), id: 'another-race' };
    expect(decodeMessages(first!, other).errors[0]).toMatch(/for race/);
    expect(decodeMessages('nothing here', config())).toEqual({ events: [], errors: [], messages: 0 });
  });
});

describe('sync bundles', () => {
  it('round-trips and validates bundle files', async () => {
    const events = await sampleEvents();
    const bundle = createBundle(RACE, events, { node: 'tab00a', label: 'Frost Gap' }, T0);
    const { bundle: parsed, errors } = parseBundle(JSON.stringify(bundle));
    expect(errors).toEqual([]);
    expect(parsed.events).toEqual(events);
    expect(bundleFileName(RACE, T0)).toBe(`${RACE}-20270220T190000Z.trailclock.json`);
  });

  it('rejects files that are not bundles and reports bad events', () => {
    expect(() => parseBundle('nope')).toThrow(/not JSON/);
    expect(() => parseBundle('{"format":"x"}')).toThrow(/not a Trailclock bundle/);
    expect(() => parseBundle('{"format":"trailclock-bundle","version":2}')).toThrow(/version/);
    const { errors } = parseBundle(
      JSON.stringify({ format: 'trailclock-bundle', version: 1, race: RACE, events: [{}] }),
    );
    expect(errors).toHaveLength(1);
  });
});
