import { formatDuration, type RaceConfig, type RaceEvaluation, type TeamResult } from '@trailclock/rules';
import type { RaceState } from '@trailclock/sync';

type Cell = string | number | boolean | undefined | null;

export function toCsv(rows: Cell[][]): string {
  return (
    rows
      .map((row) =>
        row
          .map((cell) => {
            if (cell === undefined || cell === null) return '';
            const s = String(cell);
            return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}

const iso = (ms: number | undefined) => (ms === undefined ? '' : new Date(ms).toISOString());
const dur = (ms: number | undefined) => (ms === undefined ? '' : formatDuration(ms, { days: true }));
const cpName = (config: RaceConfig, id: string | undefined) =>
  config.checkpoints.find((c) => c.id === id)?.name ?? id ?? '';

export function statusText(t: TeamResult, config: RaceConfig): string {
  switch (t.status) {
    case 'finished':
      return 'Finished';
    case 'in-checkpoint':
      return `In ${cpName(config, t.position?.checkpointId)}`;
    case 'on-trail':
      return `Left ${cpName(config, t.position?.checkpointId)}`;
    case 'not-started':
      return 'Not started';
    default:
      return t.status.charAt(0).toUpperCase() + t.status.slice(1);
  }
}

/** Final or current results, one row per team. */
export function resultsCsv(evaluation: RaceEvaluation, config: RaceConfig): string {
  const rows: Cell[][] = [
    [
      'Rank',
      'Bib',
      'Musher',
      'Rookie',
      'Status',
      'Start',
      'Finish',
      'Elapsed',
      'Race time',
      'Start differential',
      'Dogs at start',
      'Dogs now/at finish',
      'Dogs dropped',
      'Mandatory rests',
      'Violations',
      'Warnings',
    ],
  ];
  for (const t of evaluation.standings) {
    rows.push([
      t.rank ?? '',
      t.bib,
      t.musher,
      t.rookie ? 'yes' : '',
      statusText(t, config),
      iso(t.startAt),
      iso(t.finishAt),
      dur(t.elapsedMs),
      t.finishAt !== undefined ? dur(t.raceTimeMs) : '',
      dur(t.differentialMs),
      t.dogsStart,
      t.dogs,
      t.dogsDropped,
      t.rests.map((r) => `${r.label}: ${r.state}`).join('; '),
      t.warnings.filter((w) => w.severity === 'violation').length,
      t.warnings.filter((w) => w.severity === 'warning').length,
    ]);
  }
  return toCsv(rows);
}

/** Checkpoint splits: one row per team per checkpoint. */
export function splitsCsv(evaluation: RaceEvaluation, config: RaceConfig): string {
  const rows: Cell[][] = [
    [
      'Bib',
      'Musher',
      'Checkpoint',
      'In',
      'Out',
      'Stop',
      'Leg time',
      'Leg distance',
      `Leg speed (${config.rules.units === 'mi' ? 'mph' : 'km/h'})`,
      'Dogs in',
      'Dogs out',
      'Dropped',
      'Vet',
      'Declared rest',
      'Notes',
    ],
  ];
  for (const t of [...evaluation.standings].sort((a, b) => a.bib - b.bib)) {
    for (const v of t.visits) {
      rows.push([
        t.bib,
        t.musher,
        cpName(config, v.checkpointId),
        iso(v.inAt),
        iso(v.outAt),
        dur(v.stopMs),
        dur(v.legMs),
        v.legDistance,
        v.legSpeed?.toFixed(2),
        v.dogsIn,
        v.dogsOut,
        v.dropped,
        v.vet ? 'yes' : '',
        v.declaredRest,
        v.notes.join(' | '),
      ]);
    }
  }
  return toCsv(rows);
}

/** Every checkpoint log entry, including voided ones, for the audit trail. */
export function logCsv(state: RaceState, config: RaceConfig): string {
  const rows: Cell[][] = [
    ['Record id', 'Time', 'Checkpoint', 'Bib', 'Kind', 'Dogs', 'Vet', 'Declared rest', 'Note', 'Recorded by', 'Voided'],
  ];
  const all = [
    ...state.records.map((r) => ({ r, voided: false })),
    ...state.voided.map((r) => ({ r, voided: true })),
  ].sort((a, b) => a.r.at - b.r.at);
  for (const { r, voided } of all) {
    rows.push([
      r.id,
      iso(r.at),
      cpName(config, r.checkpointId),
      r.bib,
      r.kind === 'in' ? 'sign-in' : 'sign-out',
      r.dogs,
      r.vet ? 'yes' : '',
      r.rest,
      r.note,
      r.by,
      voided ? 'yes' : '',
    ]);
  }
  return toCsv(rows);
}

export function download(name: string, content: BlobPart, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function fileStem(config: RaceConfig): string {
  return config.id;
}

/** Parse a roster pasted from a spreadsheet: `bib, musher[, rookie][, kennel][, hometown][, dogs]`. */
export function parseRosterCsv(
  text: string,
): { bib: number; musher: string; rookie?: boolean; kennel?: string; hometown?: string; dogsAtStart?: number }[] {
  const out: ReturnType<typeof parseRosterCsv> = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = line.split(/\t|,|;/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const bib = Number(cells[0]);
    if (!Number.isInteger(bib) || !cells[1]) continue;
    const rookie = /^(y|yes|true|1|rookie|r)$/i.test(cells[2] ?? '');
    const dogs = Number(cells[5]);
    out.push({
      bib,
      musher: cells[1],
      ...(rookie ? { rookie: true } : {}),
      ...(cells[3] ? { kennel: cells[3] } : {}),
      ...(cells[4] ? { hometown: cells[4] } : {}),
      ...(Number.isInteger(dogs) && dogs > 0 ? { dogsAtStart: dogs } : {}),
    });
  }
  return out;
}
