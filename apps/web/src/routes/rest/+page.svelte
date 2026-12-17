<script lang="ts">
  import { resolve } from '$app/paths';
  import { formatDuration } from '@trailclock/rules';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { Hourglass, MapPin, Timer } from '#lib/icons.ts';
  import RestTimer from '#lib/components/RestTimer.svelte';
  import WarningList from '#lib/components/WarningList.svelte';

  let filter = $state<string>('all');

  const ev = $derived(app.evaluation);
  const config = $derived(app.config);
  const inCheckpoints = $derived(
    (ev?.standings ?? [])
      .filter((t) => t.status === 'in-checkpoint' && t.currentStop)
      .filter((t) => filter === 'all' || t.position?.checkpointId === filter)
      .sort((a, b) => {
        const ea = a.currentStop!.eligibleAt ?? Number.POSITIVE_INFINITY;
        const eb = b.currentStop!.eligibleAt ?? Number.POSITIVE_INFINITY;
        return ea - eb || a.currentStop!.since - b.currentStop!.since;
      }),
  );
  const occupied = $derived(
    config?.checkpoints.filter((c) =>
      ev?.standings.some((t) => t.status === 'in-checkpoint' && t.position?.checkpointId === c.id),
    ) ?? [],
  );
  const restWarnings = $derived(ev?.warnings.filter((w) => w.code === 'REST_SHORT' || w.code === 'REST_MISSED') ?? []);
  const owed = $derived(
    (ev?.standings ?? []).filter(
      (t) => (t.status === 'on-trail' || t.status === 'in-checkpoint') && t.rests.some((r) => r.state === 'owed'),
    ),
  );
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Rest board</h1>
      <p>Every team in a checkpoint, with the time it may leave without breaking a mandatory rest rule.</p>
    </div>
    {#if occupied.length > 1}
      <select bind:value={filter} aria-label="Filter by checkpoint" class="cp-filter">
        <option value="all">All checkpoints</option>
        {#each occupied as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    {/if}
  </div>

  {#if !ev}
    <div class="empty card"><Timer size={32} />No race yet.</div>
  {:else}
    {#if inCheckpoints.length === 0}
      <div class="empty card"><Timer size={32} />No team is in a checkpoint right now.</div>
    {:else}
      <div class="cards" data-testid="rest-cards">
        {#each inCheckpoints as t (t.bib)}
          {@const ready = t.currentStop?.eligibleAt !== undefined && t.currentStop.eligibleAt <= clock.now}
          <a
            class="rest-card card"
            class:ready
            class:held={t.currentStop?.eligibleAt !== undefined && !ready}
            href={resolve('/team/[bib]', { bib: String(t.bib) })}
          >
            <div class="head">
              <span class="bib">{t.bib}</span>
              <div class="who">
                <strong>{t.musher}</strong>
                <span class="muted small"><MapPin size={13} /> {app.cpName(t.position?.checkpointId)}</span>
              </div>
              {#if t.rookie}<span class="badge rookie">Rookie</span>{/if}
            </div>
            <RestTimer stop={t.currentStop!} />
          </a>
        {/each}
      </div>
    {/if}

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Mandatory rest problems</h2></div>
        <WarningList warnings={restWarnings} />
      </section>
      <section class="card flush">
        <div class="card-head pad"><h2><Hourglass size={20} /> Rest still owed</h2></div>
        {#if owed.length === 0}
          <div class="empty">Every team on the trail has served its mandatory rests.</div>
        {:else}
          <table class="data">
            <tbody>
              {#each owed as t (t.bib)}
                <tr>
                  <td><span class="bib">{t.bib}</span></td>
                  <td>{t.musher}</td>
                  <td>
                    {#each t.rests.filter((r) => r.state === 'owed') as r (r.ruleId)}
                      <span class="badge warn">{r.label} · {formatDuration(r.remainingMs)}</span>
                    {/each}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>
    </div>
  {/if}
</div>

<style>
  .cp-filter {
    width: auto;
    min-width: 220px;
  }
  .cards {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  }
  .rest-card {
    display: grid;
    gap: 12px;
    color: var(--ink);
    text-decoration: none;
    border-top: 5px solid var(--line-strong);
  }
  .rest-card:hover {
    text-decoration: none;
    border-color: var(--ice);
  }
  .rest-card.held {
    border-top-color: var(--accent);
  }
  .rest-card.ready {
    border-top-color: var(--ok);
  }
  .head {
    display: flex;
    gap: 12px;
    align-items: center;
  }
  .head .bib {
    font-size: 1.3rem;
  }
  .who {
    flex: 1;
    display: grid;
  }
  .who span {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pad {
    padding: 16px 18px 0;
  }
</style>
