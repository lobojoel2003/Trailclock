<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { app } from '#lib/state/app.svelte.ts';
  import {
    ClipboardList,
    Download,
    House,
    ListOrdered,
    RefreshCw,
    Settings,
    Timer,
    TriangleAlert,
  } from '#lib/icons.ts';

  const items = [
    { href: resolve('/'), label: 'Home', icon: House, match: (p: string) => p === resolve('/') },
    { href: resolve('/log'), label: 'Log', icon: ClipboardList },
    { href: resolve('/standings'), label: 'Standings', icon: ListOrdered },
    { href: resolve('/rest'), label: 'Rest', icon: Timer },
    { href: resolve('/warnings'), label: 'Alerts', icon: TriangleAlert, badge: true },
    { href: resolve('/setup'), label: 'Setup', icon: Settings },
    { href: resolve('/sync'), label: 'Sync', icon: RefreshCw },
    { href: resolve('/export'), label: 'Export', icon: Download },
  ];

  const violations = $derived(app.evaluation?.warnings.filter((w) => w.severity === 'violation').length ?? 0);
  const active = (item: (typeof items)[number]) =>
    item.match ? item.match(page.url.pathname) : page.url.pathname.startsWith(item.href);
</script>

<nav aria-label="Main">
  {#each items as item (item.href)}
    {@const Icon = item.icon}
    <a href={item.href} aria-current={active(item) ? 'page' : undefined}>
      <span class="icon">
        <Icon size={24} />
        {#if item.badge && violations > 0}<span class="dot" aria-label="{violations} violations">{violations}</span
          >{/if}
      </span>
      <span class="label">{item.label}</span>
    </a>
  {/each}
</nav>

<style>
  nav {
    display: flex;
    background: var(--brand);
    color: #c9d8e6;
  }
  a {
    display: grid;
    justify-items: center;
    gap: 4px;
    padding: 10px 4px;
    color: inherit;
    text-decoration: none;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    border-radius: 14px;
    position: relative;
  }
  a:hover {
    color: #fff;
    text-decoration: none;
  }
  a[aria-current='page'] {
    color: #fff;
  }
  a[aria-current='page'] .icon {
    background: var(--accent);
    color: #fff;
  }
  .icon {
    position: relative;
    display: grid;
    place-items: center;
    width: 52px;
    height: 36px;
    border-radius: 12px;
    transition: background 0.15s ease;
  }
  .dot {
    position: absolute;
    top: -4px;
    right: 2px;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: 999px;
    background: #ff4d4a;
    color: #fff;
    font-size: 0.7rem;
    display: grid;
    place-items: center;
    border: 2px solid var(--brand);
  }
  @media (min-width: 900px) {
    nav {
      flex-direction: column;
      gap: 4px;
      padding: 10px 8px;
      width: var(--nav-w);
      height: 100%;
      overflow-y: auto;
    }
  }
  @media (max-width: 899px) {
    nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 40;
      overflow-x: auto;
      padding: 4px 6px calc(4px + env(safe-area-inset-bottom));
      gap: 2px;
      scrollbar-width: none;
    }
    a {
      flex: 1 0 64px;
    }
  }
</style>
