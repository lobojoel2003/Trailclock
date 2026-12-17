import { browser } from '$app/env';
import { evaluateRace, getPreset, type RaceConfig, type RaceEvaluation, type StandingsSort } from '@trailclock/rules';
import {
  EventStore,
  Replica,
  materialize,
  newRaceId,
  randomNodeId,
  type EventInput,
  type RaceState,
  type RaceSummary,
  type TrailEvent,
} from '@trailclock/sync';
import { DatabaseLockedError, WorkerDriver } from '#lib/db/worker-driver.ts';

export interface HubSettings {
  url: string;
  token: string;
  auto: boolean;
}

export type Theme = 'system' | 'light' | 'dark';

class Clock {
  /** Ticks every second, for countdowns. */
  now = $state(Date.now());
  /** Ticks every five seconds, for standings. */
  slow = $state(Date.now());

  constructor() {
    if (!browser) return;
    setInterval(() => (this.now = Date.now()), 1_000);
    setInterval(() => (this.slow = Date.now()), 5_000);
  }
}

export const clock = new Clock();

export const APP_VERSION = __APP_VERSION__;
export const APP_BUILD = __APP_BUILD__;
export const APP_COMMIT = __APP_COMMIT__;

class AppState {
  phase = $state<'loading' | 'ready' | 'locked' | 'error'>('loading');
  errorMessage = $state('');
  storage = $state<{ mode: string; sqlite: string; persisted: boolean | null }>({
    mode: '',
    sqlite: '',
    persisted: null,
  });
  node = $state('');
  deviceLabel = $state('');
  hub = $state<HubSettings>({ url: '', token: '', auto: true });
  races = $state<RaceSummary[]>([]);
  raceId = $state<string | null>(null);
  checkpointId = $state<string | null>(null);
  sort = $state<StandingsSort>('position');
  theme = $state<Theme>('system');
  events = $state.raw<TrailEvent[]>([]);

  race: RaceState | null = $derived(this.raceId ? materialize(this.raceId, this.events) : null);
  config: RaceConfig | null = $derived(this.race?.config ?? null);
  evaluation: RaceEvaluation | null = $derived.by(() => {
    const r = this.race;
    if (!r?.config) return null;
    return evaluateRace(r.config, r.teams, r.records, { now: clock.slow, sort: this.sort });
  });

  store!: EventStore;
  replica!: Replica;
  driver!: WorkerDriver;
  private writeListeners: (() => void)[] = [];
  private started?: Promise<void>;

  init(): Promise<void> {
    this.started ??= this.boot();
    return this.started;
  }

  private async boot(): Promise<void> {
    try {
      this.theme = (localStorage.getItem('trailclock:theme') as Theme | null) ?? 'system';
      this.applyTheme();
      this.driver = new WorkerDriver();
      const info = await this.driver.open();
      this.store = new EventStore(this.driver);
      await this.store.init();

      let node = await this.store.getMeta<string>('node');
      if (!node) {
        node = randomNodeId();
        await this.store.setMeta('node', node);
      }
      this.node = node;
      this.deviceLabel = (await this.store.getMeta<string>('deviceLabel')) ?? '';
      this.hub = { url: '', token: '', auto: true, ...((await this.store.getMeta<HubSettings>('hub')) ?? {}) };
      this.sort = (await this.store.getMeta<StandingsSort>('sort')) ?? 'position';
      this.replica = new Replica(this.store, node, this.deviceLabel || undefined);

      const persisted = navigator.storage?.persist ? await navigator.storage.persist().catch(() => false) : null;
      this.storage = { mode: info.mode, sqlite: info.sqlite, persisted };

      await this.refreshRaces();
      await this.replica.warmUp(this.races.map((r) => r.race));
      const active = await this.store.getMeta<string>('activeRace');
      const pick = this.races.find((r) => r.race === active)?.race ?? this.races[0]?.race ?? null;
      await this.selectRace(pick);
      this.phase = 'ready';
    } catch (err) {
      if (err instanceof DatabaseLockedError) {
        this.phase = 'locked';
      } else {
        this.phase = 'error';
        this.errorMessage = (err as Error)?.message ?? String(err);
      }
    }
  }

  onWrite(listener: () => void): () => void {
    this.writeListeners.push(listener);
    return () => (this.writeListeners = this.writeListeners.filter((l) => l !== listener));
  }

  async refreshRaces(): Promise<void> {
    this.races = await this.store.races();
  }

  async refreshEvents(): Promise<void> {
    this.events = this.raceId ? await this.store.events(this.raceId) : [];
  }

  async selectRace(raceId: string | null): Promise<void> {
    this.raceId = raceId;
    await this.store.setMeta('activeRace', raceId);
    this.checkpointId = raceId ? ((await this.store.getMeta<string>(`checkpoint:${raceId}`)) ?? null) : null;
    await this.refreshEvents();
  }

  /** Record local changes to the active race. */
  async append(inputs: EventInput[]): Promise<TrailEvent[]> {
    if (!this.raceId) throw new Error('No race selected.');
    const events = await this.replica.append(this.raceId, inputs);
    this.events = [...this.events, ...events];
    void this.refreshRaces();
    for (const l of this.writeListeners) l();
    return events;
  }

  /** Merge events from a hub, a bundle or satellite messages. */
  async importEvents(events: TrailEvent[]): Promise<TrailEvent[]> {
    const fresh = await this.replica.merge(events);
    if (fresh.length) {
      await this.refreshRaces();
      if (fresh.some((e) => e.race === this.raceId)) await this.refreshEvents();
    }
    return fresh;
  }

  async createRace(input: { presetId: string; name: string; startAt: number }): Promise<string> {
    const preset = getPreset(input.presetId);
    if (!preset) throw new Error('Unknown preset');
    const raceId = newRaceId(input.name);
    const { id: _id, ...config } = preset.create({ id: raceId, startAt: input.startAt, name: input.name });
    await this.replica.append(raceId, [{ type: 'race.config', data: config }]);
    await this.refreshRaces();
    await this.selectRace(raceId);
    for (const l of this.writeListeners) l();
    return raceId;
  }

  async loadDemo(): Promise<string> {
    const { demoRace } = await import('#lib/demo.ts');
    const { raceId, events } = demoRace(Date.now());
    await this.replica.merge(events);
    await this.refreshRaces();
    await this.selectRace(raceId);
    return raceId;
  }

  async deleteLocalRace(raceId: string): Promise<void> {
    await this.store.deleteRace(raceId);
    await this.refreshRaces();
    if (this.raceId === raceId) await this.selectRace(this.races[0]?.race ?? null);
  }

  async setCheckpoint(id: string | null): Promise<void> {
    this.checkpointId = id;
    if (this.raceId) await this.store.setMeta(`checkpoint:${this.raceId}`, id);
  }

  async setDeviceLabel(label: string): Promise<void> {
    this.deviceLabel = label.trim();
    this.replica.by = this.deviceLabel || undefined;
    await this.store.setMeta('deviceLabel', this.deviceLabel);
  }

  async setHub(hub: HubSettings): Promise<void> {
    this.hub = { ...hub, url: hub.url.trim().replace(/\/+$/, '') };
    await this.store.setMeta('hub', $state.snapshot(this.hub));
  }

  async setSort(sort: StandingsSort): Promise<void> {
    this.sort = sort;
    await this.store.setMeta('sort', sort);
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    localStorage.setItem('trailclock:theme', theme);
    this.applyTheme();
  }

  private applyTheme(): void {
    if (this.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = this.theme;
  }

  cpName(id: string | undefined | null): string {
    if (!id) return '—';
    return this.config?.checkpoints.find((c) => c.id === id)?.name ?? id;
  }
}

export const app = new AppState();
