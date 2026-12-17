import { midDistance300, type RaceConfig } from '@trailclock/rules';
import { EventStore, Replica } from '@trailclock/sync';
import { NodeSqliteDriver } from '@trailclock/sync/node';

export const RACE = 'boreal-ridge-300-test';
export const T0 = Date.UTC(2027, 1, 20, 19, 0, 0);

export function config(): RaceConfig {
  return midDistance300.create({ id: RACE, startAt: T0 });
}

/** A replica on a fresh in-memory SQLite database with a controllable clock. */
export async function device(node: string, label?: string, now: () => number = () => T0) {
  const store = new EventStore(new NodeSqliteDriver(), now);
  await store.init();
  return new Replica(store, node, label, now);
}

export function shuffle<T>(items: T[], seed: number): T[] {
  const out = items.slice();
  let s = seed;
  const rand = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
