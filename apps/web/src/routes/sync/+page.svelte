<script lang="ts">
  import {
    bundleFileName,
    createBundle,
    decodeMessages,
    encodeMessages,
    hubVectorKey,
    parseBundle,
    type RaceSummary,
    type Vector,
  } from '@trailclock/sync';
  import { formatDuration } from '@trailclock/rules';
  import { app, clock, APP_BUILD, APP_COMMIT, APP_VERSION } from '#lib/state/app.svelte.ts';
  import { sync } from '#lib/state/sync.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { download } from '#lib/export.ts';
  import { fmtDateTime, fmtRelative, fmtTimeSec } from '#lib/format.ts';
  import {
    Copy,
    Database,
    Download,
    RefreshCw,
    Satellite,
    Server,
    Smartphone,
    TriangleAlert,
    Upload,
    Usb,
  } from '#lib/icons.ts';

  let label = $state(app.deviceLabel);
  let url = $state(app.hub.url);
  let token = $state(app.hub.token);
  let auto = $state(app.hub.auto);
  let hubRaces = $state<RaceSummary[] | null>(null);
  let listing = $state(false);
  let incoming = $state('');
  let outgoing = $state<string[]>([]);
  let skipped = $state(0);
  let importInput: HTMLInputElement;

  const offset = $derived(sync.clockOffsetMs);
  const skewed = $derived(offset !== null && Math.abs(offset) > 2 * 60_000);

  async function saveHub(e: SubmitEvent) {
    e.preventDefault();
    await app.setHub({ url, token, auto });
    url = app.hub.url;
    toasts.show(app.hub.url ? 'Hub saved' : 'Hub removed: this device works on its own');
    if (app.hub.url) await sync.syncNow();
    else await sync.updatePending();
  }

  async function listHubRaces() {
    listing = true;
    try {
      const res = await fetch(`${url.replace(/\/+$/, '')}/api/races`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok)
        throw new Error(
          ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Hub answered ${res.status}`,
        );
      hubRaces = ((await res.json()) as { races: RaceSummary[] }).races;
    } catch (err) {
      toasts.show(`Could not reach the hub: ${(err as Error).message}`, { kind: 'bad' });
    } finally {
      listing = false;
    }
  }

  async function join(race: string) {
    await app.setHub({ url, token, auto });
    await app.selectRace(race);
    await sync.syncNow();
    toasts.show(sync.lastError ? `Sync failed: ${sync.lastError}` : 'Race downloaded from the hub', {
      kind: sync.lastError ? 'bad' : 'ok',
    });
  }

  async function exportBundle() {
    if (!app.raceId) return;
    const events = await app.store.events(app.raceId);
    const bundle = createBundle(app.raceId, events, { node: app.node, label: app.deviceLabel || undefined });
    download(bundleFileName(app.raceId), JSON.stringify(bundle), 'application/json');
    toasts.show(`Bundle with ${events.length} entries saved`);
  }

  async function importBundle(file: File) {
    try {
      const { bundle, errors } = parseBundle(await file.text());
      const fresh = await app.importEvents(bundle.events);
      if (bundle.race !== app.raceId) await app.selectRace(bundle.race);
      await sync.updatePending();
      toasts.show(
        `${fresh.length} new of ${bundle.events.length} entries imported${errors.length ? `, ${errors.length} rejected` : ''}`,
        {
          kind: errors.length ? 'warn' : 'ok',
        },
      );
    } catch (err) {
      toasts.show((err as Error).message, { kind: 'bad' });
    }
  }

  async function prepareMessages() {
    if (!app.raceId || !app.config) return;
    const hubVector = app.hub.url
      ? ((await app.store.getMeta<Vector>(hubVectorKey(app.hub.url, app.raceId))) ?? {})
      : {};
    const mine = (await app.store.eventsAfter(app.raceId, hubVector)).filter((e) => e.node === app.node);
    const result = encodeMessages(mine, app.config);
    outgoing = result.messages;
    skipped = result.skipped.length;
    if (!mine.length) toasts.show('Nothing from this device is waiting to be sent', { kind: 'info' });
  }

  async function importMessages() {
    if (!app.config) return;
    const result = decodeMessages(incoming, app.config);
    const fresh = await app.importEvents(result.events);
    await sync.updatePending();
    if (result.errors.length) toasts.show(result.errors[0]!, { kind: 'bad', ms: 8000 });
    else toasts.show(`${result.messages} message(s): ${fresh.length} new entries`);
    if (!result.errors.length) incoming = '';
  }

  async function backup() {
    const bytes = await app.driver.export();
    download(
      `trailclock-${app.node}-${new Date().toISOString().slice(0, 10)}.sqlite3`,
      bytes as BlobPart,
      'application/vnd.sqlite3',
    );
  }
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Sync</h1>
      <p>
        Records reach other devices over any link: a hub on the internet or local network, a file on a USB stick, or
        short satellite messages.
      </p>
    </div>
    <button
      class="btn primary big"
      onclick={() => sync.syncNow()}
      disabled={!sync.configured || sync.status === 'syncing'}
      data-testid="sync-now"
    >
      <RefreshCw size={20} />Sync now
    </button>
  </div>

  {#if skewed}
    <div class="notice warn" role="alert">
      <TriangleAlert size={20} />
      <span
        >This device's clock is <strong
          >{formatDuration(Math.abs(offset!))} {offset! > 0 ? 'behind' : 'ahead of'}</strong
        > the hub. Times stamped here will be off: set the device clock before logging.</span
      >
    </div>
  {/if}

  <div class="grid-2">
    <section class="card stack">
      <h2><Server size={20} /> Hub</h2>
      <form class="stack" onsubmit={saveHub}>
        <label class="field"
          >Hub address <span class="hint">e.g. https://hub.example.org or http://192.168.1.20:8787</span>
          <input type="url" bind:value={url} placeholder="https://" data-testid="hub-url" />
        </label>
        <label class="field"
          >Race token <span class="hint">from race officials</span>
          <input type="password" bind:value={token} autocomplete="off" data-testid="hub-token" />
        </label>
        <label class="check"
          ><input type="checkbox" bind:checked={auto} />Sync automatically whenever a link is up</label
        >
        <div class="row">
          <button class="btn dark">Save hub</button>
          <button type="button" class="btn" onclick={listHubRaces} disabled={!url || listing}>Races on this hub</button>
        </div>
      </form>
      {#if hubRaces}
        {#if hubRaces.length === 0}
          <p class="muted">The hub has no races yet. Create one on this device and sync to upload it.</p>
        {:else}
          <ul class="list">
            {#each hubRaces as r (r.race)}
              <li>
                <div>
                  <strong>{r.name ?? r.race}</strong>
                  <div class="muted small mono">{r.race} · {r.events} entries</div>
                </div>
                <button class="btn sm" onclick={() => join(r.race)}>{r.race === app.raceId ? 'Sync' : 'Join'}</button>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
      <dl class="facts">
        <dt>Status</dt>
        <dd data-testid="sync-status">{sync.status}{sync.lastError ? ` — ${sync.lastError}` : ''}</dd>
        <dt>Last sync</dt>
        <dd>
          {sync.lastSyncAt ? `${fmtRelative(sync.lastSyncAt, clock.now)} (${fmtTimeSec(sync.lastSyncAt)})` : 'never'}
        </dd>
        <dt>Last result</dt>
        <dd data-testid="sync-last">{sync.log[0]?.message ?? '—'}</dd>
        <dt>Waiting to send</dt>
        <dd data-testid="sync-pending">{sync.pending} entries</dd>
        <dt>Network</dt>
        <dd>{sync.online ? 'online' : 'offline'}</dd>
      </dl>
      {#if sync.log.length}
        <details>
          <summary>Sync log</summary>
          <ul class="log small">
            {#each sync.log as l, i (i)}<li class:bad={!l.ok}>{fmtTimeSec(l.at)} · {l.message}</li>{/each}
          </ul>
        </details>
      {/if}
    </section>

    <div class="stack">
      <section class="card stack">
        <h2><Usb size={20} /> Sync bundle</h2>
        <p class="muted">
          Carry the race between devices with no network: save a bundle on one, open it on the other. Importing twice is
          harmless.
        </p>
        <div class="row">
          <button class="btn" onclick={exportBundle} disabled={!app.raceId}><Download size={18} />Save bundle</button>
          <button class="btn" onclick={() => importInput.click()}><Upload size={18} />Open bundle</button>
          <input
            bind:this={importInput}
            type="file"
            accept=".json,application/json"
            hidden
            onchange={(e) => {
              const f = (e.currentTarget as HTMLInputElement).files?.[0];
              if (f) void importBundle(f);
              (e.currentTarget as HTMLInputElement).value = '';
            }}
          />
        </div>
      </section>

      <section class="card stack">
        <h2><Satellite size={20} /> Satellite messages</h2>
        <p class="muted">
          No internet at the checkpoint? Send entries as 160-character text from a satellite messenger. Paste replies
          here at race HQ, or point the messenger's email at the hub's <span class="mono">/api/messages</span>.
        </p>
        <div class="row">
          <button class="btn" onclick={prepareMessages} disabled={!app.config}>Prepare messages from this device</button
          >
        </div>
        {#if outgoing.length}
          <ol class="messages">
            {#each outgoing as m, i (i)}
              <li>
                <code>{m}</code>
                <button
                  class="btn sm"
                  onclick={async () => {
                    await navigator.clipboard.writeText(m);
                    toasts.show(`Message ${i + 1} copied`);
                  }}><Copy size={16} />Copy</button
                >
              </li>
            {/each}
          </ol>
          {#if skipped}<p class="muted small">
              {skipped} setup changes cannot travel by message; sync them when a link is up.
            </p>{/if}
        {/if}
        <label class="field"
          >Received messages
          <textarea
            bind:value={incoming}
            placeholder="Paste one or more TC1 messages, with or without the rest of the email or SMS"
            data-testid="messages-in"
          ></textarea>
        </label>
        <div>
          <button class="btn dark" onclick={importMessages} disabled={!incoming.trim() || !app.config}
            >Import messages</button
          >
        </div>
      </section>
    </div>
  </div>

  <div class="grid-2">
    <section class="card stack">
      <h2><Smartphone size={20} /> This device</h2>
      <form
        class="row"
        onsubmit={async (e) => {
          e.preventDefault();
          await app.setDeviceLabel(label);
          toasts.show('Device name saved');
        }}
      >
        <label class="field grow"
          >Device name <span class="hint">shown next to every entry it makes</span><input
            bind:value={label}
            placeholder="e.g. Frost Gap tablet 1"
            maxlength="60"
          /></label
        >
        <button class="btn">Save</button>
      </form>
      <dl class="facts">
        <dt>Device id</dt>
        <dd class="mono">{app.node}</dd>
        <dt>Storage</dt>
        <dd>
          SQLite {app.storage.sqlite} on {app.storage.mode === 'opfs'
            ? 'the origin private file system'
            : 'IndexedDB snapshots'}
        </dd>
        <dt>Protected from cleanup</dt>
        <dd>
          {app.storage.persisted === null
            ? 'unknown'
            : app.storage.persisted
              ? 'yes'
              : 'no — install the app to keep data safe'}
        </dd>
        <dt>App</dt>
        <dd class="mono">v{APP_VERSION} · build {APP_BUILD} · {APP_COMMIT}</dd>
      </dl>
      <div><button class="btn" onclick={backup}><Database size={18} />Download database backup</button></div>
    </section>
    <section class="card stack">
      <h2>Races on this device</h2>
      {#if app.races.length === 0}
        <p class="muted">None yet.</p>
      {:else}
        <ul class="list">
          {#each app.races as r (r.race)}
            <li>
              <div>
                <strong>{r.name ?? r.race}</strong>
                <div class="muted small">
                  {r.events} entries · last change {fmtDateTime(parseInt(r.lastHlc.slice(0, 9), 36))}
                </div>
              </div>
              {#if r.race === app.raceId}<span class="badge ok">Active</span>{:else}<button
                  class="btn sm"
                  onclick={() => app.selectRace(r.race)}>Open</button
                >{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</div>

<style>
  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 6px 16px;
    margin: 0;
  }
  .facts dt {
    color: var(--muted);
    font-weight: 600;
  }
  .facts dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  .list li {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px;
    background: var(--surface-2);
    border-radius: 10px;
  }
  .messages {
    margin: 0;
    padding-left: 22px;
    display: grid;
    gap: 8px;
  }
  .messages li code {
    display: block;
    overflow-wrap: anywhere;
    background: var(--surface-2);
    padding: 8px 10px;
    border-radius: 8px;
    margin-bottom: 6px;
  }
  .log {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    display: grid;
    gap: 4px;
  }
  .log .bad {
    color: var(--bad);
  }
  .grow {
    flex: 1;
  }
  h2 {
    display: flex;
    gap: 8px;
    align-items: center;
  }
</style>
