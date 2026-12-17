import { describe, expect, it } from 'vitest';
import { materialize, type TrailEvent } from '@trailclock/sync';
import { RACE, T0, config, device, shuffle } from './helpers.js';

async function scenario() {
  let t = T0;
  const clock = () => (t += 1000);
  const hq = await device('hq0001', 'Race HQ', clock);
  const a = await device('tab00a', 'Frost Gap 1', clock);
  const b = await device('tab00b', 'Frost Gap 2', clock);
  const { id: _id, ...cfg } = config();
  const events: TrailEvent[] = [];
  events.push(...(await hq.append(RACE, [{ type: 'race.config', data: cfg }])));
  events.push(
    ...(await hq.append(RACE, [
      { type: 'team.upsert', data: { bib: 1, musher: 'Ada Lind' } },
      { type: 'team.upsert', data: { bib: 2, musher: 'Bo Kerr', rookie: true } },
      { type: 'team.upsert', data: { bib: 3, musher: 'Cy Moss' } },
    ])),
  );
  for (const e of events) {
    await a.merge([e]);
    await b.merge([e]);
  }
  // Both tablets work offline.
  const [inA] = await a.append(RACE, [
    { type: 'record.add', data: { bib: 1, checkpointId: 'frost-gap', kind: 'in', at: T0 + 9e6, dogs: 12 } },
  ]);
  const [inB] = await b.append(RACE, [
    { type: 'record.add', data: { bib: 2, checkpointId: 'frost-gap', kind: 'in', at: T0 + 9.5e6, dogs: 11 } },
  ]);
  events.push(inA!, inB!);
  // Concurrent edits of the same record: different fields both survive, same field → later HLC wins.
  events.push(...(await a.append(RACE, [{ type: 'record.amend', data: { target: inA!.id, patch: { dogs: 11 } } }])));
  await b.merge([inA!]);
  events.push(
    ...(await b.append(RACE, [
      { type: 'record.amend', data: { target: inA!.id, patch: { dogs: 10, vet: true } } },
      { type: 'record.void', data: { target: inB!.id, voided: true, reason: 'Wrong bib' } },
      {
        type: 'team.upsert',
        data: { bib: 3, status: 'scratched', statusAt: T0 + 8e6, statusReason: 'Musher decision' },
      },
      { type: 'team.remove', data: { bib: 2 } },
    ])),
  );
  events.push(...(await hq.append(RACE, [{ type: 'race.config', data: { name: 'Boreal Ridge 300 (2027)' } }])));
  return { events, inA: inA!, inB: inB! };
}

describe('materialize', () => {
  it('folds config, roster and records', async () => {
    const { events, inA, inB } = await scenario();
    const state = materialize(RACE, events);
    expect(state.config?.name).toBe('Boreal Ridge 300 (2027)');
    expect(state.config?.checkpoints).toHaveLength(7);
    expect(state.teams.map((t) => t.bib)).toEqual([1, 3]);
    expect(state.teams[1]).toMatchObject({ status: 'scratched', statusReason: 'Musher decision' });
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({ id: inA.id, dogs: 10, vet: true, by: 'Frost Gap 1' });
    expect(state.voided.map((r) => r.id)).toEqual([inB.id]);
    expect(state.history.get(inA.id)!.map((h) => h.type)).toEqual(['record.add', 'record.amend', 'record.amend']);
    expect(state.history.get(inB.id)!.at(-1)!.summary).toBe('Voided: Wrong bib');
  });

  it('converges to the same state whatever order events arrive in', async () => {
    const { events } = await scenario();
    const reference = JSON.stringify({ ...materialize(RACE, events), history: undefined });
    for (let seed = 1; seed <= 25; seed++) {
      const state = materialize(RACE, shuffle(events, seed));
      expect(JSON.stringify({ ...state, history: undefined })).toBe(reference);
    }
  });

  it('ignores other races, unknown targets and duplicate adds', async () => {
    const { events } = await scenario();
    const other = { ...events[0]!, race: 'other-race' } as TrailEvent;
    const orphan = {
      ...events.find((e) => e.type === 'record.amend')!,
      data: { target: 'zzzz.9', patch: { dogs: 1 } },
    } as TrailEvent;
    const state = materialize(RACE, [...events, other, orphan, ...events]);
    expect(state.records).toHaveLength(1);
    expect(state.config).not.toBeNull();
  });

  it('keeps an incomplete config as a draft', () => {
    const state = materialize(RACE, [
      {
        id: 'n00001.1',
        race: RACE,
        node: 'n00001',
        seq: 1,
        hlc: '00000000a-0000-n00001',
        type: 'race.config',
        data: { name: 'Draft' },
      },
    ]);
    expect(state.config).toBeNull();
    expect(state.draft).toEqual({ id: RACE, name: 'Draft' });
  });
});
