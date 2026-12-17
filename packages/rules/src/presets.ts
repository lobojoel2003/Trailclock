import type { CheckpointDef, RaceConfig, RaceRules } from './types.js';

export interface RacePreset {
  id: string;
  name: string;
  description: string;
  /** Build a race configuration from this preset. */
  create(input: { id: string; startAt: number; name?: string }): RaceConfig;
}

const cp = (
  id: string,
  code: string,
  name: string,
  distanceFromPrev?: number,
  extra: Partial<CheckpointDef> = {},
): CheckpointDef => ({ id, code, name, distanceFromPrev, ...extra });

/**
 * Iditarod-style 1,000-mile race on the southern (odd-year) route.
 *
 * Rests follow the 2027 rule summary: one 24-hour stop plus the start
 * differential at any checkpoint, one 8-hour stop on the Yukon River and one
 * 8-hour stop at White Mountain. Distances are approximate. Officials must
 * check checkpoints, distances and limits against the current official rules.
 */
export const iditarodStyle: RacePreset = {
  id: 'iditarod-style',
  name: 'Iditarod-style 1,000 miles',
  description:
    '24-hour stop plus start differential, an 8-hour stop on the Yukon and an 8-hour stop at White Mountain. 2-minute interval start. Southern route; distances approximate.',
  create: ({ id, startAt, name }) => ({
    id,
    name: name ?? 'Iditarod-style 1,000',
    startAt,
    timezone: 'America/Anchorage',
    notes:
      'Preset based on a summary of the 2027 Iditarod rules. Verify checkpoints, distances, rest locations and dog limits against the official rulebook before race day.',
    checkpoints: [
      cp('willow', 'WIL', 'Willow (start)'),
      cp('yentna', 'YEN', 'Yentna', 42),
      cp('skwentna', 'SKW', 'Skwentna', 30),
      cp('finger-lake', 'FIN', 'Finger Lake', 40),
      cp('rainy-pass', 'RAI', 'Rainy Pass', 30),
      cp('rohn', 'ROH', 'Rohn', 35),
      cp('nikolai', 'NIK', 'Nikolai', 75),
      cp('mcgrath', 'MCG', 'McGrath', 48),
      cp('takotna', 'TAK', 'Takotna', 18),
      cp('ophir', 'OPH', 'Ophir', 25),
      cp('iditarod', 'IDI', 'Iditarod', 80),
      cp('shageluk', 'SHA', 'Shageluk', 55),
      cp('anvik', 'ANV', 'Anvik', 25, { tags: ['yukon'] }),
      cp('grayling', 'GRA', 'Grayling', 18, { tags: ['yukon'] }),
      cp('eagle-island', 'EAG', 'Eagle Island', 62, { tags: ['yukon'] }),
      cp('kaltag', 'KAL', 'Kaltag', 60, { tags: ['yukon'] }),
      cp('unalakleet', 'UNK', 'Unalakleet', 85),
      cp('shaktoolik', 'SHK', 'Shaktoolik', 40),
      cp('koyuk', 'KOY', 'Koyuk', 50),
      cp('elim', 'ELI', 'Elim', 48),
      cp('white-mountain', 'WMT', 'White Mountain', 46),
      cp('safety', 'SAF', 'Safety', 55),
      cp('nome', 'NOM', 'Nome (finish)', 22),
    ],
    rules: {
      units: 'mi',
      start: { mode: 'interval', intervalMinutes: 2 },
      vetCheckEverywhere: true,
      rests: [
        {
          id: 'rest-24',
          label: '24-hour stop',
          kind: 'single',
          minutes: 24 * 60,
          addStartDifferential: true,
        },
        { id: 'yukon-8', label: '8-hour stop on the Yukon', kind: 'single', minutes: 8 * 60, at: ['#yukon'] },
        {
          id: 'white-mountain-8',
          label: '8-hour stop at White Mountain',
          kind: 'single',
          minutes: 8 * 60,
          at: ['white-mountain'],
        },
      ],
      dogs: { maxStart: 14, minStart: 12, minFinish: 5 },
    },
  }),
};

/**
 * A typical mid-distance race: 300 miles, a 6-hour stop at the halfway
 * checkpoint plus the start differential, and 16 hours of rest in total.
 */
export const midDistance300: RacePreset = {
  id: 'mid-distance-300',
  name: 'Mid-distance 300',
  description:
    '6-hour halfway stop plus start differential and 16 hours of rest in total (stops of 1 hour or more). 2-minute interval start, 12 dogs maximum, 6 at the finish.',
  create: ({ id, startAt, name }) => ({
    id,
    name: name ?? 'Boreal Ridge 300',
    startAt,
    timezone: 'America/Anchorage',
    checkpoints: [
      cp('start', 'STA', 'Spruce Hollow (start)'),
      cp('caribou-flats', 'CAR', 'Caribou Flats', 48),
      cp('raven-lake', 'RAV', 'Raven Lake', 52),
      cp('frost-gap', 'FRG', 'Frost Gap', 46, { tags: ['halfway'] }),
      cp('tamarack-bend', 'TAM', 'Tamarack Bend', 54),
      cp('lynx-creek', 'LYN', 'Lynx Creek', 50),
      cp('finish', 'FIN', 'Aurora Landing (finish)', 50),
    ],
    rules: {
      units: 'mi',
      start: { mode: 'interval', intervalMinutes: 2 },
      vetCheckEverywhere: true,
      shortRestMakeUpMultiplier: 2,
      rests: [
        {
          id: 'halfway-6',
          label: '6-hour stop at Frost Gap',
          kind: 'single',
          minutes: 6 * 60,
          at: ['#halfway'],
          addStartDifferential: true,
        },
        {
          id: 'total-16',
          label: '16 hours of total rest',
          kind: 'cumulative',
          minutes: 16 * 60,
          minStopMinutes: 60,
        },
      ],
      dogs: { maxStart: 12, minStart: 8, minFinish: 6 },
    },
  }),
};

/** A junior race: mass start, a 4-hour minimum at every checkpoint and a 10-hour layover. */
export const junior150: RacePreset = {
  id: 'junior-150',
  name: 'Junior 150',
  description:
    'Mass start, at least 4 hours at every checkpoint and a 10-hour layover at the turnaround. 10 dogs maximum, 5 at the finish.',
  create: ({ id, startAt, name }) => ({
    id,
    name: name ?? 'Junior 150',
    startAt,
    checkpoints: [
      cp('start', 'STA', 'Start'),
      cp('checkpoint-1', 'CP1', 'Checkpoint 1', 38),
      cp('turnaround', 'TRN', 'Turnaround', 37, { tags: ['turnaround'] }),
      cp('checkpoint-3', 'CP3', 'Checkpoint 3', 37),
      cp('finish', 'FIN', 'Finish', 38),
    ],
    rules: {
      units: 'mi',
      start: { mode: 'mass', intervalMinutes: 0 },
      vetCheckEverywhere: true,
      rests: [
        { id: 'each-4', label: '4-hour minimum at each checkpoint', kind: 'each', minutes: 4 * 60 },
        {
          id: 'layover-10',
          label: '10-hour layover at the turnaround',
          kind: 'single',
          minutes: 10 * 60,
          at: ['#turnaround'],
        },
      ],
      dogs: { maxStart: 10, minFinish: 5 },
    },
  }),
};

/** A blank course: start, finish and no mandatory rests. */
export const blank: RacePreset = {
  id: 'blank',
  name: 'Blank race',
  description: 'Start and finish only. Add checkpoints and rest rules yourself.',
  create: ({ id, startAt, name }) => ({
    id,
    name: name ?? 'New race',
    startAt,
    checkpoints: [cp('start', 'STA', 'Start'), cp('finish', 'FIN', 'Finish')],
    rules: defaultRules(),
  }),
};

export function defaultRules(): RaceRules {
  return {
    units: 'mi',
    start: { mode: 'interval', intervalMinutes: 2 },
    rests: [],
    dogs: {},
  };
}

export const presets: RacePreset[] = [midDistance300, iditarodStyle, junior150, blank];

export function getPreset(id: string): RacePreset | undefined {
  return presets.find((p) => p.id === id);
}
