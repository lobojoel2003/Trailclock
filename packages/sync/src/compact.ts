import type { RaceConfig } from '@trailclock/rules';
import { decodeHlc, encodeHlc } from './hlc.js';
import { eventId, NODE_RE, parseEvent, RACE_RE, type TrailEvent } from './events.js';

/**
 * Compact text codec for satellite messengers and SMS (160 characters).
 *
 * A message looks like
 *
 *     TC1 boreal-ridge-300-k3f9 k3f9ab 12.lq7x2kq0,I,FRG,7,0,11,v;13.lq7x9f00,O,FRG,7,0,11*4h
 *
 * `TC1`, the race id and the device id, then `;`-separated items, then `*`
 * and a two-character checksum that catches typing mistakes. Each item keeps
 * the event's sequence number and HLC, so a message imported at the hub and
 * the same event synced later over the internet are recognised as one event.
 *
 * Items:
 * - `seq.hlc,I|O,CODE,bib,atOffset,dogs,flags[,note]` – sign-in / sign-out
 *   (flags: `v` vet signed, `r=<restId>` declared rest)
 * - `seq.hlc,X,target,0|1[,reason]` – void (1) or restore (0) a record
 * - `seq.hlc,S,bib,a|s|w|d,atOffset[,reason]` – team status
 * - `seq.hlc,E,target,field=value,...` – amend a record (t, d, v, r, n, k, b, c)
 *
 * `atOffset` is the HLC wall time minus the record time, in base-36 seconds
 * (with `.mmm` milliseconds when needed), so the codec is lossless.
 */

const PREFIX = 'TC1';
const STATUS_CODES = { active: 'a', scratched: 's', withdrawn: 'w', disqualified: 'd' } as const;
const STATUS_FROM: Record<string, keyof typeof STATUS_CODES> = {
  a: 'active',
  s: 'scratched',
  w: 'withdrawn',
  d: 'disqualified',
};

function checksum(text: string): string {
  let a = 1;
  let b = 0;
  for (let i = 0; i < text.length; i++) {
    a = (a + text.charCodeAt(i)) % 1291;
    b = (b + a) % 1291;
  }
  return ((a * 31 + b) % 1296).toString(36).padStart(2, '0');
}

const esc = (s: string) => s.replace(/[%;,*\n\r]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
const unesc = (s: string) => s.replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
/** Milliseconds as base-36 seconds with an optional `.mmm` part, e.g. `61500` → `"1p.500"`. */
function encodeMs(ms: number): string {
  const abs = Math.abs(Math.round(ms));
  const frac = abs % 1000;
  return `${ms < 0 ? '-' : ''}${Math.floor(abs / 1000).toString(36)}${frac ? `.${String(frac).padStart(3, '0')}` : ''}`;
}

function decodeMs(text: string): number {
  const m = /^(-?)([0-9a-z]+)(?:\.(\d{3}))?$/.exec(text);
  if (!m) throw new Error(`bad time "${text}"`);
  const abs = parseInt(m[2]!, 36) * 1000 + Number(m[3] ?? 0);
  return m[1] ? -abs : abs;
}

function compactHlc(hlc: string): string {
  const h = decodeHlc(hlc);
  return h.counter ? `${h.wall.toString(36)}.${h.counter.toString(36)}` : h.wall.toString(36);
}

function expandHlc(text: string, node: string): string {
  const [wall, counter] = text.split('.');
  return encodeHlc({ wall: parseInt(wall!, 36), counter: counter ? parseInt(counter, 36) : 0, node });
}

function encodeItem(e: TrailEvent, config: RaceConfig): string | undefined {
  const wall = decodeHlc(e.hlc).wall;
  const head = `${e.seq}.${compactHlc(e.hlc)}`;
  const offset = (at: number) => encodeMs(wall - at);
  const codeOf = (id: string) => config.checkpoints.find((c) => c.id === id)?.code;
  switch (e.type) {
    case 'record.add': {
      const code = codeOf(e.data.checkpointId);
      if (!code) return undefined;
      const flags = [e.data.vet ? 'v' : '', e.data.rest ? `r=${esc(e.data.rest)}` : ''].filter(Boolean).join(' ');
      const parts = [
        head,
        e.data.kind === 'in' ? 'I' : 'O',
        code,
        e.data.bib,
        offset(e.data.at),
        e.data.dogs ?? '',
        flags,
      ];
      if (e.data.note) parts.push(esc(e.data.note));
      return parts.join(',').replace(/,+$/, '');
    }
    case 'record.void': {
      const parts = [head, 'X', e.data.target, e.data.voided ? '1' : '0'];
      if (e.data.reason) parts.push(esc(e.data.reason));
      return parts.join(',');
    }
    case 'record.amend': {
      const fields: string[] = [];
      for (const [k, v] of Object.entries(e.data.patch)) {
        const val = v === null || v === undefined ? '' : v;
        switch (k) {
          case 'at':
            fields.push(`t=${val === '' ? '' : encodeMs(val as number)}`);
            break;
          case 'dogs':
            fields.push(`d=${val}`);
            break;
          case 'vet':
            fields.push(`v=${val === '' ? '' : val ? 1 : 0}`);
            break;
          case 'rest':
            fields.push(`r=${esc(String(val))}`);
            break;
          case 'note':
            fields.push(`n=${esc(String(val))}`);
            break;
          case 'kind':
            fields.push(`k=${val === 'in' ? 'i' : 'o'}`);
            break;
          case 'bib':
            fields.push(`b=${val}`);
            break;
          case 'checkpointId': {
            const code = codeOf(String(val));
            if (!code) return undefined;
            fields.push(`c=${code}`);
            break;
          }
        }
      }
      return [head, 'E', e.data.target, ...fields].join(',');
    }
    case 'team.upsert': {
      const keys = Object.keys(e.data).filter((k) => k !== 'bib');
      if (!e.data.status || keys.some((k) => !['status', 'statusAt', 'statusReason'].includes(k))) return undefined;
      const parts = [head, 'S', e.data.bib, STATUS_CODES[e.data.status], offset(e.data.statusAt ?? wall)];
      if (e.data.statusReason) parts.push(esc(e.data.statusReason));
      return parts.join(',');
    }
    default:
      return undefined;
  }
}

export interface EncodeResult {
  messages: string[];
  /** Events that cannot travel by message (race setup, roster edits). */
  skipped: TrailEvent[];
}

/**
 * Pack events from one device into as few messages as possible.
 * Events from other devices are skipped: each device sends its own.
 */
export function encodeMessages(events: TrailEvent[], config: RaceConfig, maxLength = 160): EncodeResult {
  const messages: string[] = [];
  const skipped: TrailEvent[] = [];
  const byNode = new Map<string, TrailEvent[]>();
  for (const e of events) {
    const list = byNode.get(e.node);
    if (list) list.push(e);
    else byNode.set(e.node, [e]);
  }
  for (const [node, list] of byNode) {
    const header = `${PREFIX} ${config.id} ${node} `;
    let items: string[] = [];
    const flush = () => {
      if (!items.length) return;
      const body = header + items.join(';');
      messages.push(`${body}*${checksum(body)}`);
      items = [];
    };
    for (const e of list.sort((a, b) => a.seq - b.seq)) {
      const item = encodeItem(e, config);
      if (!item) {
        skipped.push(e);
        continue;
      }
      if (header.length + item.length + 3 > maxLength) {
        skipped.push(e);
        continue;
      }
      const candidate = header + [...items, item].join(';') + '*00';
      if (candidate.length > maxLength) flush();
      items.push(item);
    }
    flush();
  }
  return { messages, skipped };
}

export interface DecodeResult {
  events: TrailEvent[];
  errors: string[];
  /** Number of messages found in the text. */
  messages: number;
}

/**
 * Find and decode every Trailclock message in a block of text (for example a
 * pasted email or SMS thread). Messages for other races are reported as errors.
 */
export function decodeMessages(text: string, config: RaceConfig): DecodeResult {
  const events: TrailEvent[] = [];
  const errors: string[] = [];
  const re = /TC1 ([a-z0-9-]+) ([0-9a-z]+) ([^*\n]*)\*([0-9a-z]{2})/g;
  let count = 0;
  for (const m of text.matchAll(re)) {
    count += 1;
    const [whole, race, node, body, check] = m as unknown as [string, string, string, string, string];
    const signed = whole.slice(0, whole.lastIndexOf('*'));
    if (checksum(signed) !== check) {
      errors.push(`Message ${count}: checksum mismatch — check for typing mistakes.`);
      continue;
    }
    if (!RACE_RE.test(race) || !NODE_RE.test(node)) {
      errors.push(`Message ${count}: bad header.`);
      continue;
    }
    if (race !== config.id) {
      errors.push(`Message ${count}: for race "${race}", not "${config.id}".`);
      continue;
    }
    for (const item of body.split(';').filter(Boolean)) {
      try {
        const e = decodeItem(item, race, node, config);
        const parsed = parseEvent(e);
        if ('error' in parsed) errors.push(`Message ${count}: ${parsed.error} in "${item}".`);
        else events.push(parsed.event);
      } catch (err) {
        errors.push(`Message ${count}: ${(err as Error).message} in "${item}".`);
      }
    }
  }
  return { events, errors, messages: count };
}

function decodeItem(item: string, race: string, node: string, config: RaceConfig): TrailEvent {
  const parts = item.split(',');
  const [head, type] = parts;
  const hm = /^(\d+)\.([0-9a-z]+(?:\.[0-9a-z]+)?)$/.exec(head ?? '');
  if (!hm) throw new Error('bad sequence or time');
  const seq = Number(hm[1]);
  const hlc = expandHlc(hm[2]!, node);
  const wall = decodeHlc(hlc).wall;
  const base = { id: eventId(node, seq), race, node, seq, hlc };
  const cpByCode = (code: string) => {
    const cp = config.checkpoints.find((c) => c.code === code);
    if (!cp) throw new Error(`unknown checkpoint code ${code}`);
    return cp.id;
  };
  const at = (offset: string) => wall - decodeMs(offset);

  switch (type) {
    case 'I':
    case 'O': {
      const [, , code, bib, offset, dogs, flags, note] = parts;
      const data: Record<string, unknown> = {
        checkpointId: cpByCode(code ?? ''),
        bib: Number(bib),
        kind: type === 'I' ? 'in' : 'out',
        at: at(offset ?? '0'),
      };
      if (dogs) data.dogs = Number(dogs);
      for (const flag of (flags ?? '').split(' ').filter(Boolean)) {
        if (flag === 'v') data.vet = true;
        else if (flag.startsWith('r=')) data.rest = unesc(flag.slice(2));
      }
      if (note) data.note = unesc(note);
      return { ...base, type: 'record.add', data } as TrailEvent;
    }
    case 'X': {
      const [, , target, voided, reason] = parts;
      const data: Record<string, unknown> = { target, voided: voided === '1' };
      if (reason) data.reason = unesc(reason);
      return { ...base, type: 'record.void', data } as TrailEvent;
    }
    case 'S': {
      const [, , bib, code, offset, reason] = parts;
      const status = STATUS_FROM[code ?? ''];
      if (!status) throw new Error('unknown status');
      const data: Record<string, unknown> = { bib: Number(bib), status, statusAt: at(offset ?? '0') };
      if (reason) data.statusReason = unesc(reason);
      return { ...base, type: 'team.upsert', data } as TrailEvent;
    }
    case 'E': {
      const [, , target, ...fields] = parts;
      const patch: Record<string, unknown> = {};
      for (const f of fields) {
        const eq = f.indexOf('=');
        const k = f.slice(0, eq);
        const v = f.slice(eq + 1);
        switch (k) {
          case 't':
            patch.at = v === '' ? null : decodeMs(v);
            break;
          case 'd':
            patch.dogs = v === '' ? null : Number(v);
            break;
          case 'v':
            patch.vet = v === '' ? null : v === '1';
            break;
          case 'r':
            patch.rest = v === '' ? null : unesc(v);
            break;
          case 'n':
            patch.note = v === '' ? null : unesc(v);
            break;
          case 'k':
            patch.kind = v === 'i' ? 'in' : 'out';
            break;
          case 'b':
            patch.bib = Number(v);
            break;
          case 'c':
            patch.checkpointId = cpByCode(v);
            break;
          default:
            throw new Error(`unknown field ${k}`);
        }
      }
      return { ...base, type: 'record.amend', data: { target, patch } } as TrailEvent;
    }
    default:
      throw new Error(`unknown item type ${type}`);
  }
}
