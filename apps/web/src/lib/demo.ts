import { HOUR, MINUTE, midDistance300, type RaceConfig } from '@trailclock/rules';
import { encodeHlc, eventId, newRaceId, type EventInput, type TrailEvent } from '@trailclock/sync';

/** Fictional mushers for the demo race. Any resemblance to real people is coincidental. */
const MUSHERS: { name: string; rookie?: boolean; kennel: string; hometown: string }[] = [
  { name: 'Ada Lindqvist', kennel: 'Northwind Kennel', hometown: 'Two Rivers' },
  { name: 'Bo Kerrigan', kennel: 'Tamarack Dogs', hometown: 'Cantwell' },
  { name: 'Celeste Moreau', kennel: 'Aurora Ridge', hometown: 'Whitehorse' },
  { name: 'Dmitri Volkov', kennel: 'Ice Fog Kennel', hometown: 'Nenana' },
  { name: 'Eira Tanaka-Hale', rookie: true, kennel: 'Spruce Hen Racing', hometown: 'Talkeetna' },
  { name: 'Finn Aldous', kennel: 'Black Spruce Kennel', hometown: 'Salcha' },
  { name: 'Greta Sundberg', rookie: true, kennel: 'Willow Run', hometown: 'Kiruna' },
  { name: 'Hollis Redcloud', kennel: 'Raven Song Dogs', hometown: 'Bethel' },
  { name: 'Ines Barrow', rookie: true, kennel: 'Frostline Kennel', hometown: 'Ely' },
  { name: 'Jory Whitlock', kennel: 'High Country Huskies', hometown: 'Kasilof' },
  { name: 'Kaya Nilsson', kennel: 'Polar Night Kennel', hometown: 'Tromsø' },
  { name: 'Lars Ødegaard', kennel: 'Fjellhund', hometown: 'Røros' },
  { name: 'Maren Quill', rookie: true, kennel: 'Lantern Kennel', hometown: 'Dawson' },
  { name: 'Nils Strand', kennel: 'Snowshoe Ridge', hometown: 'Healy' },
];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (ms: number) => Math.round(ms / 1000) * 1000;

/** Bibs that stay put rather than head out, so the rest board always has teams on it. */
const LONG_RESTERS = new Set([2, 6, 8, 12, 14]);

/** How far into the race the demo snapshot is taken. */
export const DEMO_HOURS_IN = 55;

/**
 * Build a believable mid-race snapshot of a 300-mile race: some teams
 * finished, some resting, some on the trail, one scratched, and a handful of
 * rule problems for officials to look at.
 */
export function demoRace(
  now: number = Date.now(),
  hoursIn: number = DEMO_HOURS_IN,
): { raceId: string; events: TrailEvent[] } {
  // Start a whole minute back so the snapshot looks the same whenever it is loaded.
  const startAt = Math.floor((now - hoursIn * HOUR) / MINUTE) * MINUTE;
  const raceId = newRaceId('Boreal Ridge 300 demo');
  const config: RaceConfig = midDistance300.create({ id: raceId, startAt, name: 'Boreal Ridge 300 (demo)' });
  config.notes = 'Demo race with fictional mushers. Times move with the clock: reload the demo to start fresh.';
  const cps = config.checkpoints;
  const events: TrailEvent[] = [];
  const seqs = new Map<string, number>();
  const lastWall = new Map<string, { wall: number; counter: number }>();

  const emit = (node: string, by: string, wall: number, input: EventInput) => {
    const seq = (seqs.get(node) ?? 0) + 1;
    seqs.set(node, seq);
    const prev = lastWall.get(node);
    const stamp = prev && prev.wall >= wall ? { wall: prev.wall, counter: prev.counter + 1 } : { wall, counter: 0 };
    lastWall.set(node, stamp);
    events.push({
      id: eventId(node, seq),
      race: raceId,
      node,
      seq,
      hlc: encodeHlc({ ...stamp, node }),
      by,
      ...input,
    } as TrailEvent);
  };

  const hq = 'demohq';
  const setupAt = startAt - 5 * 24 * HOUR;
  const { id: _id, ...cfg } = config;
  emit(hq, 'Race HQ', setupAt, { type: 'race.config', data: cfg });
  MUSHERS.forEach((m, i) => {
    emit(hq, 'Race HQ', setupAt + (i + 1) * MINUTE, {
      type: 'team.upsert',
      data: {
        bib: i + 2,
        musher: m.name,
        kennel: m.kennel,
        hometown: m.hometown,
        dogsAtStart: 12,
        ...(m.rookie ? { rookie: true } : {}),
      },
    });
  });

  const tablet = (index: number) => `dm${cps[index]!.code.toLowerCase()}`;
  const tabletName = (index: number) => `${cps[index]!.name.replace(/ \((start|finish)\)$/, '')} tablet`;
  const lastStart = startAt + (MUSHERS.length - 1) * 2 * MINUTE;

  MUSHERS.forEach((_m, i) => {
    const bib = i + 2;
    const r = rng(bib * 7919);
    const speed = 5.9 + ((i * 7) % MUSHERS.length) * 0.42 + r() * 0.4; // 5.9 – 11.8 mph
    const ownStart = startAt + i * 2 * MINUTE;
    const diff = lastStart - ownStart;
    let dogs = r() < 0.2 ? 11 : 12;
    let depart = ownStart;
    let restTotal = 0;
    emit(tablet(0), tabletName(0), ownStart + 20_000, {
      type: 'record.add',
      data: { bib, checkpointId: cps[0]!.id, kind: 'out', at: ownStart, dogs, vet: true },
    });

    for (let idx = 1; idx < cps.length; idx++) {
      const cp = cps[idx]!;
      const legHours = cp.distanceFromPrev! / (speed * (0.9 + r() * 0.18));
      const arrive = round(depart + legHours * HOUR);
      if (arrive > now) return;
      let dogsIn = dogs;
      // A dog count that does not add up (for the warnings demo).
      if (bib === 7 && cp.id === 'tamarack-bend') dogsIn -= 1;
      const scratched = bib === 13 && cp.id === 'raven-lake';
      const isFinish = idx === cps.length - 1;
      const rest = cp.id === 'frost-gap' ? 'halfway-6' : undefined;
      emit(tablet(idx), tabletName(idx), arrive + 15_000, {
        type: 'record.add',
        data: { bib, checkpointId: cp.id, kind: 'in', at: arrive, dogs: dogsIn, ...(rest ? { rest } : {}) },
      });
      if (bib === 4 && cp.id === 'caribou-flats') {
        // Two tablets logged the same arrival.
        emit('dmcar2', 'Caribou Flats tablet 2', arrive + 75_000, {
          type: 'record.add',
          data: { bib, checkpointId: cp.id, kind: 'in', at: arrive + 60_000, dogs: dogsIn },
        });
      }
      if (isFinish) return;
      if (scratched) {
        emit(hq, 'Race HQ', arrive + 3 * HOUR, {
          type: 'team.upsert',
          data: {
            bib,
            status: 'scratched',
            statusAt: arrive + 3 * HOUR,
            statusReason: 'Musher decision in the interest of the team',
          },
        });
        return;
      }

      let stop: number;
      if (cp.id === 'frost-gap') {
        stop = 6 * HOUR + diff + r() * 50 * MINUTE;
        if (bib === 10) stop = 6 * HOUR + diff - 17 * MINUTE; // left early
      } else if (cp.id === 'lynx-creek') {
        stop = Math.max(1.5 * HOUR + r() * HOUR, 16 * HOUR - restTotal + 10 * MINUTE + r() * 30 * MINUTE);
      } else {
        stop = 1.5 * HOUR + r() * 2.2 * HOUR;
      }
      const leave = round(arrive + stop);
      if (leave > now) return;
      // A few teams take a longer break: keep them in the checkpoint if they would just have left.
      const next = cps[idx + 1]!;
      const nextArrive = leave + (next.distanceFromPrev! / speed) * HOUR;
      if (LONG_RESTERS.has(bib) && nextArrive > now && idx < cps.length - 2) return;
      restTotal += stop;
      const drop = r() < 0.28 ? 1 : 0;
      dogs = dogsIn - drop;
      const vet = !(bib === 9 && cp.id === 'raven-lake');
      emit(tablet(idx), tabletName(idx), leave + 15_000, {
        type: 'record.add',
        data: {
          bib,
          checkpointId: cp.id,
          kind: 'out',
          at: leave,
          dogs,
          vet,
          ...(drop
            ? { note: `Dropped 1 dog: ${['sore wrist', 'tired', 'off food', 'shoulder'][Math.floor(r() * 4)]}` }
            : {}),
        },
      });
      depart = leave;
    }
  });

  return { raceId, events };
}
