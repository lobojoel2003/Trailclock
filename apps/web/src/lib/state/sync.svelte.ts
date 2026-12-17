import { browser } from '$app/env';
import { hubVectorKey, syncWithHub, SyncError, type Vector } from '@trailclock/sync';
import { app, APP_VERSION } from './app.svelte';

const TICK_MS = 15_000;
const MAX_BACKOFF_MS = 5 * 60_000;

export interface SyncLogEntry {
  at: number;
  ok: boolean;
  message: string;
}

/** Keeps the active race in step with the hub whenever a link is available. */
class SyncManager {
  status = $state<'off' | 'idle' | 'syncing' | 'error' | 'offline'>('off');
  online = $state(browser ? navigator.onLine : true);
  lastSyncAt = $state<number | null>(null);
  lastError = $state('');
  /** Events on this device that the hub has not confirmed. */
  pending = $state(0);
  /** Hub clock minus device clock. */
  clockOffsetMs = $state<number | null>(null);
  log = $state<SyncLogEntry[]>([]);

  private failures = 0;
  private nextAttemptAt = 0;
  private soon?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private started = false;

  get configured(): boolean {
    return Boolean(app.hub.url && app.raceId);
  }

  start(): void {
    if (this.started || !browser) return;
    this.started = true;
    window.addEventListener('online', () => {
      this.online = true;
      this.nextAttemptAt = 0;
      this.schedule(500);
    });
    window.addEventListener('offline', () => {
      this.online = false;
      this.refreshStatus();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.schedule(500);
    });
    app.onWrite(() => {
      void this.updatePending();
      this.schedule(1_500);
    });
    setInterval(() => void this.tick(), TICK_MS);
    void this.updatePending();
    this.refreshStatus();
    this.schedule(1_000);
  }

  private refreshStatus(): void {
    if (this.status === 'syncing') return;
    if (!this.configured) this.status = 'off';
    else if (!this.online) this.status = 'offline';
    else if (this.lastError) this.status = 'error';
    else this.status = 'idle';
  }

  private schedule(delay: number): void {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.tick(), delay);
  }

  private async tick(): Promise<void> {
    if (!this.configured || !app.hub.auto || !this.online) return this.refreshStatus();
    if (Date.now() < this.nextAttemptAt) return;
    await this.syncNow();
  }

  async updatePending(): Promise<void> {
    if (!app.raceId || app.phase !== 'ready') {
      this.pending = 0;
      return;
    }
    const vector = app.hub.url ? ((await app.store.getMeta<Vector>(hubVectorKey(app.hub.url, app.raceId))) ?? {}) : {};
    this.pending = await app.store.countMissing(app.raceId, vector);
  }

  /** Sync now. Resolves when done; never throws. */
  syncNow(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = undefined));
    return this.running;
  }

  private async run(): Promise<void> {
    if (!this.configured) return this.refreshStatus();
    const race = app.raceId!;
    this.status = 'syncing';
    try {
      const result = await syncWithHub({
        replica: app.replica,
        race,
        url: app.hub.url,
        token: app.hub.token || undefined,
        app: `trailclock-web/${APP_VERSION}`,
        timeoutMs: 45_000,
      });
      if (result.received) await app.refreshEvents();
      await app.refreshRaces();
      this.failures = 0;
      this.nextAttemptAt = 0;
      this.lastError = '';
      this.lastSyncAt = Date.now();
      this.clockOffsetMs = result.clockOffsetMs;
      if (result.sent || result.received || this.log.length === 0) {
        this.push(
          true,
          `Sent ${result.sent}, received ${result.received}${result.rejected.length ? `, ${result.rejected.length} rejected` : ''}.`,
        );
      }
    } catch (err) {
      this.failures += 1;
      const wait = Math.min(MAX_BACKOFF_MS, 5_000 * 2 ** (this.failures - 1));
      this.nextAttemptAt = Date.now() + wait;
      this.lastError = err instanceof SyncError || err instanceof Error ? err.message : String(err);
      this.push(false, this.lastError);
    } finally {
      this.status = 'idle';
      await this.updatePending();
      this.refreshStatus();
    }
  }

  private push(ok: boolean, message: string): void {
    this.log = [{ at: Date.now(), ok, message }, ...this.log].slice(0, 30);
  }
}

export const sync = new SyncManager();
