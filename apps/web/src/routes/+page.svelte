<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { courseLength, formatDuration, presets } from '@trailclock/rules';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { fmtDateTime, fmtRelative, fromLocalInput, toLocalInput, zoneName } from '#lib/format.ts';
  import { statusText } from '#lib/export.ts';
  import {
    ArrowRight,
    ClipboardList,
    Dog,
    Flag,
    ListOrdered,
    MountainSnow,
    Play,
    Plus,
    Route,
    Server,
    Timer,
    TriangleAlert,
    Trophy,
  } from '#lib/icons.ts';
  import Logo from '#lib/components/Logo.svelte';
  import StatusBadge from '#lib/components/StatusBadge.svelte';

  let creating = $state(false);
  let presetId = $state(presets[0]!.id);
  let name = $state('');
  let startInput = $state(toLocalInput(Math.ceil((Date.now() + 86_400_000) / 3_600_000) * 3_600_000).slice(0, 16));
  let busy = $state(false);

  const ev = $derived(app.evaluation);
  const config = $derived(app.config);
  const tz = $derived(config?.timezone);
  const latest = $derived(app.race ? [...app.race.records].sort((a, b) => b.at - a.at).slice(0, 8) : []);
  const leaders = $derived(ev?.standings.filter((t) => t.rank !== null).slice(0, 5) ?? []);
  const violations = $derived(ev?.warnings.filter((w) => w.severity === 'violation').length ?? 0);
  const warningsCount = $derived(ev?.warnings.filter((w) => w.severity === 'warning').length ?? 0);
  const resting = $derived(ev?.standings.filter((t) => t.status === 'in-checkpoint').length ?? 0);
  const length = $derived(config ? courseLength(config.checkpoints) : undefined);
  const teamName = (bib: number) => app.race?.teams.find((t) => t.bib === bib)?.musher ?? '';

  async function demo() {
    busy = true;
    try {
      await app.loadDemo();
      toasts.show('Demo race loaded: 14 fictional teams, mid-race.');
    } finally {
      busy = false;
    }
  }

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const startAt = fromLocalInput(startInput);
    if (!startAt || !name.trim()) return;
    busy = true;
    try {
      await app.createRace({ presetId, name: name.trim(), startAt });
      creating = false;
      toasts.show('Race created. Add checkpoints, rules and teams next.');
      await goto(resolve('/setup'));
    } finally {
      busy = false;
    }
  }
</script>

{#snippet createForm()}
  <form class="stack" onsubmit={create}>
    <label class="field">
      Race name
      <input bind:value={name} required maxlength="120" placeholder="e.g. Copper Ridge 300" />
    </label>
    <label class="field">
      First start <span class="hint">in this device's time zone ({zoneName(undefined)})</span>
      <input type="datetime-local" bind:value={startInput} required />
    </label>
    <fieldset class="presets">
      <legend>Rules template</legend>
      {#each presets as p (p.id)}
        <label class="preset" class:on={presetId === p.id}>
          <input type="radio" name="preset" value={p.id} bind:group={presetId} />
          <span>
            <strong>{p.name}</strong>
            <span class="muted small">{p.description}</span>
          </span>
        </label>
      {/each}
    </fieldset>
    <div class="row">
      <button class="btn primary big" disabled={busy}><Plus size={20} />Create race</button>
      {#if app.races.length}
        <button type="button" class="btn big ghost" onclick={() => (creating = false)}>Cancel</button>
      {/if}
    </div>
  </form>
{/snippet}

{#if !config || creating}
  <div class="page">
    <section class="hero">
      <Logo size={84} />
      <div>
        <h1>Checkpoint logs and standings for sled dog races</h1>
        <p>
          Checkers tap a bib, the time stamps itself, dogs and vet sign-off take seconds. Officials get live standings,
          rest timers and rule checks. Everything works offline and syncs when any link appears.
        </p>
      </div>
    </section>
    <div class="grid-2">
      <section class="card stack">
        <h2><Plus size={20} /> Create a race</h2>
        {@render createForm()}
      </section>
      <div class="stack">
        <section class="card stack">
          <h2><Play size={20} /> Try the demo</h2>
          <p class="muted">
            Load a 300-mile race in progress with 14 fictional teams: finishers, teams resting, a scratch and a few rule
            problems to find.
          </p>
          <div>
            <button class="btn dark big" onclick={demo} disabled={busy} data-testid="load-demo"
              ><Play size={20} />Load demo race</button
            >
          </div>
        </section>
        <section class="card stack">
          <h2><Server size={20} /> Join a race from a hub</h2>
          <p class="muted">
            Officials run a Trailclock hub at race HQ or in the cloud. Enter its address and race token to download the
            race.
          </p>
          <div><a class="btn big" href={resolve('/sync')}><Server size={20} />Connect to a hub</a></div>
        </section>
        {#if app.races.length > 0}
          <section class="card stack">
            <h2>Races on this device</h2>
            {#each app.races as r (r.race)}
              <button
                class="btn"
                onclick={() => {
                  creating = false;
                  void app.selectRace(r.race);
                }}>{r.name ?? r.race}</button
              >
            {/each}
          </section>
        {/if}
      </div>
    </div>
  </div>
{:else}
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{config.name}</h1>
        <p>
          Start {fmtDateTime(config.startAt, tz)}
          {zoneName(tz, config.startAt)} · {config.checkpoints.length - 2} checkpoints
          {#if length}· {length} {config.rules.units}{/if} · {app.race?.teams.length ?? 0} teams
        </p>
      </div>
      <div class="row">
        {#if app.races.length > 1}
          <select
            aria-label="Switch race"
            value={app.raceId}
            onchange={(e) => app.selectRace((e.currentTarget as HTMLSelectElement).value)}
          >
            {#each app.races as r (r.race)}
              <option value={r.race}>{r.name ?? r.race}</option>
            {/each}
          </select>
        {/if}
        <button class="btn" onclick={() => (creating = true)}><Plus size={18} />New race</button>
        <button class="btn" onclick={demo} disabled={busy}><Play size={18} />Demo</button>
      </div>
    </div>

    {#if config.notes}
      <div class="notice"><MountainSnow size={20} /><span>{config.notes}</span></div>
    {/if}

    <div class="kpis">
      <div class="kpi">
        <div class="label">On trail</div>
        <div class="value">{ev?.counts['on-trail'] ?? 0}</div>
        <div class="sub">between checkpoints</div>
      </div>
      <div class="kpi">
        <div class="label">In checkpoints</div>
        <div class="value">{resting}</div>
        <div class="sub">resting or passing</div>
      </div>
      <div class="kpi">
        <div class="label">Finished</div>
        <div class="value">{ev?.counts.finished ?? 0}</div>
        <div class="sub">of {app.race?.teams.length ?? 0} teams</div>
      </div>
      <div class="kpi">
        <div class="label">Out of race</div>
        <div class="value">
          {(ev?.counts.scratched ?? 0) + (ev?.counts.withdrawn ?? 0) + (ev?.counts.disqualified ?? 0)}
        </div>
        <div class="sub">scratched, withdrawn, DQ</div>
      </div>
      <a class="kpi alert" class:hot={violations > 0} href={resolve('/warnings')}>
        <div class="label">Rule alerts</div>
        <div class="value">{violations}</div>
        <div class="sub">{warningsCount} data warnings</div>
      </a>
    </div>

    <div class="quick">
      <a class="tile" href={resolve('/log')}
        ><ClipboardList size={30} /><span
          ><strong>Checkpoint log</strong><span class="muted small">Sign teams in and out</span></span
        ><ArrowRight size={20} /></a
      >
      <a class="tile" href={resolve('/standings')}
        ><ListOrdered size={30} /><span
          ><strong>Standings</strong><span class="muted small">Live order and race times</span></span
        ><ArrowRight size={20} /></a
      >
      <a class="tile" href={resolve('/rest')}
        ><Timer size={30} /><span
          ><strong>Rest board</strong><span class="muted small">Timers for every team in</span></span
        ><ArrowRight size={20} /></a
      >
    </div>

    <div class="grid-2">
      <section class="card flush">
        <div class="card-head pad">
          <h2><Trophy size={20} /> Leaders</h2>
          <a href={resolve('/standings')}>All standings</a>
        </div>
        {#if leaders.length}
          <table class="data">
            <tbody>
              {#each leaders as t (t.bib)}
                <tr class="link" onclick={() => goto(resolve('/team/[bib]', { bib: String(t.bib) }))}>
                  <td class="num"><strong>{t.rank}</strong></td>
                  <td><span class="bib">{t.bib}</span></td>
                  <td
                    >{t.musher}
                    {#if t.rookie}<span class="badge rookie">R</span>{/if}</td
                  >
                  <td><StatusBadge status={t.status} /></td>
                  <td class="muted small">
                    {#if t.status === 'finished'}{formatDuration(t.raceTimeMs ?? 0, { days: true })}{:else}{statusText(
                        t,
                        config,
                      )}{/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <div class="empty"><Flag size={28} />No team has started yet.</div>
        {/if}
      </section>

      <section class="card flush">
        <div class="card-head pad">
          <h2><Route size={20} /> Latest entries</h2>
          <a href={resolve('/log')}>Open log</a>
        </div>
        {#if latest.length}
          <table class="data">
            <tbody>
              {#each latest as r (r.id)}
                <tr>
                  <td><span class="bib">{r.bib}</span></td>
                  <td>{teamName(r.bib)}</td>
                  <td
                    ><span class="badge {r.kind === 'in' ? 'accent' : 'info'}">{r.kind === 'in' ? 'In' : 'Out'}</span>
                    {app.cpName(r.checkpointId)}</td
                  >
                  <td class="num nowrap"><Dog size={14} /> {r.dogs ?? '—'}</td>
                  <td class="muted small nowrap">{fmtRelative(r.at, clock.now)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <div class="empty"><ClipboardList size={28} />Nothing logged yet.</div>
        {/if}
      </section>
    </div>

    {#if violations > 0}
      <a class="notice bad" href={resolve('/warnings')}>
        <TriangleAlert size={20} /><span
          ><strong>{violations} rule {violations === 1 ? 'violation needs' : 'violations need'} review.</strong> Open alerts
          to see details.</span
        >
      </a>
    {/if}
  </div>
{/if}

<style>
  .hero {
    display: flex;
    gap: 22px;
    align-items: center;
    padding: 28px;
    border-radius: 22px;
    color: #fff;
    background:
      radial-gradient(1200px 300px at 10% -20%, rgb(63 207 142 / 25%), transparent),
      radial-gradient(800px 300px at 100% 0%, rgb(90 180 242 / 30%), transparent),
      linear-gradient(135deg, #0b2236, #123d5f);
  }
  .hero h1 {
    font-size: clamp(1.5rem, 3vw, 2.2rem);
    max-width: 22ch;
  }
  .hero p {
    color: #cfe0ee;
    margin-top: 8px;
    max-width: 70ch;
  }
  @media (max-width: 640px) {
    .hero {
      flex-direction: column;
      align-items: flex-start;
    }
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .presets {
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 8px;
  }
  .presets legend {
    font-weight: 600;
    font-size: 0.92rem;
    color: var(--ink-2);
    margin-bottom: 6px;
  }
  .preset {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 12px 14px;
    border: 2px solid var(--line);
    border-radius: 12px;
    cursor: pointer;
  }
  .preset.on {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .preset input {
    width: auto;
    min-height: 0;
    margin-top: 4px;
    accent-color: var(--accent);
  }
  .preset span {
    display: grid;
    gap: 2px;
  }
  .kpi.alert {
    color: inherit;
    text-decoration: none;
  }
  .kpi.alert.hot {
    border-color: var(--bad);
    background: var(--bad-soft);
  }
  .kpi.alert.hot .value {
    color: var(--bad);
  }
  .quick {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  }
  .tile {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 18px;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--line);
    box-shadow: var(--shadow);
    color: var(--ink);
    text-decoration: none;
  }
  .tile:hover {
    border-color: var(--accent);
    text-decoration: none;
  }
  .tile > span {
    flex: 1;
    display: grid;
  }
  .tile :global(svg:first-child) {
    color: var(--accent);
  }
  .pad {
    padding: 16px 18px 0;
  }
  .notice.bad {
    color: var(--ink);
    text-decoration: none;
  }
  select {
    width: auto;
  }
</style>
