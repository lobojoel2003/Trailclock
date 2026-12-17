<script lang="ts">
  import { formatClock, type CurrentStop } from '@trailclock/rules';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { fmtTime } from '#lib/format.ts';

  let { stop, size = 'md' }: { stop: CurrentStop; size?: 'sm' | 'md' | 'lg' } = $props();

  const now = $derived(clock.now);
  const elapsed = $derived(Math.max(0, now - stop.since));
  const target = $derived(stop.eligibleAt);
  const remaining = $derived(target !== undefined ? target - now : undefined);
  const progress = $derived(
    target !== undefined ? Math.min(1, Math.max(0, (now - stop.since) / Math.max(1, target - stop.since))) : 0,
  );
  const tz = $derived(app.config?.timezone);
</script>

<div class="timer {size}" class:ready={remaining !== undefined && remaining <= 0} class:open={target === undefined}>
  <div class="line">
    <span class="elapsed num" title="Time in checkpoint">{formatClock(elapsed)}</span>
    <span class="muted small">in since {fmtTime(stop.since, tz)}</span>
  </div>
  {#if target !== undefined}
    <div class="bar" aria-hidden="true"><span style:width="{progress * 100}%"></span></div>
    <div class="line small">
      {#if remaining !== undefined && remaining > 0}
        <span><strong class="num">{formatClock(remaining)}</strong> to go · eligible {fmtTime(target, tz)}</span>
      {:else}
        <span class="ok-text"><strong>Eligible to leave</strong> since {fmtTime(target, tz)}</span>
      {/if}
    </div>
    <div class="rules">
      {#each stop.required as r (r.ruleId)}
        <span class="badge accent">{r.label}</span>
      {/each}
    </div>
  {/if}
  {#if stop.potential.length}
    <div class="rules small muted">
      {stop.required.length ? 'Also counts toward:' : 'Counts toward:'}
      {#each stop.potential as p (p.ruleId)}
        {#if p.eligibleAt !== undefined && p.eligibleAt <= now}
          <span class="badge ok">{p.label} ✓</span>
        {:else}
          <span class="badge">{p.label} · covered at {fmtTime(p.eligibleAt, tz)}</span>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .timer {
    display: grid;
    gap: 6px;
  }
  .line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }
  .elapsed {
    font-weight: 800;
    font-size: 1.35rem;
    letter-spacing: -0.02em;
  }
  .lg .elapsed {
    font-size: 2rem;
  }
  .sm .elapsed {
    font-size: 1.05rem;
  }
  .bar {
    height: 10px;
    border-radius: 999px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--accent), #ffb347);
    border-radius: inherit;
    transition: width 0.9s linear;
  }
  .ready .bar span {
    background: var(--ok);
  }
  .ok-text {
    color: var(--ok);
  }
  .rules {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
</style>
