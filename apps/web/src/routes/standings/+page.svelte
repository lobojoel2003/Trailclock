<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { formatClock, formatDuration, formatSpeed, type TeamResult } from '@trailclock/rules';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { fmtDateTime, fmtTime } from '#lib/format.ts';
  import { CircleAlert, Dog, ListOrdered, Search, TriangleAlert } from '#lib/icons.ts';
  import StatusBadge from '#lib/components/StatusBadge.svelte';

  let query = $state('');
  let rookiesOnly = $state(false);

  const ev = $derived(app.evaluation);
  const config = $derived(app.config);
  const tz = $derived(config?.timezone);
  const rows = $derived(
    (ev?.standings ?? []).filter((t) => {
      if (rookiesOnly && !t.rookie) return false;
      const q = query.trim().toLowerCase();
      return !q || String(t.bib) === q || t.musher.toLowerCase().includes(q);
    }),
  );

  function where(t: TeamResult): string {
    const cps = config!.checkpoints;
    switch (t.status) {
      case 'finished':
        return `Finished ${fmtDateTime(t.finishAt, tz)}`;
      case 'in-checkpoint':
        return `In ${cps[t.position!.index]!.name} since ${fmtTime(t.position!.at, tz)}`;
      case 'on-trail':
        return `Left ${cps[t.position!.index]!.name} ${fmtTime(t.position!.at, tz)} → ${app.cpName(t.nextCheckpointId)}`;
      case 'not-started':
        return `Starts ${fmtDateTime(t.startAt, tz)}`;
      default:
        return t.team.statusReason
          ? `${t.team.statusReason}`
          : t.position
            ? `Last seen ${cps[t.position.index]!.name}`
            : '';
    }
  }
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Standings</h1>
      <p>
        {#if app.sort === 'position'}
          Order on the trail: furthest checkpoint first, then who got there (or left) first.
        {:else}
          Rest-adjusted: teams at the same checkpoint ordered by time there plus mandatory rest still owed.
        {/if}
      </p>
    </div>
    <div class="row">
      <div class="segmented" role="group" aria-label="Sort standings">
        <button aria-pressed={app.sort === 'position'} onclick={() => app.setSort('position')}>Trail position</button>
        <button
          aria-pressed={app.sort === 'adjusted'}
          onclick={() => app.setSort('adjusted')}
          data-testid="sort-adjusted">Rest-adjusted</button
        >
      </div>
    </div>
  </div>

  {#if !ev || !config}
    <div class="empty card">
      <ListOrdered size={32} />No race yet. <a class="btn primary" href={resolve('/')}>Create or load one</a>
    </div>
  {:else}
    <div class="row filters">
      <label class="search">
        <Search size={18} />
        <input type="search" placeholder="Bib or musher" bind:value={query} aria-label="Search teams" />
      </label>
      <label class="check"><input type="checkbox" bind:checked={rookiesOnly} />Rookies only</label>
      <span class="spacer"></span>
      <span class="muted small">Updated {fmtTime(ev.now, tz)}</span>
    </div>

    <section class="card flush">
      <div class="table-wrap">
        <table class="data standings" data-testid="standings-table">
          <thead>
            <tr>
              <th class="r">#</th>
              <th>Bib</th>
              <th>Musher</th>
              <th>Status</th>
              <th>Where</th>
              <th class="r">Race time</th>
              <th class="r">Rest owed</th>
              <th class="r">Speed</th>
              <th class="r">Dogs</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each rows as t (t.bib)}
              {@const violations = t.warnings.filter((w) => w.severity === 'violation').length}
              {@const warns = t.warnings.filter((w) => w.severity === 'warning').length}
              <tr
                class="link"
                onclick={() => goto(resolve('/team/[bib]', { bib: String(t.bib) }))}
                class:out={t.rank === null && t.status !== 'not-started'}
              >
                <td class="r num rank">{t.rank ?? '—'}</td>
                <td><span class="bib">{t.bib}</span></td>
                <td>
                  <div class="who">
                    <strong>{t.musher}</strong>
                    {#if t.rookie}<span class="badge rookie">Rookie</span>{/if}
                  </div>
                  {#if t.team.kennel}<div class="muted small">{t.team.kennel}</div>{/if}
                </td>
                <td><StatusBadge status={t.status} /></td>
                <td class="where">
                  <div>{where(t)}</div>
                  {#if t.currentStop}
                    <div class="small">
                      {#if t.currentStop.eligibleAt && t.currentStop.eligibleAt > clock.now}
                        <span class="wait num">eligible in {formatClock(t.currentStop.eligibleAt - clock.now)}</span>
                      {:else if t.currentStop.eligibleAt}
                        <span class="go">eligible to leave</span>
                      {:else}
                        <span class="muted">{formatDuration(clock.now - t.currentStop.since)} in checkpoint</span>
                      {/if}
                    </div>
                  {/if}
                </td>
                <td class="r num nowrap">
                  {#if t.raceTimeMs !== undefined}{formatDuration(t.raceTimeMs, { days: true })}{:else}—{/if}
                  {#if app.sort === 'adjusted' && t.status !== 'finished' && t.adjustedMs !== undefined}
                    <div class="muted small">adj. {formatDuration(t.adjustedMs, { days: true })}</div>
                  {/if}
                </td>
                <td class="r num nowrap"
                  >{t.restOwedMs > 0 ? formatDuration(t.restOwedMs) : t.rank !== null ? '✓' : '—'}</td
                >
                <td class="r num nowrap">{formatSpeed(t.movingSpeed, config.rules.units)}</td>
                <td class="r num nowrap">
                  <Dog size={14} />
                  {t.dogs ?? '—'}
                  {#if t.dogsDropped}<span class="muted small">(−{t.dogsDropped})</span>{/if}
                </td>
                <td class="nowrap">
                  {#if violations}<span class="badge bad" title="Rule violations"
                      ><CircleAlert size={14} />{violations}</span
                    >{/if}
                  {#if warns}<span class="badge warn" title="Data warnings"><TriangleAlert size={14} />{warns}</span
                    >{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
    <p class="muted small">
      Race time is elapsed time from each team's start{#if config.rules.rests.some((r) => r.addStartDifferential)}, less
        its start differential (made up during the {config.rules.rests.find((r) => r.addStartDifferential)
          ?.label}){/if}. Rest owed counts mandatory rest not yet served.
    </p>
  {/if}
</div>

<style>
  .filters {
    gap: 16px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    padding: 0 12px;
    min-width: min(320px, 100%);
  }
  .search input {
    border: 0;
    box-shadow: none;
    padding-left: 0;
    background: transparent;
  }
  .rank {
    font-weight: 800;
    font-size: 1.1rem;
  }
  .who {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .where {
    min-width: 220px;
  }
  .wait {
    color: var(--accent);
    font-weight: 700;
  }
  .go {
    color: var(--ok);
    font-weight: 700;
  }
  tr.out td {
    opacity: 0.6;
  }
</style>
