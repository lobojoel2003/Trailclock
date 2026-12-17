<script lang="ts">
  import '../app.css';
  import { onMount, type Snippet } from 'svelte';
  import { resolve } from '$app/paths';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { sync } from '#lib/state/sync.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { fmtTimeSec } from '#lib/format.ts';
  import { Moon, Sun } from '#lib/icons.ts';
  import Logo from '#lib/components/Logo.svelte';
  import Nav from '#lib/components/Nav.svelte';
  import SyncPill from '#lib/components/SyncPill.svelte';
  import Toasts from '#lib/components/Toasts.svelte';

  let { children }: { children: Snippet } = $props();

  onMount(async () => {
    await app.init();
    if (app.phase === 'ready') sync.start();
    watchForUpdates();
  });

  /** Offer a reload when a new version has been downloaded, instead of swapping code mid-entry. */
  function watchForUpdates() {
    if (!('serviceWorker' in navigator)) return;
    let requested = false;
    const offer = (worker: ServiceWorker) =>
      toasts.show('A new version of Trailclock is ready.', {
        kind: 'info',
        ms: 120_000,
        action: {
          label: 'Reload',
          run: () => {
            requested = true;
            worker.postMessage('skip-waiting');
          },
        },
      });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (requested) location.reload();
    });
    void navigator.serviceWorker.ready.then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
        });
      });
    });
  }

  const dark = $derived(
    app.theme === 'dark' ||
      (app.theme === 'system' &&
        typeof matchMedia !== 'undefined' &&
        matchMedia('(prefers-color-scheme: dark)').matches),
  );
</script>

<svelte:head>
  <title>{app.config ? `${app.config.name} · Trailclock` : 'Trailclock'}</title>
</svelte:head>

{#if app.phase === 'loading'}
  <div class="splash" aria-busy="true">
    <Logo size={72} />
    <p>Opening the race log…</p>
  </div>
{:else if app.phase === 'locked'}
  <div class="splash">
    <Logo size={72} />
    <h1>Trailclock is open in another tab</h1>
    <p>Only one tab can write to this device's race log at a time. Close the other tab or window, then reload.</p>
    <button class="btn primary big" onclick={() => location.reload()}>Reload</button>
  </div>
{:else if app.phase === 'error'}
  <div class="splash">
    <Logo size={72} />
    <h1>The race log could not be opened</h1>
    <p class="mono">{app.errorMessage}</p>
    <p>Trailclock needs a current browser with WebAssembly and storage enabled (not a private window).</p>
    <button class="btn primary big" onclick={() => location.reload()}>Try again</button>
  </div>
{:else}
  <div class="shell">
    <header class="top">
      <a class="brand" href={resolve('/')} aria-label="Trailclock home">
        <Logo size={34} />
        <span class="name">Trailclock</span>
      </a>
      <div class="race">
        {#if app.config}
          <span class="race-name">{app.config.name}</span>
        {:else}
          <span class="race-name muted">No race selected</span>
        {/if}
      </div>
      <div class="spacer"></div>
      <span class="device-clock num" title="This device's clock">{fmtTimeSec(clock.now, app.config?.timezone)}</span>
      <SyncPill />
      <button
        class="theme"
        aria-label={dark ? 'Use light theme' : 'Use dark theme'}
        onclick={() => app.setTheme(dark ? 'light' : 'dark')}
      >
        {#if dark}<Sun size={20} />{:else}<Moon size={20} />{/if}
      </button>
    </header>
    <div class="body">
      <div class="nav"><Nav /></div>
      <main id="main">
        {@render children()}
      </main>
    </div>
  </div>
  <Toasts />
{/if}

<style>
  .splash {
    min-height: 100vh;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 14px;
    padding: 24px;
    text-align: center;
    max-width: 560px;
    margin: 0 auto;
  }
  .shell {
    min-height: 100vh;
    display: grid;
    grid-template-rows: auto 1fr;
  }
  .top {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px clamp(12px, 2vw, 20px);
    padding-top: calc(10px + env(safe-area-inset-top));
    background: var(--brand);
    color: #fff;
    border-bottom: 1px solid rgb(255 255 255 / 8%);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #fff;
    text-decoration: none;
    font-weight: 800;
    font-size: 1.15rem;
    letter-spacing: -0.01em;
  }
  .race {
    min-width: 0;
    padding-left: 14px;
    border-left: 1px solid rgb(255 255 255 / 18%);
  }
  .race-name {
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
    color: #dbe7f2;
  }
  .device-clock {
    font-weight: 750;
    font-size: 1.1rem;
    color: #fff;
    letter-spacing: 0.01em;
  }
  .theme {
    border: 0;
    background: rgb(255 255 255 / 10%);
    color: #fff;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .body {
    display: grid;
    grid-template-columns: var(--nav-w) 1fr;
    min-height: 0;
  }
  .nav {
    position: sticky;
    top: 61px;
    height: calc(100vh - 61px);
  }
  main {
    min-width: 0;
  }
  @media (max-width: 899px) {
    .body {
      grid-template-columns: 1fr;
    }
    .nav {
      position: static;
      height: auto;
    }
    .name,
    .race {
      display: none;
    }
  }
  @media (max-width: 420px) {
    .device-clock {
      display: none;
    }
  }
  @media print {
    .top,
    .nav {
      display: none;
    }
    .body {
      display: block;
    }
  }
</style>
