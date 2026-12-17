import type { CheckpointRecord, RaceConfig, TeamEntry } from '@trailclock/rules';
import { isHlc } from './hlc.js';

/** Patch applied to a race's configuration; later patches win key by key. */
export type RaceConfigPatch = Partial<Omit<RaceConfig, 'id'>>;

/** Patch applied to one team; `null` clears a field. */
export type TeamPatch = { bib: number } & {
  [K in Exclude<keyof TeamEntry, 'bib'>]?: TeamEntry[K] | null;
};

export type RecordData = Omit<CheckpointRecord, 'id' | 'by'>;

export type RecordPatch = {
  [K in 'bib' | 'checkpointId' | 'kind' | 'at' | 'dogs' | 'vet' | 'rest' | 'note']?: CheckpointRecord[K] | null;
};

interface Envelope<T extends string, D> {
  /** `node.seq`, unique within a race. */
  id: string;
  race: string;
  node: string;
  /** Per-device, per-race sequence number starting at 1. */
  seq: number;
  /** Hybrid logical clock timestamp. */
  hlc: string;
  type: T;
  data: D;
  /** Device label or person who made the entry. */
  by?: string;
}

export type RaceConfigEvent = Envelope<'race.config', RaceConfigPatch>;
export type TeamUpsertEvent = Envelope<'team.upsert', TeamPatch>;
export type TeamRemoveEvent = Envelope<'team.remove', { bib: number }>;
export type RecordAddEvent = Envelope<'record.add', RecordData>;
export type RecordAmendEvent = Envelope<'record.amend', { target: string; patch: RecordPatch }>;
export type RecordVoidEvent = Envelope<'record.void', { target: string; voided: boolean; reason?: string }>;

export type TrailEvent =
  RaceConfigEvent | TeamUpsertEvent | TeamRemoveEvent | RecordAddEvent | RecordAmendEvent | RecordVoidEvent;

export type TrailEventType = TrailEvent['type'];

export type EventInput = Pick<TrailEvent, 'type' | 'data'>;

/** Per-node highest contiguous sequence number held for a race. */
export type Vector = Record<string, number>;

export const EVENT_TYPES: readonly TrailEventType[] = [
  'race.config',
  'team.upsert',
  'team.remove',
  'record.add',
  'record.amend',
  'record.void',
];

export const NODE_RE = /^[0-9a-z]{4,16}$/;
export const RACE_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const RECORD_ID_RE = /^[0-9a-z]{4,16}\.\d{1,9}$/;

export function eventId(node: string, seq: number): string {
  return `${node}.${seq}`;
}

/** Random device id: 6 base-36 characters. */
export function randomNodeId(random: () => number = Math.random): string {
  let out = '';
  while (out.length < 6) out += Math.floor(random() * 36).toString(36);
  return out;
}

/** A short random race id derived from its name, e.g. `"boreal-ridge-300-k3f9"`. */
export function newRaceId(name: string, random: () => number = Math.random): string {
  const slug =
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30)
      .replace(/-+$/g, '') || 'race';
  let suffix = '';
  while (suffix.length < 4) suffix += Math.floor(random() * 36).toString(36);
  return `${slug}-${suffix}`;
}

const MAX_TEXT = 2_000;
const MAX_JSON = 64_000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isStr = (v: unknown, max = MAX_TEXT): v is string => typeof v === 'string' && v.length <= max;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 8.64e15;
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || v === null || check(v);

function checkRecordFields(d: Record<string, unknown>, partial: boolean): string | undefined {
  const need = (k: string) => !partial && d[k] === undefined;
  if (need('bib') || !optional(d.bib, (x) => isInt(x, 0, 9999))) return 'bib';
  if (need('checkpointId') || !optional(d.checkpointId, (x) => isStr(x, 64))) return 'checkpointId';
  if (need('kind') || !optional(d.kind, (x) => x === 'in' || x === 'out')) return 'kind';
  if (need('at') || !optional(d.at, isTime)) return 'at';
  if (!optional(d.dogs, (x) => isInt(x, 0, 64))) return 'dogs';
  if (!optional(d.vet, (x) => typeof x === 'boolean')) return 'vet';
  if (!optional(d.rest, (x) => isStr(x, 64))) return 'rest';
  if (!optional(d.note, (x) => isStr(x))) return 'note';
  return undefined;
}

/**
 * Check that an untrusted value is a well-formed event. Returns the event or
 * an error message. Used by the hub and when importing bundles or messages.
 */
export function parseEvent(value: unknown): { event: TrailEvent } | { error: string } {
  if (!isObj(value)) return { error: 'event must be an object' };
  const { id, race, node, seq, hlc, type, data, by } = value;
  if (!isStr(race, 48) || !RACE_RE.test(race)) return { error: 'invalid race' };
  if (!isStr(node, 16) || !NODE_RE.test(node)) return { error: 'invalid node' };
  if (!isInt(seq, 1, 999_999_999)) return { error: 'invalid seq' };
  if (id !== eventId(node, seq)) return { error: 'id must be node.seq' };
  if (!isHlc(hlc) || !hlc.endsWith(`-${node}`)) return { error: 'invalid hlc' };
  if (!EVENT_TYPES.includes(type as TrailEventType)) return { error: 'unknown type' };
  if (!optional(by, (x) => isStr(x, 120))) return { error: 'invalid by' };
  if (!isObj(data)) return { error: 'data must be an object' };
  if (JSON.stringify(data).length > MAX_JSON) return { error: 'data too large' };

  switch (type as TrailEventType) {
    case 'race.config': {
      if ('id' in data) return { error: 'race.config cannot change the id' };
      if (!optional(data.name, (x) => isStr(x, 200))) return { error: 'invalid name' };
      if (!optional(data.startAt, isTime)) return { error: 'invalid startAt' };
      if (!optional(data.checkpoints, Array.isArray)) return { error: 'invalid checkpoints' };
      if (!optional(data.rules, isObj)) return { error: 'invalid rules' };
      break;
    }
    case 'team.upsert': {
      if (!isInt(data.bib, 0, 9999)) return { error: 'invalid bib' };
      if (!optional(data.musher, (x) => isStr(x, 200))) return { error: 'invalid musher' };
      if (!optional(data.status, (x) => ['active', 'scratched', 'withdrawn', 'disqualified'].includes(x as string)))
        return { error: 'invalid status' };
      if (!optional(data.statusAt, isTime)) return { error: 'invalid statusAt' };
      if (!optional(data.startPosition, (x) => isInt(x, 1, 9999))) return { error: 'invalid startPosition' };
      if (!optional(data.dogsAtStart, (x) => isInt(x, 0, 64))) return { error: 'invalid dogsAtStart' };
      break;
    }
    case 'team.remove':
      if (!isInt(data.bib, 0, 9999)) return { error: 'invalid bib' };
      break;
    case 'record.add': {
      const bad = checkRecordFields(data, false);
      if (bad) return { error: `invalid ${bad}` };
      break;
    }
    case 'record.amend': {
      if (!isStr(data.target, 32) || !RECORD_ID_RE.test(data.target)) return { error: 'invalid target' };
      if (!isObj(data.patch)) return { error: 'invalid patch' };
      const bad = checkRecordFields(data.patch, true);
      if (bad) return { error: `invalid ${bad}` };
      break;
    }
    case 'record.void':
      if (!isStr(data.target, 32) || !RECORD_ID_RE.test(data.target)) return { error: 'invalid target' };
      if (typeof data.voided !== 'boolean') return { error: 'invalid voided' };
      if (!optional(data.reason, (x) => isStr(x, 500))) return { error: 'invalid reason' };
      break;
  }
  const event = { id, race, node, seq, hlc, type, data, ...(by ? { by } : {}) } as TrailEvent;
  return { event };
}

/** Deterministic event order: by HLC, then id. */
export function compareEvents(a: TrailEvent, b: TrailEvent): number {
  return a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
