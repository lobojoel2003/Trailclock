<script lang="ts">
  import { Minus, Plus } from '#lib/icons.ts';

  let {
    value = $bindable(0),
    min = 0,
    max = 99,
    label,
    id,
  }: { value?: number; min?: number; max?: number; label: string; id?: string } = $props();

  const set = (v: number) => (value = Math.max(min, Math.min(max, v)));
</script>

<div class="stepper" role="group" aria-label={label}>
  <button type="button" class="step" aria-label="One fewer" onclick={() => set(value - 1)} disabled={value <= min}>
    <Minus size={30} strokeWidth={3} />
  </button>
  <input
    {id}
    type="number"
    inputmode="numeric"
    {min}
    {max}
    aria-label={label}
    {value}
    oninput={(e) => {
      const n = Number((e.currentTarget as HTMLInputElement).value);
      if (Number.isFinite(n)) set(Math.round(n));
    }}
  />
  <button type="button" class="step" aria-label="One more" onclick={() => set(value + 1)} disabled={value >= max}>
    <Plus size={30} strokeWidth={3} />
  </button>
</div>

<style>
  .stepper {
    display: grid;
    grid-template-columns: 76px 1fr 76px;
    gap: 8px;
    align-items: stretch;
  }
  .step {
    min-height: 72px;
    border-radius: 16px;
    border: 1px solid var(--line-strong);
    background: var(--surface-2);
    color: var(--ink);
    display: grid;
    place-items: center;
    cursor: pointer;
    touch-action: manipulation;
  }
  .step:active {
    transform: scale(0.96);
    background: var(--surface-3);
  }
  .step:disabled {
    opacity: 0.4;
  }
  input {
    text-align: center;
    font-size: 2.4rem;
    font-weight: 800;
    min-height: 72px;
    border-radius: 16px;
    font-variant-numeric: tabular-nums;
    -moz-appearance: textfield;
    appearance: textfield;
  }
  input::-webkit-outer-spin-button,
  input::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
</style>
