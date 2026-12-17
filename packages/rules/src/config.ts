import type { CheckpointDef, RaceConfig, RestRule, TeamEntry } from './types.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const CODE_RE = /^[A-Z0-9]{2,5}$/;

/** Turn a display name into a checkpoint id, e.g. `"White Mountain"` → `"white-mountain"`. */
export function slugify(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'checkpoint'
  );
}

/** Suggest a short code for a checkpoint name, avoiding codes already in use. */
export function suggestCode(name: string, taken: Iterable<string> = []): string {
  const used = new Set(taken);
  const letters = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .toUpperCase();
  const words = letters.split(/\s+/).filter(Boolean);
  const candidates: string[] = [];
  if (words.length > 1)
    candidates.push(
      words
        .map((w) => w[0])
        .join('')
        .slice(0, 4),
    );
  const compact = letters.replace(/\s+/g, '');
  candidates.push(compact.slice(0, 3));
  if (compact.length > 3) candidates.push(compact[0]! + compact.slice(2, 4));
  candidates.push(compact.slice(0, 4));
  for (const c of candidates) {
    if (CODE_RE.test(c) && !used.has(c)) return c;
  }
  const base = (compact.slice(0, 2) || 'CP').padEnd(2, 'X');
  for (let n = 1; n < 1000; n++) {
    const c = `${base}${n}`;
    if (CODE_RE.test(c) && !used.has(c)) return c;
  }
  return 'CPX';
}

/** True when `rule` allows a rest at the checkpoint with this index. */
export function restAllowedAt(rule: RestRule, checkpoints: CheckpointDef[], index: number): boolean {
  if (index <= 0 || index >= checkpoints.length - 1) return false;
  const cp = checkpoints[index];
  if (!cp) return false;
  if (!rule.at || rule.at.length === 0) return true;
  return rule.at.some((target) =>
    target.startsWith('#') ? (cp.tags ?? []).includes(target.slice(1)) : target === cp.id,
  );
}

/** Rest rules a musher could declare when signing in at this checkpoint. */
export function declarableRests(config: RaceConfig, checkpointId: string): RestRule[] {
  const index = config.checkpoints.findIndex((c) => c.id === checkpointId);
  return config.rules.rests.filter((r) => r.kind === 'single' && restAllowedAt(r, config.checkpoints, index));
}

/** Whether a vet sign-off is required before leaving this checkpoint. */
export function vetRequiredAt(config: RaceConfig, index: number): boolean {
  if (index <= 0 || index >= config.checkpoints.length - 1) return false;
  return Boolean(config.rules.vetCheckEverywhere || config.checkpoints[index]?.vetCheck);
}

/** Cumulative distance from the start to each checkpoint (undefined once a leg is missing). */
export function cumulativeDistances(checkpoints: CheckpointDef[]): (number | undefined)[] {
  let total: number | undefined = 0;
  return checkpoints.map((cp, i) => {
    if (i === 0) return 0;
    total = total === undefined || cp.distanceFromPrev === undefined ? undefined : total + cp.distanceFromPrev;
    return total;
  });
}

/** Total course length, if every leg has a distance. */
export function courseLength(checkpoints: CheckpointDef[]): number | undefined {
  return cumulativeDistances(checkpoints).at(-1);
}

/** Scheduled start time for each team, keyed by bib. */
export function scheduledStarts(config: RaceConfig, teams: TeamEntry[]): Map<number, number> {
  const out = new Map<number, number>();
  const order = startOrder(teams);
  const interval = config.rules.start.mode === 'interval' ? config.rules.start.intervalMinutes * MINUTE : 0;
  order.forEach((team, i) => out.set(team.bib, config.startAt + i * interval));
  return out;
}

/**
 * Teams in start order. A team's start position defaults to its place in the
 * roster; an explicit position wins ties against an implicit one.
 */
export function startOrder(teams: TeamEntry[]): TeamEntry[] {
  return teams
    .map((t, i) => ({ t, i, key: t.startPosition ?? i + 1 }))
    .sort((a, b) => {
      if (a.key !== b.key) return a.key - b.key;
      const ea = a.t.startPosition !== undefined ? 0 : 1;
      const eb = b.t.startPosition !== undefined ? 0 : 1;
      return ea - eb || a.i - b.i;
    })
    .map(({ t }) => t);
}

/** Validate a race configuration. Returns an empty list when it is usable. */
export function validateRaceConfig(config: RaceConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (path: string, message: string) => issues.push({ path, message, severity: 'error' });
  const warn = (path: string, message: string) => issues.push({ path, message, severity: 'warning' });

  if (!config.name?.trim()) err('name', 'Race name is required.');
  if (!Number.isFinite(config.startAt)) err('startAt', 'Start time is required.');

  const cps = config.checkpoints ?? [];
  if (cps.length < 2) err('checkpoints', 'A course needs at least a start and a finish.');
  const ids = new Set<string>();
  const codes = new Set<string>();
  const tags = new Set<string>();
  cps.forEach((cp, i) => {
    const p = `checkpoints[${i}]`;
    if (!ID_RE.test(cp.id)) err(`${p}.id`, `Checkpoint id "${cp.id}" must be lowercase letters, digits and dashes.`);
    if (ids.has(cp.id)) err(`${p}.id`, `Checkpoint id "${cp.id}" is used twice.`);
    ids.add(cp.id);
    if (!CODE_RE.test(cp.code)) err(`${p}.code`, `Code "${cp.code}" must be 2–5 capital letters or digits.`);
    if (codes.has(cp.code)) err(`${p}.code`, `Code "${cp.code}" is used twice.`);
    codes.add(cp.code);
    if (!cp.name?.trim()) err(`${p}.name`, 'Checkpoint name is required.');
    if (cp.distanceFromPrev !== undefined && !(cp.distanceFromPrev >= 0))
      err(`${p}.distanceFromPrev`, 'Distance must be zero or more.');
    (cp.tags ?? []).forEach((t) => tags.add(t));
  });

  const { rules } = config;
  if (!rules) {
    err('rules', 'Rules are required.');
    return issues;
  }
  if (rules.units !== 'mi' && rules.units !== 'km') err('rules.units', 'Units must be "mi" or "km".');
  if (rules.start.mode !== 'interval' && rules.start.mode !== 'mass')
    err('rules.start.mode', 'Start mode must be "interval" or "mass".');
  if (rules.start.mode === 'interval' && !(rules.start.intervalMinutes > 0))
    err('rules.start.intervalMinutes', 'Interval starts need a positive interval.');

  const ruleIds = new Set<string>();
  rules.rests.forEach((r, i) => {
    const p = `rules.rests[${i}]`;
    if (!ID_RE.test(r.id)) err(`${p}.id`, `Rest id "${r.id}" must be lowercase letters, digits and dashes.`);
    if (ruleIds.has(r.id)) err(`${p}.id`, `Rest id "${r.id}" is used twice.`);
    ruleIds.add(r.id);
    if (!r.label?.trim()) err(`${p}.label`, 'Rest label is required.');
    if (!['single', 'cumulative', 'each'].includes(r.kind)) err(`${p}.kind`, `Unknown rest kind "${r.kind}".`);
    if (!(r.minutes > 0)) err(`${p}.minutes`, 'Rest length must be positive.');
    for (const target of r.at ?? []) {
      if (target.startsWith('#')) {
        if (!tags.has(target.slice(1))) warn(`${p}.at`, `No checkpoint is tagged "${target.slice(1)}".`);
      } else if (!ids.has(target)) {
        err(`${p}.at`, `Unknown checkpoint "${target}".`);
      } else {
        const idx = cps.findIndex((c) => c.id === target);
        if (idx === 0 || idx === cps.length - 1) err(`${p}.at`, 'Rests cannot be taken at the start or the finish.');
      }
    }
    if (r.addStartDifferential && rules.start.mode === 'mass')
      warn(`${p}.addStartDifferential`, 'Mass starts have no start differential.');
    if (r.minStopMinutes !== undefined && r.kind !== 'cumulative')
      warn(`${p}.minStopMinutes`, 'Minimum stop length only applies to cumulative rests.');
  });
  if (rules.rests.filter((r) => r.addStartDifferential).length > 1)
    warn('rules.rests', 'The start differential is added to more than one rest.');

  const d = rules.dogs;
  if (d.minStart !== undefined && d.maxStart !== undefined && d.minStart > d.maxStart)
    err('rules.dogs', 'Minimum dogs at the start is larger than the maximum.');
  if (d.minFinish !== undefined && d.maxStart !== undefined && d.minFinish > d.maxStart)
    err('rules.dogs', 'Minimum dogs at the finish is larger than the start maximum.');
  if (rules.shortRestMakeUpMultiplier !== undefined && !(rules.shortRestMakeUpMultiplier >= 0))
    err('rules.shortRestMakeUpMultiplier', 'Make-up multiplier must be zero or more.');
  return issues;
}

/** Validate a roster. */
export function validateTeams(teams: TeamEntry[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const bibs = new Set<number>();
  teams.forEach((t, i) => {
    const p = `teams[${i}]`;
    if (!Number.isInteger(t.bib) || t.bib < 0 || t.bib > 9999)
      issues.push({ path: `${p}.bib`, message: `Bib "${t.bib}" must be a whole number.`, severity: 'error' });
    if (bibs.has(t.bib)) issues.push({ path: `${p}.bib`, message: `Bib ${t.bib} is used twice.`, severity: 'error' });
    bibs.add(t.bib);
    if (!t.musher?.trim()) issues.push({ path: `${p}.musher`, message: 'Musher name is required.', severity: 'error' });
  });
  return issues;
}
