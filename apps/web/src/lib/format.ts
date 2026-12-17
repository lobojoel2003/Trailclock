import { formatDuration } from '@trailclock/rules';

const cache = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string | undefined, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz ?? ''}|${JSON.stringify(opts)}`;
  let f = cache.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz });
    } catch {
      f = new Intl.DateTimeFormat('en-GB', opts);
    }
    cache.set(key, f);
  }
  return f;
}

/** `14:32` */
export function fmtTime(ms: number | undefined, tz?: string): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  return fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
}

/** `14:32:07` */
export function fmtTimeSec(ms: number | undefined, tz?: string): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  return fmt(tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(ms);
}

/** `Sun 7 Mar 14:32` */
export function fmtDateTime(ms: number | undefined, tz?: string): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  return fmt(tz, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(ms);
}

/** `Sun 7 Mar 2027` */
export function fmtDate(ms: number | undefined, tz?: string): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  return fmt(tz, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(ms);
}

/** Short zone name such as `AKST`, or an empty string. */
export function zoneName(tz: string | undefined, at: number = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at);
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/** `5m ago`, `in 2h 10m`, `just now` */
export function fmtRelative(ms: number | undefined, now: number): string {
  if (ms === undefined) return '—';
  const diff = ms - now;
  if (Math.abs(diff) < 45_000) return 'just now';
  return diff < 0 ? `${formatDuration(-diff, { days: true })} ago` : `in ${formatDuration(diff, { days: true })}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for an `<input type="datetime-local">`, in the device's time zone. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fromLocalInput(value: string): number | undefined {
  if (!value) return undefined;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : undefined;
}

export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Whole seconds keep records short in satellite messages. */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000) * 1000;
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}
