import { eventId, type EventInput, type TrailEvent } from './events.js';
import { HlcClock } from './hlc.js';
import type { EventStore } from './store.js';

/**
 * A device's view of the log: creates local events with sequence numbers and
 * HLC timestamps, and merges events received from other devices.
 */
export class Replica {
  readonly clock: HlcClock;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly store: EventStore,
    readonly node: string,
    public by?: string,
    now: () => number = Date.now,
  ) {
    this.clock = new HlcClock(node, now);
  }

  /** Make the clock aware of every stored event (call once after opening the store). */
  async warmUp(races: string[]): Promise<void> {
    for (const race of races) {
      const events = await this.store.events(race);
      const last = events.at(-1);
      if (last) this.clock.receive(last.hlc);
    }
  }

  /** Append new local events to a race, atomically assigning sequence numbers. */
  append(race: string, inputs: EventInput[]): Promise<TrailEvent[]> {
    const run = async () => {
      let seq = await this.store.nextSeq(race, this.node);
      const events = inputs.map((input) => {
        const e = {
          id: eventId(this.node, seq),
          race,
          node: this.node,
          seq,
          hlc: this.clock.tick(),
          type: input.type,
          data: input.data,
          ...(this.by ? { by: this.by } : {}),
        } as TrailEvent;
        seq += 1;
        return e;
      });
      await this.store.insert(events);
      return events;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Merge events from elsewhere. Returns the ones that were new here. */
  async merge(events: TrailEvent[]): Promise<TrailEvent[]> {
    for (const e of events) this.clock.receive(e.hlc);
    return this.store.insert(events);
  }
}
