import { describe, expect, it } from 'vitest';
import { HlcClock, decodeHlc, encodeHlc, isHlc } from '@trailclock/sync';

describe('HlcClock', () => {
  it('encodes sortable timestamps', () => {
    const a = encodeHlc({ wall: 1_800_000_000_000, counter: 0, node: 'abc123' });
    const b = encodeHlc({ wall: 1_800_000_000_000, counter: 1, node: 'abc123' });
    const c = encodeHlc({ wall: 1_800_000_000_001, counter: 0, node: 'aaaaaa' });
    expect([c, b, a].sort()).toEqual([a, b, c]);
    expect(decodeHlc(b)).toEqual({ wall: 1_800_000_000_000, counter: 1, node: 'abc123' });
    expect(isHlc(a)).toBe(true);
    expect(isHlc('nope')).toBe(false);
    expect(() => decodeHlc('nope')).toThrow();
  });

  it('is monotonic even when the wall clock stands still or goes back', () => {
    let t = 1000;
    const clock = new HlcClock('node01', () => t);
    const a = clock.tick();
    const b = clock.tick();
    t = 500;
    const c = clock.tick();
    expect(a < b && b < c).toBe(true);
  });

  it('orders local events after any timestamp it has received', () => {
    const fast = new HlcClock('fast01', () => 10_000);
    const slow = new HlcClock('slow01', () => 1_000);
    const remote = fast.tick();
    slow.receive(remote);
    const local = slow.tick();
    expect(local > remote).toBe(true);
    expect(decodeHlc(local).wall).toBe(10_000);
  });

  it('rolls the counter over into the wall time', () => {
    const clock = new HlcClock('node01', () => 0);
    let last = '';
    for (let i = 0; i < 36 ** 4 + 2; i++) last = clock.tick();
    expect(decodeHlc(last).wall).toBe(1);
  });
});
