import { parseEvent, RACE_RE, type TrailEvent } from './events.js';

/**
 * A sync bundle: a file of events carried by hand (USB stick, email, a bush
 * plane) between devices that never share a network.
 */
export interface SyncBundle {
  format: 'trailclock-bundle';
  version: 1;
  race: string;
  exportedAt: number;
  from?: { node: string; label?: string };
  events: TrailEvent[];
}

export function createBundle(
  race: string,
  events: TrailEvent[],
  from?: SyncBundle['from'],
  now: number = Date.now(),
): SyncBundle {
  return { format: 'trailclock-bundle', version: 1, race, exportedAt: now, from, events };
}

export function bundleFileName(race: string, now: number = Date.now()): string {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return `${race}-${stamp}.trailclock.json`;
}

/** Parse and validate a bundle file's text. Invalid events are reported, not imported. */
export function parseBundle(text: string): { bundle: SyncBundle; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Trailclock bundle (not JSON).');
  }
  const obj = raw as Partial<SyncBundle>;
  if (obj?.format !== 'trailclock-bundle') throw new Error('This file is not a Trailclock bundle.');
  if (obj.version !== 1) throw new Error(`Unsupported bundle version ${String(obj.version)}.`);
  if (typeof obj.race !== 'string' || !RACE_RE.test(obj.race)) throw new Error('The bundle has no valid race id.');
  if (!Array.isArray(obj.events)) throw new Error('The bundle has no events.');
  const events: TrailEvent[] = [];
  const errors: string[] = [];
  obj.events.forEach((e, i) => {
    const parsed = parseEvent(e);
    if ('error' in parsed) errors.push(`Event ${i + 1}: ${parsed.error}`);
    else if (parsed.event.race !== obj.race) errors.push(`Event ${i + 1}: belongs to another race`);
    else events.push(parsed.event);
  });
  return {
    bundle: {
      format: 'trailclock-bundle',
      version: 1,
      race: obj.race,
      exportedAt: typeof obj.exportedAt === 'number' ? obj.exportedAt : 0,
      from: obj.from,
      events,
    },
    errors,
  };
}
