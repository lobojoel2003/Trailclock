import type { CheckpointRecord, RaceConfig, TeamEntry } from '@trailclock/rules';
import { compareEvents, type TrailEvent } from './events.js';

export interface RecordHistoryEntry {
  eventId: string;
  hlc: string;
  type: 'record.add' | 'record.amend' | 'record.void';
  by?: string;
  summary: string;
}

export interface RaceState {
  raceId: string;
  /** Null until the race has a name, start time, course and rules. */
  config: RaceConfig | null;
  /** Partial config, available even while incomplete (for the setup screen). */
  draft: Partial<RaceConfig>;
  /** Roster in the order teams were first added. */
  teams: TeamEntry[];
  /** Live checkpoint records (voided ones excluded). */
  records: CheckpointRecord[];
  voided: CheckpointRecord[];
  history: Map<string, RecordHistoryEntry[]>;
  eventCount: number;
  lastHlc?: string;
}

function applyPatch<T extends object>(target: T, patch: Record<string, unknown>): T {
  const out = { ...target } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out as T;
}

function describePatch(patch: Record<string, unknown>): string {
  return Object.entries(patch)
    .map(
      ([k, v]) => `${k} → ${v === null ? '(cleared)' : k === 'at' ? new Date(v as number).toISOString() : String(v)}`,
    )
    .join(', ');
}

/**
 * Fold a race's events into its current state.
 *
 * Events are applied in HLC order, so every device that holds the same set of
 * events computes the same state, whatever order the events arrived in.
 * Concurrent edits resolve field by field: the later HLC wins.
 */
export function materialize(raceId: string, events: Iterable<TrailEvent>): RaceState {
  const sorted = [...events].filter((e) => e.race === raceId).sort(compareEvents);
  let draft: Partial<RaceConfig> = { id: raceId };
  const teams = new Map<number, { entry: TeamEntry; order: string; removed: boolean }>();
  const records = new Map<string, { record: CheckpointRecord; voided: boolean }>();
  const history = new Map<string, RecordHistoryEntry[]>();
  const log = (target: string, entry: RecordHistoryEntry) => {
    const list = history.get(target);
    if (list) list.push(entry);
    else history.set(target, [entry]);
  };

  for (const e of sorted) {
    switch (e.type) {
      case 'race.config':
        draft = applyPatch(draft, e.data as Record<string, unknown>);
        draft.id = raceId;
        break;
      case 'team.upsert': {
        const existing = teams.get(e.data.bib);
        const { bib, ...patch } = e.data;
        if (existing && !existing.removed) {
          existing.entry = applyPatch(existing.entry, patch);
        } else {
          teams.set(bib, {
            entry: applyPatch({ bib, musher: '' } as TeamEntry, patch),
            order: e.hlc,
            removed: false,
          });
        }
        break;
      }
      case 'team.remove': {
        const existing = teams.get(e.data.bib);
        if (existing) existing.removed = true;
        break;
      }
      case 'record.add': {
        if (records.has(e.id)) break;
        records.set(e.id, { record: { ...e.data, id: e.id, ...(e.by ? { by: e.by } : {}) }, voided: false });
        log(e.id, {
          eventId: e.id,
          hlc: e.hlc,
          type: e.type,
          by: e.by,
          summary: `${e.data.kind === 'in' ? 'Sign-in' : 'Sign-out'} logged`,
        });
        break;
      }
      case 'record.amend': {
        const target = records.get(e.data.target);
        if (!target) break;
        target.record = applyPatch(target.record, e.data.patch as Record<string, unknown>);
        log(e.data.target, {
          eventId: e.id,
          hlc: e.hlc,
          type: e.type,
          by: e.by,
          summary: `Edited: ${describePatch(e.data.patch as Record<string, unknown>)}`,
        });
        break;
      }
      case 'record.void': {
        const target = records.get(e.data.target);
        if (!target) break;
        target.voided = e.data.voided;
        log(e.data.target, {
          eventId: e.id,
          hlc: e.hlc,
          type: e.type,
          by: e.by,
          summary: e.data.voided ? `Voided${e.data.reason ? `: ${e.data.reason}` : ''}` : 'Restored',
        });
        break;
      }
    }
  }

  const live: CheckpointRecord[] = [];
  const voided: CheckpointRecord[] = [];
  for (const { record, voided: v } of records.values()) (v ? voided : live).push(record);
  const byTime = (a: CheckpointRecord, b: CheckpointRecord) => a.at - b.at || a.id.localeCompare(b.id);
  live.sort(byTime);
  voided.sort(byTime);

  const roster = [...teams.values()]
    .filter((t) => !t.removed)
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.entry.bib - b.entry.bib))
    .map((t) => t.entry);

  const complete =
    typeof draft.name === 'string' &&
    typeof draft.startAt === 'number' &&
    Array.isArray(draft.checkpoints) &&
    draft.checkpoints.length >= 2 &&
    typeof draft.rules === 'object' &&
    draft.rules !== null;

  return {
    raceId,
    config: complete ? (draft as RaceConfig) : null,
    draft,
    teams: roster,
    records: live,
    voided,
    history,
    eventCount: sorted.length,
    lastHlc: sorted.at(-1)?.hlc,
  };
}
