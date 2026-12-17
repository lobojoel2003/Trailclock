import { describe, expect, it } from 'vitest';
import { evaluateRace, type RestRule } from '../src/index.js';
import { H, M, T0, race, rec, stop, teams } from './helpers.js';

const r24: RestRule = {
  id: 'r24',
  label: '24-hour stop',
  kind: 'single',
  minutes: 24 * 60,
  addStartDifferential: true,
};
const river8: RestRule = { id: 'river8', label: '8-hour river stop', kind: 'single', minutes: 480, at: ['#river'] };
const delta8: RestRule = { id: 'delta8', label: '8-hour stop at Delta', kind: 'single', minutes: 480, at: ['delta'] };

const codes = (ws: { code: string }[]) => ws.map((w) => w.code);

describe('positions and progress', () => {
  it('treats teams as started at their scheduled interval and computes differentials', () => {
    const ev = evaluateRace(race(), teams(3), [], { now: T0 + 10 * M });
    const byBib = new Map(ev.standings.map((t) => [t.bib, t]));
    expect(byBib.get(1)!.startAt).toBe(T0);
    expect(byBib.get(3)!.startAt).toBe(T0 + 4 * M);
    expect(byBib.get(1)!.differentialMs).toBe(4 * M);
    expect(byBib.get(2)!.differentialMs).toBe(2 * M);
    expect(byBib.get(3)!.differentialMs).toBe(0);
    expect(byBib.get(1)!.status).toBe('on-trail');
    expect(byBib.get(1)!.position).toMatchObject({ index: 0, phase: 'out', implicit: true });
    expect(ev.lastStartAt).toBe(T0 + 4 * M);
  });

  it('reports not-started teams before their start time', () => {
    const ev = evaluateRace(race(), teams(2), [], { now: T0 - H });
    expect(ev.counts['not-started']).toBe(2);
    expect(ev.standings.every((t) => t.rank === null)).toBe(true);
  });

  it('uses a logged start time over the schedule', () => {
    const records = [rec(1, 'start', 'out', T0 + 7 * M, { dogs: 12 })];
    const ev = evaluateRace(race(), teams(2), records, { now: T0 + H });
    const t1 = ev.standings.find((t) => t.bib === 1)!;
    expect(t1.startAt).toBe(T0 + 7 * M);
    expect(t1.startLogged).toBe(true);
    expect(t1.dogsStart).toBe(12);
  });

  it('computes leg run times, speeds and distance covered', () => {
    const records = [...stop(1, 'alpha', T0 + 4 * H, T0 + 6 * H), ...stop(1, 'bravo', T0 + 11 * H, undefined)];
    const ev = evaluateRace(race(), teams(1), records, { now: T0 + 12 * H });
    const t = ev.standings[0]!;
    expect(t.status).toBe('in-checkpoint');
    expect(t.visits[1]).toMatchObject({
      checkpointId: 'alpha',
      legMs: 4 * H,
      legDistance: 40,
      legSpeed: 10,
      stopMs: 2 * H,
    });
    expect(t.visits[2]).toMatchObject({ checkpointId: 'bravo', legMs: 5 * H, legSpeed: 10, stopMs: H });
    expect(t.distanceCovered).toBe(90);
    expect(t.movingSpeed).toBe(10);
    expect(t.nextCheckpointId).toBe('charlie');
  });

  it('finishes teams and computes race time without differential when rules do not compensate it', () => {
    const records = [rec(2, 'finish', 'in', T0 + 30 * H, { dogs: 10 })];
    const ev = evaluateRace(race(), teams(2), records, { now: T0 + 31 * H });
    const t2 = ev.standings[0]!;
    expect(t2.bib).toBe(2);
    expect(t2.status).toBe('finished');
    expect(t2.rank).toBe(1);
    expect(t2.elapsedMs).toBe(30 * H - 2 * M);
    expect(t2.raceTimeMs).toBe(30 * H - 2 * M);
  });
});

describe('mandatory rests', () => {
  it('times a declared 24-hour stop including the start differential', () => {
    const rules = { rests: [r24] };
    const records = stop(1, 'bravo', T0 + 10 * H, undefined, { rest: 'r24' });
    const ev = evaluateRace(race(rules), teams(3), records, { now: T0 + 20 * H });
    const t = ev.standings.find((x) => x.bib === 1)!;
    const rest = t.rests.find((r) => r.ruleId === 'r24')!;
    expect(rest.state).toBe('resting');
    expect(rest.requiredMs).toBe(24 * H + 4 * M);
    expect(rest.eligibleAt).toBe(T0 + 34 * H + 4 * M);
    expect(t.currentStop?.eligibleAt).toBe(T0 + 34 * H + 4 * M);
    expect(t.currentStop?.required.map((r) => r.ruleId)).toEqual(['r24']);
    expect(t.restOwedMs).toBe(14 * H + 4 * M);
  });

  it('warns when a team leaves before its declared rest ends, with make-up time', () => {
    const rules = { rests: [r24], shortRestMakeUpMultiplier: 2 };
    const records = stop(1, 'bravo', T0 + 10 * H, T0 + 33 * H + 50 * M, { rest: 'r24' });
    const ev = evaluateRace(race(rules), teams(3), records, { now: T0 + 40 * H });
    const t = ev.standings.find((x) => x.bib === 1)!;
    const rest = t.rests[0]!;
    expect(rest.state).toBe('short');
    expect(rest.shortByMs).toBe(14 * M);
    expect(rest.makeUpMs).toBe(28 * M);
    const w = ev.warnings.find((x) => x.code === 'REST_SHORT')!;
    expect(w.severity).toBe('violation');
    expect(w.message).toContain('14m before the declared 24-hour stop');
    expect(w.message).toContain('28m to make up');
  });

  it('credits an undeclared stop that was long enough', () => {
    const rules = { rests: [r24] };
    const records = [...stop(3, 'alpha', T0 + 5 * H, T0 + 30 * H), rec(3, 'bravo', 'in', T0 + 36 * H, { dogs: 12 })];
    const ev = evaluateRace(race(rules), teams(3), records, { now: T0 + 37 * H });
    const t = ev.standings.find((x) => x.bib === 3)!;
    expect(t.rests[0]).toMatchObject({ state: 'done', checkpointId: 'alpha', takenMs: 25 * H });
    expect(t.visits.find((v) => v.checkpointId === 'alpha')!.restRuleIds).toEqual(['r24']);
  });

  it('matches stops to rules so that one stop never satisfies two rules', () => {
    const rules = { rests: [river8, r24] };
    // A 25h stop at Bravo (river) and a 9h stop at Charlie (river): the 24 must go to Bravo.
    const records = [
      ...stop(3, 'bravo', T0 + 5 * H, T0 + 30 * H),
      ...stop(3, 'charlie', T0 + 36 * H, T0 + 45 * H),
      rec(3, 'delta', 'in', T0 + 50 * H, { dogs: 12 }),
    ];
    const ev = evaluateRace(race(rules), teams(3), records, { now: T0 + 51 * H });
    const t = ev.standings.find((x) => x.bib === 3)!;
    expect(t.rests.find((r) => r.ruleId === 'r24')).toMatchObject({ state: 'done', checkpointId: 'bravo' });
    expect(t.rests.find((r) => r.ruleId === 'river8')).toMatchObject({ state: 'done', checkpointId: 'charlie' });
  });

  it('treats the last eligible checkpoint as mandatory and flags a short stop there', () => {
    const rules = { rests: [delta8] };
    const resting = evaluateRace(race(rules), teams(1), stop(1, 'delta', T0 + 20 * H, undefined), {
      now: T0 + 22 * H,
    });
    const t = resting.standings[0]!;
    expect(t.currentStop?.required[0]).toMatchObject({
      ruleId: 'delta8',
      eligibleAt: T0 + 28 * H,
      mandatoryHere: true,
    });

    const left = evaluateRace(race(rules), teams(1), stop(1, 'delta', T0 + 20 * H, T0 + 27 * H), {
      now: T0 + 28 * H,
    });
    const rest = left.standings[0]!.rests[0]!;
    expect(rest).toMatchObject({ state: 'short', checkpointId: 'delta', shortByMs: H });
    expect(codes(left.warnings)).toContain('REST_MISSED');
  });

  it('offers optional rests as potential while eligible checkpoints remain ahead', () => {
    const rules = { rests: [river8] };
    const ev = evaluateRace(race(rules), teams(1), stop(1, 'bravo', T0 + 10 * H, undefined), { now: T0 + 11 * H });
    const cs = ev.standings[0]!.currentStop!;
    expect(cs.required).toEqual([]);
    expect(cs.potential[0]).toMatchObject({ ruleId: 'river8', eligibleAt: T0 + 18 * H });
    expect(cs.eligibleAt).toBeUndefined();
  });

  it('reports a missed rest when a team finishes without it', () => {
    const rules = { rests: [r24] };
    const records = [rec(1, 'finish', 'in', T0 + 40 * H, { dogs: 10 })];
    const ev = evaluateRace(race(rules), teams(1), records, { now: T0 + 41 * H });
    expect(ev.standings[0]!.rests[0]!.state).toBe('missed');
    expect(ev.warnings.find((w) => w.code === 'REST_MISSED')?.severity).toBe('violation');
  });

  it('adds up cumulative rest across stops that are long enough', () => {
    const total: RestRule = {
      id: 'total',
      label: '10 hours total',
      kind: 'cumulative',
      minutes: 600,
      minStopMinutes: 60,
    };
    const records = [
      ...stop(1, 'alpha', T0 + 4 * H, T0 + 8 * H),
      ...stop(1, 'bravo', T0 + 13 * H, T0 + 13 * H + 30 * M), // too short to count
      ...stop(1, 'charlie', T0 + 19 * H, undefined),
    ];
    const ev = evaluateRace(race({ rests: [total] }), teams(1), records, { now: T0 + 21 * H });
    const t = ev.standings[0]!;
    const rest = t.rests[0]!;
    expect(rest.state).toBe('resting');
    expect(rest.takenMs).toBe(6 * H);
    expect(rest.eligibleAt).toBe(T0 + 25 * H);
    expect(rest.remainingMs).toBe(4 * H);

    const finished = evaluateRace(
      race({ rests: [total] }),
      teams(1),
      [...records, rec(1, 'charlie', 'out', T0 + 22 * H), rec(1, 'finish', 'in', T0 + 30 * H, { dogs: 12 })],
      { now: T0 + 31 * H },
    );
    expect(finished.standings[0]!.rests[0]).toMatchObject({ state: 'short', shortByMs: 3 * H });
  });

  it('checks a minimum stop at every eligible checkpoint', () => {
    const each: RestRule = { id: 'each2', label: '2-hour minimum', kind: 'each', minutes: 120 };
    const records = [...stop(1, 'alpha', T0 + 4 * H, T0 + 5 * H), ...stop(1, 'bravo', T0 + 10 * H, undefined)];
    const ev = evaluateRace(race({ rests: [each] }), teams(1), records, { now: T0 + 11 * H });
    const t = ev.standings[0]!;
    expect(t.rests[0]!.state).toBe('short');
    expect(t.currentStop!.required[0]).toMatchObject({ ruleId: 'each2', eligibleAt: T0 + 12 * H });
    expect(ev.warnings.filter((w) => w.code === 'REST_SHORT')).toHaveLength(1);
  });

  it('flags declarations that are ineligible, duplicated or unknown', () => {
    const rules = { rests: [r24, delta8] };
    const records = [
      ...stop(1, 'alpha', T0 + 4 * H, T0 + 30 * H, { rest: 'r24' }),
      ...stop(1, 'bravo', T0 + 35 * H, T0 + 36 * H, { rest: 'r24' }),
      ...stop(1, 'charlie', T0 + 40 * H, T0 + 41 * H, { rest: 'delta8' }),
      ...stop(1, 'delta', T0 + 45 * H, undefined, { rest: 'nap' }),
    ];
    const ev = evaluateRace(race(rules), teams(1), records, { now: T0 + 46 * H });
    expect(codes(ev.warnings)).toEqual(expect.arrayContaining(['REST_DUPLICATE', 'REST_INELIGIBLE', 'REST_UNKNOWN']));
    expect(ev.standings[0]!.rests[0]!.state).toBe('done');
  });
});

describe('dogs, vets and sign-in rules', () => {
  it('checks dog counts at the start, on the trail and at the finish', () => {
    const rules = { dogs: { maxStart: 12, minStart: 10, minFinish: 6 } };
    const records = [
      rec(1, 'start', 'out', T0, { dogs: 13 }),
      ...stop(1, 'alpha', T0 + 4 * H, T0 + 6 * H, { dogs: 13, dogsOut: 11 }),
      ...stop(1, 'bravo', T0 + 10 * H, T0 + 12 * H, { dogs: 12 }),
      ...stop(1, 'charlie', T0 + 18 * H, T0 + 19 * H, { dogs: 10, dogsOut: 11 }),
      rec(1, 'delta', 'in', T0 + 22 * H),
      rec(1, 'finish', 'in', T0 + 26 * H, { dogs: 5 }),
    ];
    const ev = evaluateRace(race(rules), teams(1), records, { now: T0 + 27 * H });
    const c = codes(ev.warnings);
    expect(c).toContain('DOGS_START_LIMIT');
    expect(c.filter((x) => x === 'DOGS_ADDED')).toHaveLength(2); // 11 → 12 on trail, 10 → 11 at Charlie
    expect(c).toContain('DOGS_UNACCOUNTED'); // 12 out of Bravo, 10 in at Charlie
    expect(c).toContain('DOGS_NOT_DECLARED');
    expect(c).toContain('DOGS_FINISH_MIN');
    const t = ev.standings[0]!;
    expect(t.visits[1]!.dropped).toBe(2);
    expect(t.dogs).toBe(5);
    expect(t.dogsDropped).toBe(8);
  });

  it('requires a vet sign-off where configured', () => {
    const cfg = race({ vetCheckEverywhere: false });
    cfg.checkpoints[2]!.vetCheck = true;
    const records = [
      ...stop(1, 'alpha', T0 + 4 * H, T0 + 5 * H),
      ...stop(1, 'bravo', T0 + 10 * H, T0 + 11 * H),
      ...stop(2, 'bravo', T0 + 10 * H, T0 + 11 * H, { vet: true }),
    ];
    const ev = evaluateRace(cfg, teams(2), records, { now: T0 + 12 * H });
    const vet = ev.warnings.filter((w) => w.code === 'VET_NOT_SIGNED');
    expect(vet).toHaveLength(1);
    expect(vet[0]).toMatchObject({ bib: 1, checkpointId: 'bravo' });
  });

  it('flags missing checkpoints, sign-ins, sign-outs, duplicates and time order problems', () => {
    const records = [
      rec(1, 'alpha', 'in', T0 + 4 * H, { dogs: 12 }), // no sign-out
      rec(1, 'charlie', 'out', T0 + 20 * H, { dogs: 12 }), // no sign-in, skipped Bravo
      rec(1, 'delta', 'in', T0 + 25 * H, { dogs: 12 }),
      rec(1, 'delta', 'in', T0 + 25 * H + M, { dogs: 12 }), // duplicate
      rec(1, 'delta', 'out', T0 + 24 * H, { dogs: 12 }), // out before in
    ];
    const ev = evaluateRace(race(), teams(1), records, { now: T0 + 30 * H });
    expect(codes(ev.warnings)).toEqual(
      expect.arrayContaining([
        'MISSING_SIGN_OUT',
        'MISSING_SIGN_IN',
        'MISSING_CHECKPOINT',
        'DUPLICATE_RECORD',
        'TIME_ORDER',
      ]),
    );
    const dup = ev.warnings.find((w) => w.code === 'DUPLICATE_RECORD')!;
    expect(dup.recordIds).toHaveLength(2);
  });

  it('does not require sign-in at optional checkpoints', () => {
    const cfg = race();
    cfg.checkpoints[1]!.optional = true;
    const records = [rec(1, 'bravo', 'in', T0 + 9 * H, { dogs: 12 })];
    const ev = evaluateRace(cfg, teams(1), records, { now: T0 + 10 * H });
    expect(codes(ev.warnings)).not.toContain('MISSING_CHECKPOINT');
  });

  it('flags timestamps in the future', () => {
    const records = [rec(1, 'alpha', 'in', T0 + 10 * H, { dogs: 12 })];
    const ev = evaluateRace(race(), teams(1), records, { now: T0 + 9 * H });
    expect(codes(ev.warnings)).toContain('FUTURE_TIME');
  });

  it('reports records for unknown bibs and checkpoints', () => {
    const records = [rec(99, 'alpha', 'in', T0 + H), rec(1, 'nowhere', 'in', T0 + H)];
    const ev = evaluateRace(race(), teams(1), records, { now: T0 + 2 * H });
    expect(codes(ev.warnings)).toEqual(expect.arrayContaining(['UNKNOWN_TEAM', 'UNKNOWN_CHECKPOINT']));
  });
});

describe('standings', () => {
  it('ranks finishers by race time, then teams by trail position', () => {
    const rules = { rests: [r24] };
    const records = [
      // #1 started first (diff 4m); finishes 1 minute after #3 on the clock.
      ...stop(1, 'alpha', T0 + 5 * H, T0 + 30 * H + 4 * M),
      rec(1, 'finish', 'in', T0 + 50 * H + M, { dogs: 10 }),
      ...stop(3, 'alpha', T0 + 5 * H, T0 + 30 * H + 4 * M),
      rec(3, 'finish', 'in', T0 + 50 * H, { dogs: 10 }),
      // #2 is out of Delta; #4 is in Delta; #5 scratched.
      ...stop(2, 'delta', T0 + 40 * H, T0 + 45 * H),
      rec(4, 'delta', 'in', T0 + 39 * H, { dogs: 12 }),
    ];
    const roster = teams(5);
    roster[4] = { ...roster[4]!, status: 'scratched', statusAt: T0 + 5 * H };
    const ev = evaluateRace(race(rules), roster, records, { now: T0 + 51 * H });
    expect(ev.standings.map((t) => t.bib)).toEqual([3, 1, 2, 4, 5]);
    expect(ev.standings.map((t) => t.rank)).toEqual([1, 2, 3, 4, null]);
    const t1 = ev.standings[1]!;
    expect(t1.raceTimeMs).toBe(50 * H + M - 8 * M); // own start T0, differential 8 minutes (5 teams)
    expect(ev.standings[4]!.status).toBe('scratched');
  });

  it('sorts teams at the same checkpoint by owed rest in adjusted mode', () => {
    const rules = { rests: [r24] };
    const records = [
      // #1 arrives first but has not taken the 24 yet; #2 took it at Alpha.
      rec(1, 'charlie', 'in', T0 + 20 * H, { dogs: 12 }),
      ...stop(2, 'alpha', T0 + 4 * H, T0 + 28 * H + 2 * M),
      rec(2, 'charlie', 'in', T0 + 40 * H, { dogs: 12 }),
    ];
    const position = evaluateRace(race(rules), teams(2), records, { now: T0 + 41 * H });
    expect(position.standings.map((t) => t.bib)).toEqual([1, 2]);
    const adjusted = evaluateRace(race(rules), teams(2), records, { now: T0 + 41 * H, sort: 'adjusted' });
    expect(adjusted.standings.map((t) => t.bib)).toEqual([2, 1]);
    // #1 has sat 21h at Charlie: if it stays 3h 02m more, that stop covers the 24.
    expect(adjusted.standings[1]!.restOwedMs).toBe(3 * H + 2 * M);
    expect(adjusted.standings[1]!.currentStop!.potential[0]!.ruleId).toBe('r24');
  });

  it('ignores records logged after a team leaves the race', () => {
    const roster = teams(1, { status: 'withdrawn', statusAt: T0 + 10 * H, statusReason: 'Musher decision' });
    const records = [...stop(1, 'alpha', T0 + 4 * H, T0 + 6 * H), rec(1, 'bravo', 'in', T0 + 12 * H, { dogs: 12 })];
    const ev = evaluateRace(race(), roster, records, { now: T0 + 13 * H });
    const t = ev.standings[0]!;
    expect(t.status).toBe('withdrawn');
    expect(t.position?.checkpointId).toBe('alpha');
    expect(codes(ev.warnings)).toContain('RECORD_AFTER_EXIT');
  });

  it('is deterministic for the same input', () => {
    const records = [...stop(1, 'alpha', T0 + 4 * H, T0 + 6 * H), ...stop(2, 'alpha', T0 + 4 * H, T0 + 5 * H)];
    const a = evaluateRace(race(), teams(2), records, { now: T0 + 7 * H });
    const b = evaluateRace(race(), teams(2), [...records].reverse(), { now: T0 + 7 * H });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
