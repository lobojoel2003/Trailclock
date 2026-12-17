<script lang="ts">
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { X } from '#lib/icons.ts';
</script>

<div class="toasts" aria-live="polite">
  {#each toasts.items as t (t.id)}
    <div class="toast {t.kind}" role="status">
      <span>{t.message}</span>
      {#if t.action}
        <button
          class="btn sm"
          onclick={async () => {
            toasts.dismiss(t.id);
            await t.action!.run();
          }}>{t.action.label}</button
        >
      {/if}
      <button class="close" aria-label="Dismiss" onclick={() => toasts.dismiss(t.id)}><X size={16} /></button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    left: 50%;
    bottom: calc(96px + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    display: grid;
    gap: 8px;
    z-index: 60;
    width: min(560px, calc(100vw - 24px));
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 12px 12px 16px;
    border-radius: 14px;
    background: var(--ink);
    color: var(--surface);
    box-shadow: var(--shadow-lg);
    font-weight: 600;
    animation: rise 0.18s ease-out;
  }
  .toast span {
    flex: 1;
  }
  .toast.warn {
    background: var(--warn);
    color: #fff;
  }
  .toast.bad {
    background: var(--bad);
    color: #fff;
  }
  .close {
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
  }
  @keyframes rise {
    from {
      transform: translateY(8px);
      opacity: 0;
    }
  }
  @media (min-width: 900px) {
    .toasts {
      bottom: 24px;
    }
  }
</style>
