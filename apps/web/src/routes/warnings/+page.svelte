<script lang="ts">
  import type { Severity } from '@trailclock/rules';
  import { app } from '#lib/state/app.svelte.ts';
  import { ShieldCheck, TriangleAlert } from '#lib/icons.ts';
  import WarningList from '#lib/components/WarningList.svelte';

  let severity = $state<Severity | 'all'>('all');
  let checkpoint = $state('all');

  const all = $derived(app.evaluation?.warnings ?? []);
  const shown = $derived(
    all.filter(
      (w) => (severity === 'all' || w.severity === severity) && (checkpoint === 'all' || w.checkpointId === checkpoint),
    ),
  );
  const count = (s: Severity) => all.filter((w) => w.severity === s).length;
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Alerts</h1>
      <p>
        Rule violations to review, and data problems such as missing sign-outs, duplicates and dog counts that do not
        add up.
      </p>
    </div>
  </div>

  {#if !app.evaluation}
    <div class="empty card"><TriangleAlert size={32} />No race yet.</div>
  {:else}
    <div class="row">
      <div class="segmented" role="group" aria-label="Filter by severity">
        <button aria-pressed={severity === 'all'} onclick={() => (severity = 'all')}
          >All <span class="badge">{all.length}</span></button
        >
        <button aria-pressed={severity === 'violation'} onclick={() => (severity = 'violation')}
          >Violations <span class="badge bad">{count('violation')}</span></button
        >
        <button aria-pressed={severity === 'warning'} onclick={() => (severity = 'warning')}
          >Warnings <span class="badge warn">{count('warning')}</span></button
        >
        <button aria-pressed={severity === 'info'} onclick={() => (severity = 'info')}
          >Info <span class="badge info">{count('info')}</span></button
        >
      </div>
      <select bind:value={checkpoint} aria-label="Filter by checkpoint" class="cp">
        <option value="all">All checkpoints</option>
        {#each app.config?.checkpoints ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    </div>
    <section class="card" data-testid="warnings">
      {#if all.length === 0}
        <div class="empty"><ShieldCheck size={36} />All clear: no rule or data problems.</div>
      {:else}
        <WarningList warnings={shown} />
      {/if}
    </section>
  {/if}
</div>

<style>
  .cp {
    width: auto;
    min-width: 220px;
  }
  .segmented button {
    display: inline-flex;
    gap: 6px;
    align-items: center;
  }
</style>
