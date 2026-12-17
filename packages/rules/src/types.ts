/**
 * Core types for Trailclock race rules.
 *
 * Everything here is plain, JSON-serialisable data so that a race's rules can
 * be stored, synced and edited as configuration rather than code.
 */

/** Milliseconds since the Unix epoch. */
export type Millis = number;

/** Distance units used for checkpoint distances and speeds. */
export type Units = 'mi' | 'km';

/** A checkpoint on the course. The first checkpoint is the start, the last is the finish. */
export interface CheckpointDef {
  /** Stable identifier, e.g. `"white-mountain"`. */
  id: string;
  /** Short code (2–5 characters) used in compact satellite messages, e.g. `"WMT"`. */
  code: string;
  /** Display name. */
  name: string;
  /** Trail distance from the previous checkpoint, in the race's units. */
  distanceFromPrev?: number;
  /** When true, teams are not required to sign in here. */
  optional?: boolean;
  /** When true, a vet sign-off is required before a team departs. */
  vetCheck?: boolean;
  /** Free-form tags that rest rules can target with `#tag`, e.g. `"yukon"`. */
  tags?: string[];
}

/**
 * A mandatory rest rule.
 *
 * - `single`: one continuous stop of at least `minutes` at an eligible checkpoint.
 * - `cumulative`: stops at eligible checkpoints must add up to at least `minutes`.
 * - `each`: every stop at an eligible checkpoint must last at least `minutes`.
 */
export interface RestRule {
  id: string;
  label: string;
  kind: 'single' | 'cumulative' | 'each';
  minutes: number;
  /**
   * Where the rest may be taken: checkpoint ids, or `#tag` to match checkpoint
   * tags. Omit to allow any intermediate checkpoint (not the start or finish).
   */
  at?: string[];
  /** Add the team's start differential to this rest (interval starts). */
  addStartDifferential?: boolean;
  /** For `cumulative` rules: only stops at least this long count towards the total. */
  minStopMinutes?: number;
}

export interface DogRules {
  /** Maximum dogs in harness at the start. */
  maxStart?: number;
  /** Minimum dogs in harness at the start. */
  minStart?: number;
  /** Minimum dogs on the towline at the finish. */
  minFinish?: number;
  /** Whether dogs may be added after the start. Defaults to false. */
  allowAdd?: boolean;
}

export interface StartRules {
  /** `interval`: teams leave one by one; `mass`: all teams leave together. */
  mode: 'interval' | 'mass';
  /** Minutes between starters in interval mode. */
  intervalMinutes: number;
}

export interface RaceRules {
  units: Units;
  start: StartRules;
  rests: RestRule[];
  dogs: DogRules;
  /** Require a vet sign-off at every intermediate checkpoint. */
  vetCheckEverywhere?: boolean;
  /**
   * When a declared mandatory rest is cut short, the shortfall multiplied by
   * this factor is reported as time to make up (informational; officials rule).
   */
  shortRestMakeUpMultiplier?: number;
}

/** A race: identity, schedule, course and rules. */
export interface RaceConfig {
  id: string;
  name: string;
  /** Scheduled start of the first team. */
  startAt: Millis;
  /** IANA time zone used to display times, e.g. `"America/Anchorage"`. */
  timezone?: string;
  /** Ordered course. `[0]` is the start, the last entry is the finish. */
  checkpoints: CheckpointDef[];
  rules: RaceRules;
  /** Optional free-text notes for officials (e.g. rule references). */
  notes?: string;
}

export type TeamRaceStatus = 'active' | 'scratched' | 'withdrawn' | 'disqualified';

/** A team on the roster. */
export interface TeamEntry {
  bib: number;
  musher: string;
  rookie?: boolean;
  /** 1-based start position. Defaults to the team's order in the roster. */
  startPosition?: number;
  /** Dogs declared at the start, used when the start record has no dog count. */
  dogsAtStart?: number;
  kennel?: string;
  hometown?: string;
  status?: TeamRaceStatus;
  statusAt?: Millis;
  statusReason?: string;
}

/** One line in a checkpoint log: a team signing in (`in`) or out (`out`). */
export interface CheckpointRecord {
  id: string;
  bib: number;
  checkpointId: string;
  kind: 'in' | 'out';
  at: Millis;
  /** Dogs in harness (declared on arrival, counted on departure). */
  dogs?: number;
  /** Vet sign-off recorded with this entry. */
  vet?: boolean;
  /** Id of the mandatory rest the musher declared at this stop. */
  rest?: string;
  note?: string;
  /** Who or which device recorded it. */
  by?: string;
}

export type Severity = 'violation' | 'warning' | 'info';

export type WarningCode =
  | 'REST_SHORT'
  | 'REST_MISSED'
  | 'REST_INELIGIBLE'
  | 'REST_DUPLICATE'
  | 'REST_UNKNOWN'
  | 'MISSING_SIGN_IN'
  | 'MISSING_SIGN_OUT'
  | 'MISSING_CHECKPOINT'
  | 'DUPLICATE_RECORD'
  | 'TIME_ORDER'
  | 'FUTURE_TIME'
  | 'DOGS_ADDED'
  | 'DOGS_UNACCOUNTED'
  | 'DOGS_NOT_DECLARED'
  | 'DOGS_START_LIMIT'
  | 'DOGS_FINISH_MIN'
  | 'VET_NOT_SIGNED'
  | 'UNKNOWN_TEAM'
  | 'UNKNOWN_CHECKPOINT'
  | 'RECORD_AFTER_EXIT';

export interface RaceWarning {
  /** Stable key, unique within one evaluation. */
  key: string;
  code: WarningCode;
  severity: Severity;
  message: string;
  bib?: number;
  checkpointId?: string;
  ruleId?: string;
  at?: Millis;
  recordIds?: string[];
}

export type TeamStatus =
  'not-started' | 'on-trail' | 'in-checkpoint' | 'finished' | 'scratched' | 'withdrawn' | 'disqualified';

/** A team's time at one checkpoint, with the leg that led to it. */
export interface Visit {
  checkpointId: string;
  index: number;
  inAt?: Millis;
  outAt?: Millis;
  dogsIn?: number;
  dogsOut?: number;
  dropped?: number;
  vet: boolean;
  declaredRest?: string;
  /** Time between arrival and departure (or now, while still in). */
  stopMs?: number;
  /** Run time from the previous departure to this arrival. */
  legMs?: number;
  legDistance?: number;
  /** Leg speed in race units per hour. */
  legSpeed?: number;
  inRecordId?: string;
  outRecordId?: string;
  notes: string[];
  /** Mandatory rest rules satisfied (or being served) by this stop. */
  restRuleIds: string[];
}

export type RestState = 'done' | 'resting' | 'owed' | 'short' | 'missed';

export interface RestStatus {
  ruleId: string;
  label: string;
  kind: RestRule['kind'];
  /** Required length, including any start differential. */
  requiredMs: number;
  state: RestState;
  checkpointId?: string;
  /** Rest credited so far. */
  takenMs: number;
  startedAt?: Millis;
  /** When the team may leave having served this rest. */
  eligibleAt?: Millis;
  shortByMs?: number;
  /** Shortfall × make-up multiplier, when the race defines one. */
  makeUpMs?: number;
  /** Mandatory rest still owed (counts toward rest-adjusted standings). */
  remainingMs: number;
  /** True when the stop is declared or this is the last place the rest can be taken. */
  mandatoryHere?: boolean;
}

export interface CurrentStop {
  checkpointId: string;
  since: Millis;
  elapsedMs: number;
  /** Earliest time the team may leave without breaking a rest rule. */
  eligibleAt?: Millis;
  /** Rests that must be completed before this team may leave. */
  required: RestStatus[];
  /** Rests that this stop could count toward if it is long enough or declared. */
  potential: RestStatus[];
}

export interface TeamPosition {
  index: number;
  checkpointId: string;
  phase: 'in' | 'out';
  at: Millis;
  implicit?: boolean;
}

export interface TeamResult {
  bib: number;
  musher: string;
  rookie: boolean;
  team: TeamEntry;
  status: TeamStatus;
  rank: number | null;
  startAt: Millis;
  startLogged: boolean;
  startPosition: number;
  /** Start differential (time until the last team started). */
  differentialMs: number;
  position: TeamPosition | null;
  nextCheckpointId?: string;
  visits: Visit[];
  finishAt?: Millis;
  /** Raw time from the team's own start to the finish. */
  elapsedMs?: number;
  /** Comparable race time: elapsed minus any start differential the rules compensate. */
  raceTimeMs?: number;
  /** Race time at the current position plus mandatory rest still owed. */
  adjustedMs?: number;
  dogs?: number;
  dogsStart?: number;
  dogsDropped: number;
  rests: RestStatus[];
  restOwedMs: number;
  currentStop?: CurrentStop;
  distanceCovered?: number;
  /** Average moving speed (distance ÷ run time, rests excluded). */
  movingSpeed?: number;
  warnings: RaceWarning[];
}

export type StandingsSort = 'position' | 'adjusted';

export interface EvaluateOptions {
  now: Millis;
  sort?: StandingsSort;
  /** Tolerance before a timestamp counts as "in the future". Default 5 minutes. */
  clockToleranceMs?: number;
  /** Treat teams with no start record as having left at their scheduled time. Default true. */
  assumeScheduledStart?: boolean;
}

export interface RaceEvaluation {
  now: Millis;
  sort: StandingsSort;
  /** Teams in standings order. */
  standings: TeamResult[];
  /** Every warning, most severe first. */
  warnings: RaceWarning[];
  lastStartAt: Millis;
  counts: Record<TeamStatus, number>;
}
