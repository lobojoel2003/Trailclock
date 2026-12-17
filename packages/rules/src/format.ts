const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * Format a duration for people: `"26h 05m"`, `"45m"`, `"3d 02h 10m"` (with `days`).
 * Rounds down to the minute; negative values get a leading minus sign.
 */
export function formatDuration(ms: number, opts: { days?: boolean } = {}): string {
  if (!Number.isFinite(ms)) return '—';
  const sign = ms < 0 ? '−' : '';
  let mins = Math.floor(Math.abs(ms) / MIN);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (opts.days && mins >= 24 * 60) {
    const d = Math.floor(mins / (24 * 60));
    mins -= d * 24 * 60;
    return `${sign}${d}d ${pad(Math.floor(mins / 60))}h ${pad(mins % 60)}m`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${sign}${h}h ${pad(m)}m` : `${sign}${m}m`;
}

/** Format a countdown or stopwatch: `"7:59:03"`, `"0:04:10"`. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms)) return '—';
  const sign = ms < 0 ? '−' : '';
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${sign}${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Parse a duration such as `"24h"`, `"8h 30m"`, `"1d 2h"`, `"90m"`, `"1:30"` or
 * a bare number of minutes. Returns milliseconds, or `undefined` if unparseable.
 */
export function parseDuration(text: string): number | undefined {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;
  if (/^\d+$/.test(t)) return Number(t) * MIN;
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t);
  if (clock) {
    return Number(clock[1]) * HOUR + Number(clock[2]) * MIN + Number(clock[3] ?? 0) * 1000;
  }
  const re = /(\d+(?:\.\d+)?)\s*(d|h|m|s)/g;
  let total = 0;
  let matched = '';
  for (const m of t.matchAll(re)) {
    const v = Number(m[1]);
    total += v * { d: 24 * HOUR, h: HOUR, m: MIN, s: 1000 }[m[2] as 'd' | 'h' | 'm' | 's'];
    matched += m[0];
  }
  return matched.replace(/\s/g, '') === t.replace(/\s/g, '') && matched ? total : undefined;
}

/** Format a speed in race units per hour, e.g. `"8.4 mph"` or `"12.1 km/h"`. */
export function formatSpeed(speed: number | undefined, units: 'mi' | 'km'): string {
  if (speed === undefined || !Number.isFinite(speed)) return '—';
  return `${speed.toFixed(1)} ${units === 'mi' ? 'mph' : 'km/h'}`;
}
