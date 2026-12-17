<script lang="ts">
  import { onMount } from 'svelte';
  import { declarableRests, formatDuration, vetRequiredAt, type CheckpointRecord } from '@trailclock/rules';
  import type { RecordPatch } from '@trailclock/sync';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { fmtDateTime, fmtTime, fmtTimeSec, fromLocalInput, toLocalInput } from '#lib/format.ts';
  import { Check, LogIn, LogOut, Minus, Plus, Stethoscope, TriangleAlert, X } from '#lib/icons.ts';
  import Stepper from './Stepper.svelte';

  let {
    bib,
    kind,
    checkpointId,
    tappedAt,
    editing,
    onclose,
  }: {
    bib: number;
    kind: 'in' | 'out';
    checkpointId: string;
    tappedAt: number;
    editing?: CheckpointRecord;
    onclose: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  const config = $derived(app.config!);
  const tz = $derived(config.timezone);
  const team = $derived(app.race?.teams.find((t) => t.bib === bib));
  const result = $derived(app.evaluation?.standings.find((t) => t.bib === bib));
  const cpIndex = $derived(config.checkpoints.findIndex((c) => c.id === checkpointId));
  const cp = $derived(config.checkpoints[cpIndex]);
  const visit = $derived(result?.visits.find((v) => v.checkpointId === checkpointId));
  const rests = $derived(kind === 'in' ? declarableRests(config, checkpointId) : []);
  const vetNeeded = $derived(vetRequiredAt(config, cpIndex));

  function initialDogs(): number {
    if (editing?.dogs !== undefined) return editing.dogs;
    if (kind === 'out' && visit?.dogsIn !== undefined) return visit.dogsIn;
    return result?.dogs ?? team?.dogsAtStart ?? config.rules.dogs.maxStart ?? 12;
  }

  // svelte-ignore state_referenced_locally
  let at = $state(editing?.at ?? tappedAt);
  let dogs = $state(initialDogs());
  // svelte-ignore state_referenced_locally
  let vet = $state(editing?.vet ?? (kind === 'out' ? Boolean(visit?.vet) : false));
  // svelte-ignore state_referenced_locally
  let rest = $state(editing?.rest ?? '');
  // svelte-ignore state_referenced_locally
  let note = $state(editing?.note ?? '');
  let editTime = $state(false);
  let saving = $state(false);
  // svelte-ignore state_referenced_locally
  let showNote = $state(Boolean(editing?.note));

  const lastDogs = $derived(kind === 'in' ? result?.dogs : visit?.dogsIn);
  const dropped = $derived(kind === 'out' && visit?.dogsIn !== undefined ? visit.dogsIn - dogs : 0);

  const alerts = $derived.by(() => {
    const list: { level: 'bad' | 'warn' | 'info'; text: string }[] = [];
    if (!editing && kind === 'out' && result?.currentStop?.eligibleAt && at < result.currentStop.eligibleAt) {
      const short = result.currentStop.eligibleAt - at;
      list.push({
        level: 'bad',
        text: `Leaving ${formatDuration(short)} before the mandatory rest ends (eligible ${fmtTime(result.currentStop.eligibleAt, tz)}). Saving will record a violation.`,
      });
    }
    if (kind === 'out' && !vet && vetNeeded)
      list.push({ level: 'warn', text: 'A vet sign-off is required before this team leaves.' });
    if (lastDogs !== undefined && dogs > lastDogs && !config.rules.dogs.allowAdd)
      list.push({ level: 'warn', text: `More dogs than the last count (${lastDogs}). Dogs cannot be added.` });
    if (
      kind === 'in' &&
      cpIndex === config.checkpoints.length - 1 &&
      config.rules.dogs.minFinish !== undefined &&
      dogs < config.rules.dogs.minFinish
    )
      list.push({ level: 'bad', text: `Fewer than ${config.rules.dogs.minFinish} dogs on the towline at the finish.` });
    if (Math.abs(at - clock.now) > 6 * 3_600_000 && !editing)
      list.push({
        level: 'info',
        text: `This time is ${formatDuration(Math.abs(at - clock.now))} from now — check it.`,
      });
    return list;
  });

  onMount(() => {
    dialog.showModal();
  });

  function nudge(minutes: number) {
    at += minutes * 60_000;
  }

  async function save() {
    saving = true;
    // Capture now: the toast's Undo runs after this sheet (and its props) are gone.
    const teamBib = bib;
    const where = cp?.name ?? checkpointId;
    const zone = tz;
    try {
      if (editing) {
        const patch: RecordPatch = {};
        if (at !== editing.at) patch.at = at;
        if (dogs !== editing.dogs) patch.dogs = dogs;
        if (vet !== Boolean(editing.vet)) patch.vet = vet;
        if ((rest || undefined) !== editing.rest) patch.rest = rest || null;
        if ((note.trim() || undefined) !== editing.note) patch.note = note.trim() || null;
        if (Object.keys(patch).length) {
          await app.append([{ type: 'record.amend', data: { target: editing.id, patch } }]);
          toasts.show(`Updated #${teamBib} at ${where}`);
        }
      } else {
        const [event] = await app.append([
          {
            type: 'record.add',
            data: {
              bib: teamBib,
              checkpointId,
              kind,
              at,
              dogs,
              ...(vet ? { vet: true } : {}),
              ...(rest ? { rest } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            },
          },
        ]);
        toasts.show(`#${teamBib} ${kind === 'in' ? 'signed in' : 'signed out'} at ${fmtTime(at, zone)}`, {
          kind: alerts.some((a) => a.level === 'bad') ? 'warn' : 'ok',
          action: {
            label: 'Undo',
            run: async () => {
              await app.append([
                { type: 'record.void', data: { target: event!.id, voided: true, reason: 'Undone by checker' } },
              ]);
              toasts.show(`Entry for #${teamBib} undone`, { kind: 'info' });
            },
          },
        });
      }
      dialog.close();
      onclose();
    } finally {
      saving = false;
    }
  }
</script>

<dialog bind:this={dialog} class="sheet" {onclose} aria-labelledby="sheet-title" data-testid="entry-sheet">
  <form
    method="dialog"
    onsubmit={(e) => {
      e.preventDefault();
      void save();
    }}
  >
    <header>
      <span class="bib big">{bib}</span>
      <div class="title">
        <h2 id="sheet-title">
          {#if kind === 'in'}<LogIn size={22} />{:else}<LogOut size={22} />{/if}
          {editing ? 'Edit' : ''}
          {kind === 'in' ? 'Sign in' : 'Sign out'} · {cp?.name}
        </h2>
        <p class="muted">
          {team?.musher ?? 'Unknown team'}
          {#if team?.rookie}<span class="badge rookie">Rookie</span>{/if}
        </p>
      </div>
      <button type="button" class="btn icon ghost" aria-label="Close" onclick={() => dialog.close()}
        ><X size={24} /></button
      >
    </header>

    <section class="time">
      <div>
        <div class="label">Time</div>
        <div class="clock num" data-testid="entry-time">{fmtTimeSec(at, tz)}</div>
        <div class="muted small">{fmtDateTime(at, tz)}</div>
      </div>
      <div class="row nudges">
        <button type="button" class="btn big" onclick={() => nudge(-1)} aria-label="One minute earlier"
          ><Minus size={20} />1 min</button
        >
        <button type="button" class="btn big" onclick={() => nudge(1)} aria-label="One minute later"
          ><Plus size={20} />1 min</button
        >
        <button type="button" class="btn big ghost" onclick={() => (editTime = !editTime)}>Edit</button>
      </div>
      {#if editTime}
        <label class="field full">
          Exact time <span class="hint">device time zone</span>
          <input
            type="datetime-local"
            step="1"
            value={toLocalInput(at)}
            onchange={(e) => {
              const v = fromLocalInput((e.currentTarget as HTMLInputElement).value);
              if (v) at = v;
            }}
          />
        </label>
      {/if}
    </section>

    <section>
      <div class="label" id="dogs-label">
        Dogs {kind === 'in' ? 'declared on arrival' : 'leaving'}
        {#if lastDogs !== undefined}<span class="muted">· last count {lastDogs}</span>{/if}
        {#if dropped > 0}<span class="badge warn">{dropped} dropped here</span>{/if}
      </div>
      <Stepper bind:value={dogs} min={0} max={24} label="Dog count" />
    </section>

    <section>
      <button
        type="button"
        class="toggle"
        class:on={vet}
        aria-pressed={vet}
        onclick={() => (vet = !vet)}
        data-testid="vet-toggle"
      >
        <Stethoscope size={26} />
        <span>{vet ? 'Vet signed off' : 'Vet sign-off'}</span>
        {#if vetNeeded}<span class="badge {vet ? 'ok' : 'warn'}">{vet ? 'Done' : 'Required here'}</span>{/if}
        {#if vet}<Check size={26} />{/if}
      </button>
    </section>

    {#if rests.length}
      <section>
        <div class="label">Mandatory rest declared</div>
        <div class="choices">
          <button type="button" class="choice" aria-pressed={rest === ''} onclick={() => (rest = '')}>None</button>
          {#each rests as r (r.id)}
            <button type="button" class="choice" aria-pressed={rest === r.id} onclick={() => (rest = r.id)}
              >{r.label}</button
            >
          {/each}
        </div>
      </section>
    {/if}

    <section>
      {#if showNote}
        <label class="field">
          Note
          <textarea
            bind:value={note}
            maxlength="500"
            placeholder="Dropped dog name and reason, gear, anything officials should know"
          ></textarea>
        </label>
      {:else}
        <button type="button" class="btn ghost" onclick={() => (showNote = true)}><Plus size={18} />Add note</button>
      {/if}
    </section>

    {#each alerts as a, i (i)}
      <div class="notice {a.level === 'bad' ? 'bad' : a.level === 'warn' ? 'warn' : ''}" role="alert">
        <TriangleAlert size={20} />
        <span>{a.text}</span>
      </div>
    {/each}

    <footer>
      <button type="button" class="btn big" onclick={() => dialog.close()}>Cancel</button>
      <button
        type="submit"
        class="btn huge {kind === 'in' ? 'primary' : 'dark'}"
        disabled={saving}
        data-testid="save-entry"
      >
        <Check size={26} strokeWidth={3} />
        {editing ? 'Save changes' : kind === 'in' ? 'Save sign-in' : 'Save sign-out'}
      </button>
    </footer>
  </form>
</dialog>

<style>
  .sheet {
    border: 0;
    padding: 0;
    width: min(640px, 100vw);
    max-height: min(96vh, 980px);
    border-radius: 22px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow-lg);
  }
  .sheet::backdrop {
    background: rgb(4 12 20 / 55%);
    backdrop-filter: blur(2px);
  }
  @media (max-width: 680px) {
    .sheet {
      margin: auto 0 0;
      max-width: 100vw;
      border-radius: 22px 22px 0 0;
    }
  }
  form {
    display: grid;
    gap: 18px;
    padding: 20px;
  }
  header {
    display: flex;
    gap: 14px;
    align-items: center;
  }
  .bib.big {
    font-size: 1.8rem;
    min-width: 2.2em;
    height: 1.9em;
    border-radius: 12px;
    background: var(--accent);
    color: #fff;
  }
  .title {
    flex: 1;
    min-width: 0;
  }
  .title h2 {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .title p {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .label {
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-weight: 750;
    color: var(--muted);
    margin-bottom: 8px;
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .time {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 12px;
    align-items: center;
    background: var(--surface-2);
    border-radius: 16px;
    padding: 14px 16px;
  }
  .time .full {
    grid-column: 1 / -1;
  }
  .clock {
    font-size: 2.6rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.05;
  }
  .nudges {
    justify-content: flex-end;
  }
  @media (max-width: 520px) {
    .time {
      grid-template-columns: 1fr;
    }
    .nudges {
      justify-content: flex-start;
    }
  }
  .toggle {
    width: 100%;
    min-height: 72px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 20px;
    border-radius: 16px;
    border: 2px solid var(--line-strong);
    background: var(--surface-2);
    color: var(--ink);
    font: inherit;
    font-size: 1.15rem;
    font-weight: 700;
    cursor: pointer;
    touch-action: manipulation;
  }
  .toggle span:first-of-type {
    flex: 1;
    text-align: left;
  }
  .toggle.on {
    border-color: var(--ok);
    background: var(--ok-soft);
    color: var(--ok);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .choice {
    min-height: 56px;
    padding: 0 18px;
    border-radius: 14px;
    border: 2px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .choice[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }
  footer {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 12px;
    position: sticky;
    bottom: 0;
    background: var(--surface);
    padding-top: 4px;
  }
</style>
