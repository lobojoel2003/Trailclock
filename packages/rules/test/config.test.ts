import { describe, expect, it } from 'vitest';
import {
  courseLength,
  declarableRests,
  formatClock,
  formatDuration,
  formatSpeed,
  getPreset,
  parseDuration,
  presets,
  scheduledStarts,
  slugify,
  suggestCode,
  validateRaceConfig,
  validateTeams,
} from '../src/index.js';
import { H, M, T0, race, teams } from './helpers.js';

describe('validateRaceConfig', () => {
  it('accepts a valid race', () => {
    expect(validateRaceConfig(race())).toEqual([]);
  });

  it.each(presets.map((p) => [p.id, p] as const))('accepts the %s preset', (_, preset) => {
    const cfg = preset.create({ id: 'x', startAt: T0 });
    expect(validateRaceConfig(cfg).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('reports structural problems', () => {
    const cfg = race({
      start: { mode: 'interval', intervalMinutes: 0 },
      rests: [
        { id: 'a', label: 'A', kind: 'single', minutes: 0, at: ['finish', 'nowhere', '#nothing'] },
        { id: 'a', label: '', kind: 'single', minutes: 10 },
      ],
      dogs: { minStart: 12, maxStart: 10 },
    });
    cfg.checkpoints[2] = { ...cfg.checkpoints[2]!, id: 'Bad Id', code: 'ALP' };
    const paths = validateRaceConfig(cfg).map((i) => `${i.severity}:${i.path}`);
    expect(paths).toEqual(
      expect.arrayContaining([
        'error:checkpoints[2].id',
        'error:checkpoints[2].code',
        'error:rules.start.intervalMinutes',
        'error:rules.rests[0].minutes',
        'error:rules.rests[0].at',
        'warning:rules.rests[0].at',
        'error:rules.rests[1].id',
        'error:rules.rests[1].label',
        'error:rules.dogs',
      ]),
    );
  });

  it('validates rosters', () => {
    const issues = validateTeams([
      { bib: 1, musher: 'A' },
      { bib: 1, musher: '' },
      { bib: 1.5, musher: 'C' },
    ]);
    expect(issues.map((i) => i.path)).toEqual(['teams[1].bib', 'teams[1].musher', 'teams[2].bib']);
  });
});

describe('helpers', () => {
  it('slugifies names and suggests unique codes', () => {
    expect(slugify('White Mountain')).toBe('white-mountain');
    expect(slugify('  Élim!! ')).toBe('elim');
    expect(suggestCode('White Mountain')).toBe('WM');
    expect(suggestCode('Takotna')).toBe('TAK');
    expect(suggestCode('Takotna', ['TAK'])).toBe('TKO');
    expect(suggestCode('Takotna', ['TAK', 'TKO', 'TAKO'])).toBe('TA1');
  });

  it('schedules interval and mass starts by start position', () => {
    const roster = teams(3);
    roster[0]!.startPosition = 3;
    const interval = scheduledStarts(race(), roster);
    // Implicit positions: #2 → 2, #3 → 3. Explicit #1 → 3 wins the tie with #3.
    expect(interval.get(2)).toBe(T0);
    expect(interval.get(1)).toBe(T0 + 2 * M);
    expect(interval.get(3)).toBe(T0 + 4 * M);
    const mass = scheduledStarts(race({ start: { mode: 'mass', intervalMinutes: 0 } }), roster);
    expect(new Set(mass.values())).toEqual(new Set([T0]));
  });

  it('lists rests that can be declared at a checkpoint', () => {
    const cfg = getPreset('iditarod-style')!.create({ id: 'x', startAt: T0 });
    expect(declarableRests(cfg, 'grayling').map((r) => r.id)).toEqual(['rest-24', 'yukon-8']);
    expect(declarableRests(cfg, 'white-mountain').map((r) => r.id)).toEqual(['rest-24', 'white-mountain-8']);
    expect(declarableRests(cfg, 'willow')).toEqual([]);
    expect(courseLength(cfg.checkpoints)).toBeGreaterThan(900);
  });
});

describe('formatting', () => {
  it('formats durations and clocks', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(45 * M)).toBe('45m');
    expect(formatDuration(26 * H + 5 * M)).toBe('26h 05m');
    expect(formatDuration(50 * H + 10 * M, { days: true })).toBe('2d 02h 10m');
    expect(formatDuration(-14 * M)).toBe('−14m');
    expect(formatClock(7 * H + 59 * M + 3000)).toBe('7:59:03');
    expect(formatClock(-61_000)).toBe('−0:01:01');
    expect(formatSpeed(8.44, 'mi')).toBe('8.4 mph');
    expect(formatSpeed(undefined, 'km')).toBe('—');
  });

  it('parses durations', () => {
    expect(parseDuration('24h')).toBe(24 * H);
    expect(parseDuration('8h 30m')).toBe(8 * H + 30 * M);
    expect(parseDuration('1d 2h')).toBe(26 * H);
    expect(parseDuration('90')).toBe(90 * M);
    expect(parseDuration('1:30')).toBe(H + 30 * M);
    expect(parseDuration('soon')).toBeUndefined();
    expect(parseDuration('8h later')).toBeUndefined();
  });
});
