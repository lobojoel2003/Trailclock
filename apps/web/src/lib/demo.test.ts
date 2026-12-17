import { describe, expect, it } from 'vitest';
import { evaluateRace, validateRaceConfig } from '@trailclock/rules';
import { materialize, parseEvent } from '@trailclock/sync';
import { demoRace } from './demo';

describe('demo race', () => {
  it.each([0, 5, 11, 17, 23])('is a valid, lively mid-race snapshot (%ih later)', (hours) => {
    const now = Date.UTC(2027, 2, 9, 4, 17) + hours * 3_600_000;
    const { raceId, events } = demoRace(now);
    for (const e of events) expect('event' in parseEvent(e)).toBe(true);
    const state = materialize(raceId, events);
    expect(state.config).not.toBeNull();
    expect(validateRaceConfig(state.config!).filter((i) => i.severity === 'error')).toEqual([]);
    expect(state.teams).toHaveLength(14);

    const ev = evaluateRace(state.config!, state.teams, state.records, { now });
    expect(ev.counts.finished).toBeGreaterThan(0);
    expect(ev.counts['in-checkpoint']).toBeGreaterThan(0);
    expect(ev.counts['on-trail']).toBeGreaterThan(0);
    expect(ev.counts.scratched).toBe(1);
    // At least one team is serving a mandatory rest, so the rest board has a countdown to show.
    expect(ev.standings.some((t) => (t.currentStop?.eligibleAt ?? 0) > now)).toBe(true);
    const codes = new Set(ev.warnings.map((w) => w.code));
    for (const code of ['REST_SHORT', 'DOGS_UNACCOUNTED', 'VET_NOT_SIGNED', 'DUPLICATE_RECORD'])
      expect(codes).toContain(code);
    expect(events.every((e) => decodeHlcWall(e.hlc) <= now + 60_000)).toBe(true);
  });
});

function decodeHlcWall(hlc: string): number {
  return parseInt(hlc.slice(0, 9), 36);
}
