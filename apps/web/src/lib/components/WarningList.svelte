<script lang="ts">
  import { resolve } from '$app/paths';
  import type { RaceWarning } from '@trailclock/rules';
  import { app } from '#lib/state/app.svelte.ts';
  import { fmtDateTime } from '#lib/format.ts';
  import { CircleAlert, Info, TriangleAlert } from '#lib/icons.ts';

  let { warnings, linkTeams = true }: { warnings: RaceWarning[]; linkTeams?: boolean } = $props();
</script>

{#if warnings.length === 0}
  <p class="muted">No problems found.</p>
{:else}
  <ul class="warnings">
    {#each warnings as w (w.key)}
      <li class={w.severity} data-code={w.code}>
        <span class="icon">
          {#if w.severity === 'violation'}<CircleAlert size={20} />{:else if w.severity === 'warning'}<TriangleAlert
              size={20}
            />{:else}<Info size={20} />{/if}
        </span>
        <div>
          <p>{w.message}</p>
          <p class="meta small muted">
            <span class="mono">{w.code}</span>
            {#if w.checkpointId}· {app.cpName(w.checkpointId)}{/if}
            {#if w.at}· {fmtDateTime(w.at, app.config?.timezone)}{/if}
            {#if linkTeams && w.bib !== undefined}
              · <a href={resolve('/team/[bib]', { bib: String(w.bib) })}>Team #{w.bib}</a>
            {/if}
          </p>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .warnings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  li {
    display: flex;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--surface-2);
    border-left: 4px solid var(--line-strong);
  }
  li.violation {
    border-left-color: var(--bad);
    background: var(--bad-soft);
  }
  li.warning {
    border-left-color: var(--warn);
    background: var(--warn-soft);
  }
  li.info {
    border-left-color: var(--info);
  }
  .icon {
    flex: none;
    margin-top: 1px;
  }
  .violation .icon {
    color: var(--bad);
  }
  .warning .icon {
    color: var(--warn);
  }
  .info .icon {
    color: var(--info);
  }
  .meta {
    margin-top: 3px;
  }
</style>
