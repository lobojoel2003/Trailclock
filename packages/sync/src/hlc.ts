/**
 * Hybrid logical clock (HLC) timestamps.
 *
 * Encoded as `wall-counter-node` with fixed-width base-36 parts so that plain
 * string comparison gives causal order: an event created after a device has
 * seen another event always sorts after it, even when device clocks disagree.
 */

export interface Hlc {
  wall: number;
  counter: number;
  node: string;
}

const WALL_WIDTH = 9;
const COUNTER_WIDTH = 4;
const MAX_COUNTER = 36 ** COUNTER_WIDTH - 1;

export function encodeHlc(h: Hlc): string {
  return `${h.wall.toString(36).padStart(WALL_WIDTH, '0')}-${h.counter
    .toString(36)
    .padStart(COUNTER_WIDTH, '0')}-${h.node}`;
}

export function decodeHlc(text: string): Hlc {
  const m = /^([0-9a-z]{9})-([0-9a-z]{4})-([0-9a-z]{1,16})$/.exec(text);
  if (!m) throw new Error(`Invalid HLC timestamp "${text}"`);
  return { wall: parseInt(m[1]!, 36), counter: parseInt(m[2]!, 36), node: m[3]! };
}

export function isHlc(text: unknown): text is string {
  return typeof text === 'string' && /^[0-9a-z]{9}-[0-9a-z]{4}-[0-9a-z]{1,16}$/.test(text);
}

/** A per-device hybrid logical clock. */
export class HlcClock {
  private wall = 0;
  private counter = 0;

  constructor(
    readonly node: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Timestamp for a new local event. */
  tick(): string {
    const pt = this.now();
    if (pt > this.wall) {
      this.wall = pt;
      this.counter = 0;
    } else {
      this.bump();
    }
    return encodeHlc({ wall: this.wall, counter: this.counter, node: this.node });
  }

  /** Merge a timestamp seen on another device so later local events sort after it. */
  receive(remote: string): void {
    const r = decodeHlc(remote);
    const pt = this.now();
    const wall = Math.max(this.wall, r.wall, pt);
    if (wall === this.wall && wall === r.wall) {
      this.counter = Math.max(this.counter, r.counter);
      this.wall = wall;
      this.bump();
    } else if (wall === this.wall) {
      this.bump();
    } else if (wall === r.wall) {
      this.wall = wall;
      this.counter = r.counter;
      this.bump();
    } else {
      this.wall = wall;
      this.counter = 0;
    }
  }

  private bump(): void {
    if (this.counter >= MAX_COUNTER) {
      this.wall += 1;
      this.counter = 0;
    } else {
      this.counter += 1;
    }
  }
}
