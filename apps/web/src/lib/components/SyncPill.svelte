<script lang="ts">
  import { resolve } from '$app/paths';
  import { clock } from '#lib/state/app.svelte.ts';
  import { sync } from '#lib/state/sync.svelte.ts';
  import { fmtRelative } from '#lib/format.ts';
  import { Cloud, CloudOff, RefreshCw, TriangleAlert } from '#lib/icons.ts';

  const label = $derived.by(() => {
    switch (sync.status) {
      case 'syncing':
        return 'Syncing…';
      case 'offline':
        return 'Offline';
      case 'error':
        return 'Sync failed';
      case 'off':
        return 'Local only';
      default:
        return sync.lastSyncAt ? `Synced ${fmtRelative(sync.lastSyncAt, clock.now)}` : 'Ready to sync';
    }
  });
</script>

<a class="pill {sync.status}" href={resolve('/sync')} title={sync.lastError || label} data-testid="sync-pill">
  {#if sync.status === 'syncing'}
    <span class="spin"><RefreshCw size={16} /></span>
  {:else if sync.status === 'error'}
    <TriangleAlert size={16} />
  {:else if sync.status === 'offline' || sync.status === 'off'}
    <CloudOff size={16} />
  {:else}
    <Cloud size={16} />
  {/if}
  <span class="label">{label}</span>
  {#if sync.pending > 0 && sync.status !== 'off'}
    <span class="count" title="{sync.pending} entries not yet on the hub">{sync.pending}</span>
  {/if}
</a>

<style>
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 0.85rem;
    font-weight: 650;
    background: rgb(255 255 255 / 10%);
    color: #e9f3fb;
    border: 1px solid rgb(255 255 255 / 14%);
    text-decoration: none;
    white-space: nowrap;
  }
  .pill:hover {
    text-decoration: none;
    background: rgb(255 255 255 / 16%);
  }
  .pill.error {
    background: rgb(201 48 44 / 30%);
    border-color: rgb(255 107 99 / 50%);
  }
  .pill.offline {
    background: rgb(240 165 49 / 22%);
    border-color: rgb(240 165 49 / 45%);
  }
  .count {
    background: #f26a21;
    color: #fff;
    border-radius: 999px;
    padding: 0 7px;
    font-size: 0.75rem;
    line-height: 1.5;
  }
  .spin {
    display: inline-flex;
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (max-width: 560px) {
    .label {
      display: none;
    }
  }
</style>
