import { HOUR, MINUTE, restAllowedAt, scheduledStarts, startOrder, vetRequiredAt } from './config.js';
import { formatDuration } from './format.js';
import type {
  CheckpointRecord,
  CurrentStop,
  EvaluateOptions,
  Millis,
  RaceConfig,
  RaceEvaluation,
  RaceWarning,
  RestRule,
  RestStatus,
  Severity,
  TeamEntry,
  TeamPosition,
  TeamResult,
  TeamStatus,
  Visit,
  WarningCode,
} from './types.js';

const SEVERITY_RANK: Record<Severity, number> = { violation: 0, warning: 1, info: 2 };
const EXIT_STATUSES = new Set(['scratched', 'withdrawn', 'disqualified']);

interface Ctx {
  config: RaceConfig;
  now: Millis;
  finishIndex: number;
  cpIndex: Map<string, number>;
  ruleById: Map<string, RestRule>;
  tolerance: number;
  assumeStart: boolean;
  diffApplies: boolean;
}

function warning(
  code: WarningCode,
  severity: Severity,
  message: string,
  extra: Omit<RaceWarning, 'key' | 'code' | 'severity' | 'message'> & { keyPart?: string } = {},
): RaceWarning {
  const { keyPart, ...rest } = extra;
  const key = [code, rest.bib ?? '', rest.checkpointId ?? '', rest.ruleId ?? '', keyPart ?? ''].join(':');
  return { key, code, severity, message, ...rest };
}

function teamLabel(team: TeamEntry): string {
  return `#${team.bib} ${team.musher}`;
}

/**
 * Evaluate a race: work out where every team is, check mandatory rests, dog
 * counts and sign-in/out rules, and rank the teams.
 *
 * The function is pure: pass the same inputs and `now` and you get the same output.
 */
export function evaluateRace(
  config: RaceConfig,
  teams: TeamEntry[],
  records: CheckpointRecord[],
  options: EvaluateOptions,
): RaceEvaluation {
  const now = options.now;
  const sort = options.sort ?? 'position';
  const cps = config.checkpoints;
  const ctx: Ctx = {
    config,
    now,
    finishIndex: cps.length - 1,
    cpIndex: new Map(cps.map((c, i) => [c.id, i])),
    ruleById: new Map(config.rules.rests.map((r) => [r.id, r])),
    tolerance: options.clockToleranceMs ?? 5 * MINUTE,
    assumeStart: options.assumeScheduledStart ?? true,
    diffApplies: config.rules.start.mode === 'interval' && config.rules.rests.some((r) => r.addStartDifferential),
  };

  const warnings: RaceWarning[] = [];
  const teamByBib = new Map(teams.map((t) => [t.bib, t]));
  const byBib = new Map<number, CheckpointRecord[]>();
  for (const r of records) {
    if (!teamByBib.has(r.bib)) {
      warnings.push(
        warning('UNKNOWN_TEAM', 'warning', `A record for bib ${r.bib}, which is not on the roster.`, {
          bib: r.bib,
          checkpointId: r.checkpointId,
          at: r.at,
          recordIds: [r.id],
          keyPart: r.id,
        }),
      );
      continue;
    }
    if (!ctx.cpIndex.has(r.checkpointId)) {
      warnings.push(
        warning(
          'UNKNOWN_CHECKPOINT',
          'warning',
          `A record for #${r.bib} at "${r.checkpointId}", which is not on the course.`,
          { bib: r.bib, at: r.at, recordIds: [r.id], keyPart: r.id },
        ),
      );
      continue;
    }
    const list = byBib.get(r.bib);
    if (list) list.push(r);
    else byBib.set(r.bib, [r]);
  }
  for (const list of byBib.values()) list.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));

  // Start times: a logged departure from the start wins over the schedule.
  const scheduled = scheduledStarts(config, teams);
  const startPos = new Map(startOrder(teams).map((t, i) => [t.bib, i + 1]));
  const starts = new Map<number, { at: Millis; record?: CheckpointRecord }>();
  for (const team of teams) {
    const record = (byBib.get(team.bib) ?? []).find((r) => r.kind === 'out' && ctx.cpIndex.get(r.checkpointId) === 0);
    starts.set(team.bib, { at: record?.at ?? scheduled.get(team.bib)!, record });
  }
  let lastStartAt = Number.NEGATIVE_INFINITY;
  for (const team of teams) {
    const exitedEarly =
      team.status !== undefined &&
      EXIT_STATUSES.has(team.status) &&
      !(byBib.get(team.bib)?.length ?? 0) &&
      (team.statusAt ?? Number.NEGATIVE_INFINITY) <= starts.get(team.bib)!.at;
    if (!exitedEarly) lastStartAt = Math.max(lastStartAt, starts.get(team.bib)!.at);
  }
  if (!Number.isFinite(lastStartAt)) lastStartAt = config.startAt;

  const results = teams.map((team) =>
    evaluateTeam(ctx, team, byBib.get(team.bib) ?? [], starts.get(team.bib)!, startPos.get(team.bib)!, lastStartAt),
  );

  const standings = rank(results, sort);
  for (const r of standings) warnings.push(...r.warnings);
  warnings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      (a.bib ?? 0) - (b.bib ?? 0) ||
      (a.at ?? 0) - (b.at ?? 0) ||
      a.key.localeCompare(b.key),
  );

  const counts: Record<TeamStatus, number> = {
    'not-started': 0,
    'on-trail': 0,
    'in-checkpoint': 0,
    finished: 0,
    scratched: 0,
    withdrawn: 0,
    disqualified: 0,
  };
  for (const r of results) counts[r.status]++;

  return { now, sort, standings, warnings, lastStartAt, counts };
}

function evaluateTeam(
  ctx: Ctx,
  team: TeamEntry,
  allRecords: CheckpointRecord[],
  start: { at: Millis; record?: CheckpointRecord },
  startPosition: number,
  lastStartAt: Millis,
): TeamResult {
  const { config, now, finishIndex, cpIndex } = ctx;
  const cps = config.checkpoints;
  const label = teamLabel(team);
  const tw: RaceWarning[] = [];
  const exitStatus = team.status && EXIT_STATUSES.has(team.status) ? (team.status as TeamStatus) : undefined;

  let records = allRecords;
  if (exitStatus && team.statusAt !== undefined) {
    const after = records.filter((r) => r.at > team.statusAt!);
    if (after.length) {
      tw.push(
        warning(
          'RECORD_AFTER_EXIT',
          'info',
          `${label} has ${after.length} record(s) after being marked ${exitStatus}; they are ignored.`,
          { bib: team.bib, recordIds: after.map((r) => r.id) },
        ),
      );
      records = records.filter((r) => r.at <= team.statusAt!);
    }
  }

  for (const r of records) {
    if (r.at > now + ctx.tolerance) {
      tw.push(
        warning(
          'FUTURE_TIME',
          'warning',
          `${label} has a ${r.kind === 'in' ? 'sign-in' : 'sign-out'} at ${cps[cpIndex.get(r.checkpointId)!]!.name} timed in the future — check the device clock.`,
          { bib: team.bib, checkpointId: r.checkpointId, at: r.at, recordIds: [r.id], keyPart: r.id },
        ),
      );
    }
  }

  // Collect sign-ins and sign-outs per checkpoint; the earliest of each counts.
  const slots = cps.map(() => ({ ins: [] as CheckpointRecord[], outs: [] as CheckpointRecord[] }));
  for (const r of records) {
    const idx = cpIndex.get(r.checkpointId)!;
    if (idx === 0 && r.kind === 'in') continue;
    if (idx === finishIndex && r.kind === 'out') continue;
    slots[idx]![r.kind === 'in' ? 'ins' : 'outs'].push(r);
  }
  slots.forEach((slot, idx) => {
    for (const [kind, list] of [
      ['sign-in', slot.ins],
      ['sign-out', slot.outs],
    ] as const) {
      if (list.length > 1) {
        tw.push(
          warning(
            'DUPLICATE_RECORD',
            'warning',
            `${label} has ${list.length} ${kind}s at ${cps[idx]!.name}; the earliest is used. Void the extra entries.`,
            {
              bib: team.bib,
              checkpointId: cps[idx]!.id,
              at: list[0]!.at,
              recordIds: list.map((r) => r.id),
              keyPart: kind,
            },
          ),
        );
      }
    }
  });

  const hasLaterRecords = slots.some((s, i) => i > 0 && (s.ins.length || s.outs.length));
  const exitedBeforeStart =
    exitStatus !== undefined && !records.length && (team.statusAt ?? Number.NEGATIVE_INFINITY) <= start.at;
  const started =
    Boolean(start.record) || hasLaterRecords || (ctx.assumeStart && now >= start.at && !exitedBeforeStart);

  const visits: Visit[] = [];
  slots.forEach((slot, idx) => {
    const cp = cps[idx]!;
    if (idx === 0) {
      if (!started) return;
      const rec = slot.outs[0];
      visits.push({
        checkpointId: cp.id,
        index: 0,
        outAt: start.at,
        dogsOut: rec?.dogs ?? team.dogsAtStart,
        vet: Boolean(rec?.vet),
        outRecordId: rec?.id,
        notes: rec?.note ? [rec.note] : [],
        restRuleIds: [],
      });
      return;
    }
    const inR = slot.ins[0];
    const outR = slot.outs[0];
    if (!inR && !outR) return;
    visits.push({
      checkpointId: cp.id,
      index: idx,
      inAt: inR?.at,
      outAt: outR?.at,
      dogsIn: inR?.dogs,
      dogsOut: outR ? (outR.dogs ?? inR?.dogs) : undefined,
      vet: Boolean(inR?.vet || outR?.vet),
      declaredRest: inR?.rest ?? outR?.rest,
      inRecordId: inR?.id,
      outRecordId: outR?.id,
      notes: [inR?.note, outR?.note].filter((n): n is string => Boolean(n)),
      restRuleIds: [],
    });
  });

  // Where is the team now?
  const last = visits.at(-1);
  let position: TeamPosition | null = null;
  if (last) {
    const phase: 'in' | 'out' = last.index === finishIndex ? 'in' : last.outAt !== undefined ? 'out' : 'in';
    position = {
      index: last.index,
      checkpointId: last.checkpointId,
      phase,
      at: (phase === 'out' ? last.outAt : last.inAt)!,
      implicit: last.index === 0 && !start.record ? true : undefined,
    };
  }
  const finishVisit = visits.find((v) => v.index === finishIndex && v.inAt !== undefined);
  const status: TeamStatus =
    exitStatus ??
    (finishVisit ? 'finished' : position ? (position.phase === 'in' ? 'in-checkpoint' : 'on-trail') : 'not-started');
  const inProgress = status === 'in-checkpoint' ? last : undefined;

  // Stops, legs and per-visit checks.
  let prev: Visit | undefined;
  let prevDogs: number | undefined;
  let moving = 0;
  let movingDistance = 0;
  let movingComplete = true;
  const visitByIndex = new Map(visits.map((v) => [v.index, v]));
  const maxIndex = last?.index ?? -1;
  for (let idx = 1; idx < maxIndex; idx++) {
    const cp = cps[idx]!;
    if (!visitByIndex.has(idx) && !cp.optional) {
      tw.push(
        warning(
          'MISSING_CHECKPOINT',
          'warning',
          `${label} has no sign-in or sign-out at ${cp.name}, but was logged further along the trail.`,
          { bib: team.bib, checkpointId: cp.id },
        ),
      );
    }
  }

  for (const v of visits) {
    const cp = cps[v.index]!;
    const isIntermediate = v.index > 0 && v.index < finishIndex;
    if (v.inAt !== undefined && v.outAt !== undefined) v.stopMs = v.outAt - v.inAt;
    else if (v === inProgress && v.inAt !== undefined) v.stopMs = Math.max(0, now - v.inAt);

    if (isIntermediate && v.outAt !== undefined && v.inAt === undefined) {
      tw.push(
        warning('MISSING_SIGN_IN', 'warning', `${label} signed out of ${cp.name} without a sign-in.`, {
          bib: team.bib,
          checkpointId: cp.id,
          at: v.outAt,
          recordIds: [v.outRecordId!],
        }),
      );
    }
    if (isIntermediate && v.inAt !== undefined && v.outAt === undefined && v !== last) {
      tw.push(
        warning(
          'MISSING_SIGN_OUT',
          'warning',
          `${label} has no sign-out at ${cp.name}, so rest there cannot be timed.`,
          { bib: team.bib, checkpointId: cp.id, at: v.inAt, recordIds: [v.inRecordId!] },
        ),
      );
    }
    if (v.inAt !== undefined && v.outAt !== undefined && v.outAt < v.inAt) {
      tw.push(
        warning('TIME_ORDER', 'warning', `${label} signed out of ${cp.name} before signing in.`, {
          bib: team.bib,
          checkpointId: cp.id,
          at: v.outAt,
          recordIds: [v.inRecordId!, v.outRecordId!],
          keyPart: 'stop',
        }),
      );
    }

    if (v.index > 0 && v.inAt !== undefined) {
      if (prev && prev.outAt !== undefined) {
        v.legMs = v.inAt - prev.outAt;
        let dist: number | undefined = 0;
        for (let i = prev.index + 1; i <= v.index; i++) {
          const d = cps[i]!.distanceFromPrev;
          dist = dist === undefined || d === undefined ? undefined : dist + d;
        }
        v.legDistance = dist;
        if (v.legMs < 0) {
          tw.push(
            warning(
              'TIME_ORDER',
              'warning',
              `${label} arrived at ${cp.name} before leaving ${cps[prev.index]!.name}.`,
              {
                bib: team.bib,
                checkpointId: cp.id,
                at: v.inAt,
                recordIds: [v.inRecordId!],
                keyPart: 'leg',
              },
            ),
          );
        } else if (dist !== undefined && v.legMs > 0) {
          v.legSpeed = dist / (v.legMs / HOUR);
          moving += v.legMs;
          movingDistance += dist;
        } else {
          movingComplete = false;
        }
      } else {
        movingComplete = false;
      }

      // Dogs declared on arrival.
      if (v.dogsIn === undefined) {
        tw.push(
          warning('DOGS_NOT_DECLARED', 'warning', `${label} signed in at ${cp.name} without a dog count.`, {
            bib: team.bib,
            checkpointId: cp.id,
            at: v.inAt,
            recordIds: [v.inRecordId!],
          }),
        );
      } else if (prevDogs !== undefined) {
        if (v.dogsIn > prevDogs && !config.rules.dogs.allowAdd) {
          tw.push(
            warning(
              'DOGS_ADDED',
              'violation',
              `${label} arrived at ${cp.name} with ${v.dogsIn} dogs after leaving the previous checkpoint with ${prevDogs}.`,
              { bib: team.bib, checkpointId: cp.id, at: v.inAt, recordIds: [v.inRecordId!], keyPart: 'leg' },
            ),
          );
        } else if (v.dogsIn < prevDogs) {
          tw.push(
            warning(
              'DOGS_UNACCOUNTED',
              'warning',
              `${label} left with ${prevDogs} dogs but declared ${v.dogsIn} at ${cp.name}: ${prevDogs - v.dogsIn} unaccounted for.`,
              { bib: team.bib, checkpointId: cp.id, at: v.inAt, recordIds: [v.inRecordId!] },
            ),
          );
        }
      }
    }

    if (v.dogsIn !== undefined && v.dogsOut !== undefined) {
      if (v.dogsOut > v.dogsIn && !config.rules.dogs.allowAdd) {
        tw.push(
          warning(
            'DOGS_ADDED',
            'violation',
            `${label} left ${cp.name} with ${v.dogsOut} dogs after arriving with ${v.dogsIn}.`,
            { bib: team.bib, checkpointId: cp.id, at: v.outAt, recordIds: [v.outRecordId!], keyPart: 'stop' },
          ),
        );
      }
      v.dropped = Math.max(0, v.dogsIn - v.dogsOut);
    }

    if (isIntermediate && v.outAt !== undefined && vetRequiredAt(config, v.index) && !v.vet) {
      tw.push(
        warning('VET_NOT_SIGNED', 'warning', `${label} left ${cp.name} without a recorded vet sign-off.`, {
          bib: team.bib,
          checkpointId: cp.id,
          at: v.outAt,
          recordIds: [v.outRecordId!],
        }),
      );
    }

    const outDogs = v.index === finishIndex ? v.dogsIn : (v.dogsOut ?? v.dogsIn);
    if (outDogs !== undefined) prevDogs = outDogs;
    if (v.outAt !== undefined || v.index === 0) prev = v;
  }

  // Dog limits at the start and finish.
  const dogsStart = visits[0]?.index === 0 ? visits[0].dogsOut : undefined;
  const dogRules = config.rules.dogs;
  if (dogsStart !== undefined) {
    if (dogRules.maxStart !== undefined && dogsStart > dogRules.maxStart) {
      tw.push(
        warning(
          'DOGS_START_LIMIT',
          'violation',
          `${label} started with ${dogsStart} dogs; the maximum is ${dogRules.maxStart}.`,
          { bib: team.bib, checkpointId: cps[0]!.id, at: visits[0]!.outAt },
        ),
      );
    }
    if (dogRules.minStart !== undefined && dogsStart < dogRules.minStart) {
      tw.push(
        warning(
          'DOGS_START_LIMIT',
          'violation',
          `${label} started with ${dogsStart} dogs; the minimum is ${dogRules.minStart}.`,
          { bib: team.bib, checkpointId: cps[0]!.id, at: visits[0]!.outAt },
        ),
      );
    }
  }
  if (
    finishVisit?.dogsIn !== undefined &&
    dogRules.minFinish !== undefined &&
    finishVisit.dogsIn < dogRules.minFinish
  ) {
    tw.push(
      warning(
        'DOGS_FINISH_MIN',
        'violation',
        `${label} finished with ${finishVisit.dogsIn} dogs on the towline; at least ${dogRules.minFinish} are required.`,
        { bib: team.bib, checkpointId: cps[finishIndex]!.id, at: finishVisit.inAt },
      ),
    );
  }

  let dogs: number | undefined;
  for (const v of visits) {
    const d = v.index === finishIndex ? v.dogsIn : (v.dogsOut ?? v.dogsIn);
    if (d !== undefined) dogs = d;
  }
  const dogsDropped =
    dogsStart !== undefined && dogs !== undefined
      ? Math.max(0, dogsStart - dogs)
      : visits.reduce((sum, v) => sum + (v.dropped ?? 0), 0);

  // Mandatory rests.
  const differentialMs = config.rules.start.mode === 'interval' ? Math.max(0, lastStartAt - start.at) : 0;
  const restEval = evaluateRests(ctx, team, visits, position, status, differentialMs, inProgress, Boolean(exitStatus));
  tw.push(...restEval.warnings);

  const diffApplied = ctx.diffApplies ? differentialMs : 0;
  const finishAt = finishVisit?.inAt;
  const elapsedMs = finishAt !== undefined ? finishAt - start.at : undefined;
  let raceTimeMs: number | undefined;
  let adjustedMs: number | undefined;
  if (finishAt !== undefined) {
    raceTimeMs = finishAt - start.at - diffApplied;
    adjustedMs = raceTimeMs;
  } else if (position && !exitStatus) {
    raceTimeMs = position.at - start.at - diffApplied;
    adjustedMs = restEval.projectedDeparture - start.at - diffApplied + restEval.owedLater;
  }

  const posIdx = position?.index ?? -1;
  const nextCheckpointId =
    status === 'on-trail' || status === 'in-checkpoint' || status === 'not-started'
      ? cps[Math.min(finishIndex, posIdx + 1)]?.id
      : undefined;

  let distanceCovered: number | undefined;
  if (position) {
    let d: number | undefined = 0;
    for (let i = 1; i <= position.index; i++) {
      const leg = cps[i]!.distanceFromPrev;
      d = d === undefined || leg === undefined ? undefined : d + leg;
    }
    distanceCovered = d;
  }

  return {
    bib: team.bib,
    musher: team.musher,
    rookie: Boolean(team.rookie),
    team,
    status,
    rank: null,
    startAt: start.at,
    startLogged: Boolean(start.record),
    startPosition,
    differentialMs,
    position,
    nextCheckpointId,
    visits,
    finishAt,
    elapsedMs,
    raceTimeMs,
    adjustedMs,
    dogs,
    dogsStart,
    dogsDropped,
    rests: restEval.rests,
    restOwedMs: exitStatus ? 0 : restEval.rests.reduce((s, r) => s + r.remainingMs, 0),
    currentStop: restEval.currentStop,
    distanceCovered,
    movingSpeed: moving > 0 && movingComplete ? movingDistance / (moving / HOUR) : undefined,
    warnings: tw,
  };
}

interface RestEvaluation {
  rests: RestStatus[];
  warnings: RaceWarning[];
  currentStop?: CurrentStop;
  /** When the team can leave its current position having served rests due here. */
  projectedDeparture: Millis;
  /** Mandatory rest still to be served after the current position. */
  owedLater: number;
}

function evaluateRests(
  ctx: Ctx,
  team: TeamEntry,
  visits: Visit[],
  position: TeamPosition | null,
  status: TeamStatus,
  differentialMs: number,
  inProgress: Visit | undefined,
  exited: boolean,
): RestEvaluation {
  const { config, now, finishIndex } = ctx;
  const cps = config.checkpoints;
  const label = teamLabel(team);
  const warnings: RaceWarning[] = [];
  const stops = visits.filter((v) => v.index > 0 && v.index < finishIndex && v.inAt !== undefined);
  const completed = (v: Visit) => v.outAt !== undefined && v.inAt !== undefined;
  const stopLen = (v: Visit) => v.stopMs;
  const required = (r: RestRule) =>
    r.minutes * MINUTE + (r.addStartDifferential && config.rules.start.mode === 'interval' ? differentialMs : 0);
  const posIndex = position?.index ?? -1;
  const eligibleAhead = (r: RestRule) => {
    for (let i = posIndex + 1; i < finishIndex; i++) if (restAllowedAt(r, cps, i)) return true;
    return false;
  };
  const notStarted = status === 'not-started';
  const describe = (r: RestRule, req: number) => {
    const base = r.minutes * MINUTE;
    return req > base
      ? `${r.label} (${formatDuration(base)} + ${formatDuration(req - base)} start differential)`
      : r.label;
  };
  const multiplier = config.rules.shortRestMakeUpMultiplier;

  // 1. Declared single rests.
  const assigned = new Map<string, Visit>();
  const taken = new Set<Visit>();
  for (const v of stops) {
    if (!v.declaredRest) continue;
    const rule = ctx.ruleById.get(v.declaredRest);
    const cp = cps[v.index]!;
    if (!rule) {
      warnings.push(
        warning('REST_UNKNOWN', 'warning', `${label} declared an unknown rest "${v.declaredRest}" at ${cp.name}.`, {
          bib: team.bib,
          checkpointId: cp.id,
          at: v.inAt,
        }),
      );
      continue;
    }
    if (rule.kind !== 'single') continue;
    if (!restAllowedAt(rule, cps, v.index)) {
      warnings.push(
        warning(
          'REST_INELIGIBLE',
          'warning',
          `${label} declared the ${rule.label} at ${cp.name}, where it cannot be taken.`,
          {
            bib: team.bib,
            checkpointId: cp.id,
            ruleId: rule.id,
            at: v.inAt,
          },
        ),
      );
      continue;
    }
    if (assigned.has(rule.id)) {
      warnings.push(
        warning(
          'REST_DUPLICATE',
          'warning',
          `${label} declared the ${rule.label} again at ${cp.name}; the first declaration at ${cps[assigned.get(rule.id)!.index]!.name} counts.`,
          { bib: team.bib, checkpointId: cp.id, ruleId: rule.id, at: v.inAt },
        ),
      );
      continue;
    }
    assigned.set(rule.id, v);
    taken.add(v);
  }
  // 2. Undeclared single rests: match completed stops that were long enough.
  const open = config.rules.rests.filter((r) => r.kind === 'single' && !assigned.has(r.id));
  const ruleOfVisit = new Map<Visit, RestRule>();
  const candidates = (r: RestRule) =>
    stops.filter(
      (v) => !taken.has(v) && completed(v) && restAllowedAt(r, cps, v.index) && (stopLen(v) ?? 0) >= required(r),
    );
  const tryAssign = (r: RestRule, seen: Set<Visit>): boolean => {
    for (const v of candidates(r)) {
      if (seen.has(v)) continue;
      seen.add(v);
      const holder = ruleOfVisit.get(v);
      if (!holder || tryAssign(holder, seen)) {
        ruleOfVisit.set(v, r);
        return true;
      }
    }
    return false;
  };
  for (const r of open) tryAssign(r, new Set());
  for (const [v, r] of ruleOfVisit) {
    assigned.set(r.id, v);
    taken.add(v);
  }

  // 3. Status for each rule.
  const rests: RestStatus[] = [];
  const current: RestStatus[] = [];
  let owedLater = 0;

  for (const rule of config.rules.rests) {
    const req = required(rule);
    const base = { ruleId: rule.id, label: rule.label, kind: rule.kind, requiredMs: req };
    const ahead = eligibleAhead(rule);
    const hereEligible = inProgress !== undefined && restAllowedAt(rule, cps, inProgress.index);

    if (rule.kind === 'single') {
      const v = assigned.get(rule.id);
      if (v) {
        const cp = cps[v.index]!;
        v.restRuleIds.push(rule.id);
        if (v === inProgress) {
          const s: RestStatus = {
            ...base,
            state: 'resting',
            checkpointId: cp.id,
            takenMs: now - v.inAt!,
            startedAt: v.inAt,
            eligibleAt: v.inAt! + req,
            remainingMs: Math.max(0, v.inAt! + req - now),
            mandatoryHere: true,
          };
          rests.push(s);
          current.push(s);
        } else if (completed(v)) {
          const len = stopLen(v)!;
          if (len >= req) {
            rests.push({
              ...base,
              state: 'done',
              checkpointId: cp.id,
              takenMs: len,
              startedAt: v.inAt,
              remainingMs: 0,
            });
          } else {
            const shortBy = req - len;
            const makeUp = multiplier !== undefined ? shortBy * multiplier : undefined;
            rests.push({
              ...base,
              state: 'short',
              checkpointId: cp.id,
              takenMs: len,
              startedAt: v.inAt,
              eligibleAt: v.inAt! + req,
              shortByMs: shortBy,
              makeUpMs: makeUp,
              remainingMs: 0,
            });
            warnings.push(
              warning(
                'REST_SHORT',
                'violation',
                `${label} left ${cp.name} ${formatDuration(shortBy)} before the declared ${describe(rule, req)} ended` +
                  (makeUp !== undefined ? ` — ${formatDuration(makeUp)} to make up.` : '.'),
                { bib: team.bib, checkpointId: cp.id, ruleId: rule.id, at: v.outAt, recordIds: [v.outRecordId!] },
              ),
            );
          }
        } else {
          rests.push({ ...base, state: 'short', checkpointId: cp.id, takenMs: 0, startedAt: v.inAt, remainingMs: 0 });
          warnings.push(
            warning(
              'REST_SHORT',
              'warning',
              `${label} declared the ${rule.label} at ${cp.name}, but no sign-out was logged, so it cannot be verified.`,
              { bib: team.bib, checkpointId: cp.id, ruleId: rule.id, at: v.inAt },
            ),
          );
        }
        continue;
      }

      if (hereEligible && !taken.has(inProgress!)) {
        const s: RestStatus = {
          ...base,
          state: 'resting',
          checkpointId: inProgress!.checkpointId,
          takenMs: now - inProgress!.inAt!,
          startedAt: inProgress!.inAt,
          eligibleAt: inProgress!.inAt! + req,
          remainingMs: Math.max(0, inProgress!.inAt! + req - now),
          mandatoryHere: !ahead,
        };
        rests.push(s);
        current.push(s);
        if (ahead) owedLater += req;
        continue;
      }
      if (ahead || notStarted || exited) {
        rests.push({ ...base, state: 'owed', takenMs: 0, remainingMs: req });
        owedLater += req;
        continue;
      }
      const best = stops
        .filter((v) => !taken.has(v) && completed(v) && restAllowedAt(rule, cps, v.index))
        .sort((a, b) => (stopLen(b) ?? 0) - (stopLen(a) ?? 0))[0];
      if (best) {
        const len = stopLen(best)!;
        const shortBy = req - len;
        const makeUp = multiplier !== undefined ? shortBy * multiplier : undefined;
        const cp = cps[best.index]!;
        rests.push({
          ...base,
          state: 'short',
          checkpointId: cp.id,
          takenMs: len,
          startedAt: best.inAt,
          shortByMs: shortBy,
          makeUpMs: makeUp,
          remainingMs: 0,
        });
        warnings.push(
          warning(
            'REST_MISSED',
            'violation',
            `${label} has no ${describe(rule, req)} left to take: the longest eligible stop was ${formatDuration(len)} at ${cp.name}, ${formatDuration(shortBy)} short.`,
            { bib: team.bib, checkpointId: cp.id, ruleId: rule.id, at: best.outAt },
          ),
        );
      } else {
        rests.push({ ...base, state: 'missed', takenMs: 0, remainingMs: 0 });
        warnings.push(
          warning(
            'REST_MISSED',
            'violation',
            `${label} passed every eligible checkpoint without taking the ${describe(rule, req)}.`,
            {
              bib: team.bib,
              ruleId: rule.id,
            },
          ),
        );
      }
      continue;
    }

    if (rule.kind === 'cumulative') {
      const minStop = (rule.minStopMinutes ?? 0) * MINUTE;
      let done = 0;
      for (const v of stops) {
        if (!completed(v) || !restAllowedAt(rule, cps, v.index)) continue;
        const len = stopLen(v)!;
        if (len < minStop) continue;
        done += len;
        v.restRuleIds.push(rule.id);
      }
      if (done >= req) {
        rests.push({ ...base, state: 'done', takenMs: done, remainingMs: 0 });
        continue;
      }
      if (hereEligible) {
        const elapsed = now - inProgress!.inAt!;
        const need = Math.max(req - done, minStop);
        const s: RestStatus = {
          ...base,
          state: 'resting',
          checkpointId: inProgress!.checkpointId,
          takenMs: done + elapsed,
          startedAt: inProgress!.inAt,
          eligibleAt: inProgress!.inAt! + need,
          remainingMs: Math.max(0, req - done - elapsed),
          mandatoryHere: !ahead,
        };
        inProgress!.restRuleIds.push(rule.id);
        rests.push(s);
        current.push(s);
        if (ahead) owedLater += req - done;
        continue;
      }
      if (ahead || notStarted || exited) {
        rests.push({ ...base, state: 'owed', takenMs: done, remainingMs: req - done });
        owedLater += req - done;
        continue;
      }
      const shortBy = req - done;
      rests.push({
        ...base,
        state: done > 0 ? 'short' : 'missed',
        takenMs: done,
        shortByMs: shortBy,
        makeUpMs: multiplier !== undefined ? shortBy * multiplier : undefined,
        remainingMs: 0,
      });
      warnings.push(
        warning(
          'REST_MISSED',
          'violation',
          `${label} rested ${formatDuration(done)} of the required ${describe(rule, req)}: ${formatDuration(shortBy)} short.`,
          { bib: team.bib, ruleId: rule.id },
        ),
      );
      continue;
    }

    // kind === 'each'
    let worst = 0;
    for (const v of stops) {
      if (!completed(v) || !restAllowedAt(rule, cps, v.index)) continue;
      v.restRuleIds.push(rule.id);
      const len = stopLen(v)!;
      if (len < req) {
        worst = Math.max(worst, req - len);
        const cp = cps[v.index]!;
        warnings.push(
          warning(
            'REST_SHORT',
            'violation',
            `${label} stopped ${formatDuration(len)} at ${cp.name}; the ${rule.label} requires ${formatDuration(req)}.`,
            { bib: team.bib, checkpointId: cp.id, ruleId: rule.id, at: v.outAt, recordIds: [v.outRecordId!] },
          ),
        );
      }
    }
    let aheadCount = 0;
    for (let i = posIndex + 1; i < finishIndex; i++) if (restAllowedAt(rule, cps, i)) aheadCount++;
    if (notStarted) aheadCount = cps.filter((_, i) => restAllowedAt(rule, cps, i)).length;
    let entry: RestStatus | undefined;
    if (hereEligible) {
      inProgress!.restRuleIds.push(rule.id);
      entry = {
        ...base,
        state: 'resting',
        checkpointId: inProgress!.checkpointId,
        takenMs: now - inProgress!.inAt!,
        startedAt: inProgress!.inAt,
        eligibleAt: inProgress!.inAt! + req,
        remainingMs: Math.max(0, inProgress!.inAt! + req - now),
        mandatoryHere: true,
      };
      current.push(entry);
    }
    const laterOwed = aheadCount * req;
    owedLater += laterOwed;
    if (worst > 0) {
      rests.push({
        ...base,
        state: 'short',
        takenMs: 0,
        shortByMs: worst,
        remainingMs: (entry?.remainingMs ?? 0) + laterOwed,
      });
    } else if (entry) {
      rests.push({ ...entry, remainingMs: entry.remainingMs + laterOwed });
    } else if (aheadCount > 0) {
      rests.push({ ...base, state: 'owed', takenMs: 0, remainingMs: laterOwed });
    } else {
      rests.push({ ...base, state: 'done', takenMs: 0, remainingMs: 0 });
    }
  }

  let currentStop: CurrentStop | undefined;
  let projectedDeparture = position?.at ?? now;
  if (inProgress) {
    const required = current.filter((s) => s.mandatoryHere);
    const potential = current.filter((s) => !s.mandatoryHere);
    const eligibleAt = required.length ? Math.max(...required.map((s) => s.eligibleAt!)) : undefined;
    currentStop = {
      checkpointId: inProgress.checkpointId,
      since: inProgress.inAt!,
      elapsedMs: Math.max(0, now - inProgress.inAt!),
      eligibleAt,
      required,
      potential,
    };
    projectedDeparture = Math.max(inProgress.inAt!, eligibleAt ?? inProgress.inAt!);
  }
  return { rests, warnings, currentStop, projectedDeparture, owedLater };
}

const GROUP: Record<TeamStatus, number> = {
  finished: 0,
  'on-trail': 1,
  'in-checkpoint': 1,
  'not-started': 2,
  withdrawn: 3,
  scratched: 3,
  disqualified: 4,
};

function rank(results: TeamResult[], sort: 'position' | 'adjusted'): TeamResult[] {
  const sorted = results.slice().sort((a, b) => {
    const g = GROUP[a.status] - GROUP[b.status];
    if (g !== 0) return g;
    switch (GROUP[a.status]) {
      case 0:
        return (a.raceTimeMs ?? 0) - (b.raceTimeMs ?? 0) || (a.finishAt ?? 0) - (b.finishAt ?? 0) || a.bib - b.bib;
      case 1: {
        const pa = a.position!;
        const pb = b.position!;
        if (pa.index !== pb.index) return pb.index - pa.index;
        if (sort === 'adjusted') {
          return (a.adjustedMs ?? 0) - (b.adjustedMs ?? 0) || a.bib - b.bib;
        }
        if (pa.phase !== pb.phase) return pa.phase === 'out' ? -1 : 1;
        return pa.at - pb.at || a.bib - b.bib;
      }
      case 2:
        return a.startPosition - b.startPosition;
      default:
        return a.status.localeCompare(b.status) || a.bib - b.bib;
    }
  });
  let rankNo = 0;
  let prevFinish: number | undefined;
  sorted.forEach((r, i) => {
    if (r.status === 'finished') {
      if (prevFinish !== undefined && r.raceTimeMs === prevFinish) {
        r.rank = sorted[i - 1]!.rank;
      } else {
        r.rank = i + 1;
      }
      prevFinish = r.raceTimeMs;
      rankNo = i + 1;
    } else if (r.status === 'on-trail' || r.status === 'in-checkpoint') {
      rankNo += 1;
      r.rank = rankNo;
    }
  });
  return sorted;
}
