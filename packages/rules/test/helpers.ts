import type { CheckpointRecord, RaceConfig, RaceRules, TeamEntry } from '../src/index.js';

export const T0 = Date.UTC(2027, 2, 7, 18, 0, 0); // 2027-03-07 18:00Z
export const M = 60_000;
export const H = 60 * M;

export function race(rules: Partial<RaceRules> = {}, extra: Partial<RaceConfig> = {}): RaceConfig {
  return {
    id: 'test',
    name: 'Test 200',
    startAt: T0,
    checkpoints: [
      { id: 'start', code: 'STA', name: 'Start' },
      { id: 'alpha', code: 'ALP', name: 'Alpha', distanceFromPrev: 40 },
      { id: 'bravo', code: 'BRA', name: 'Bravo', distanceFromPrev: 50, tags: ['river'] },
      { id: 'charlie', code: 'CHA', name: 'Charlie', distanceFromPrev: 60, tags: ['river'] },
      { id: 'delta', code: 'DEL', name: 'Delta', distanceFromPrev: 30 },
      { id: 'finish', code: 'FIN', name: 'Finish', distanceFromPrev: 20 },
    ],
    rules: {
      units: 'mi',
      start: { mode: 'interval', intervalMinutes: 2 },
      rests: [],
      dogs: {},
      ...rules,
    },
    ...extra,
  };
}

export const teams = (n: number, extra: Partial<TeamEntry> = {}): TeamEntry[] =>
  Array.from({ length: n }, (_, i) => ({ bib: i + 1, musher: `Musher ${i + 1}`, ...extra }));

let seq = 0;
export function rec(
  bib: number,
  checkpointId: string,
  kind: 'in' | 'out',
  at: number,
  extra: Partial<CheckpointRecord> = {},
): CheckpointRecord {
  seq += 1;
  return { id: `r${seq}`, bib, checkpointId, kind, at, ...extra };
}

/** Sign a team in and out of a checkpoint. */
export function stop(
  bib: number,
  checkpointId: string,
  inAt: number,
  outAt: number | undefined,
  extra: { dogs?: number; dogsOut?: number; rest?: string; vet?: boolean } = {},
): CheckpointRecord[] {
  const out: CheckpointRecord[] = [
    rec(bib, checkpointId, 'in', inAt, { dogs: extra.dogs ?? 12, rest: extra.rest, vet: extra.vet }),
  ];
  if (outAt !== undefined) out.push(rec(bib, checkpointId, 'out', outAt, { dogs: extra.dogsOut ?? extra.dogs ?? 12 }));
  return out;
}
