<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { formatClock, formatDuration, type CheckpointRecord, type TeamResult } from '@trailclock/rules';
  import { app, clock } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { fmtRelative, fmtTime, nowSeconds } from '#lib/format.ts';
  import {
    Ban,
    ChevronLeft,
    ClipboardList,
    Dog,
    Keyboard,
    MapPin,
    Pencil,
    RotateCcw,
    Stethoscope,
    X,
  } from '#lib/icons.ts';
  import EntrySheet from '#lib/components/EntrySheet.svelte';

  type Sheet = { bib: number; kind: 'in' | 'out'; at: number; editing?: CheckpointRecord };
  let sheet = $state<Sheet | null>(null);
  let keypad = $state('');
  let showKeypad = $state(false);
  let tab = $state<'arriving' | 'here' | 'left'>('arriving');

  const config = $derived(app.config);
  const tz = $derived(config?.timezone);
  const cpIndex = $derived(
    config && app.checkpointId ? config.checkpoints.findIndex((c) => c.id === app.checkpointId) : -1,
  );
  const cp = $derived(cpIndex >= 0 ? config!.checkpoints[cpIndex] : undefined);
  const isStart = $derived(cpIndex === 0);
  const isFinish = $derived(config ? cpIndex === config.checkpoints.length - 1 : false);
  const standings = $derived(app.evaluation?.standings ?? []);
  const out = (t: TeamResult) => ['scratched', 'withdrawn', 'disqualified'].includes(t.status);

  const here = $derived(
    standings
      .filter((t) => t.status === 'in-checkpoint' && t.position?.checkpointId === cp?.id)
      .sort((a, b) => (a.currentStop?.since ?? 0) - (b.currentStop?.since ?? 0)),
  );
  const arriving = $derived(
    standings
      .filter((t) => {
        if (out(t) || t.status === 'finished') return false;
        if (isStart) return !t.startLogged;
        return (t.position?.index ?? -1) < cpIndex;
      })
      .sort(
        (a, b) =>
          (b.position?.index ?? -1) - (a.position?.index ?? -1) ||
          (a.position?.at ?? a.startAt) - (b.position?.at ?? b.startAt),
      ),
  );
  const left = $derived(
    standings
      .filter((t) => {
        const v = t.visits.find((x) => x.checkpointId === cp?.id);
        if (!v) return false;
        return isFinish
          ? v.inAt !== undefined
          : v.outAt !== undefined && !(t.status === 'in-checkpoint' && t.position?.checkpointId === cp?.id);
      })
      .sort((a, b) => {
        const va = a.visits.find((x) => x.checkpointId === cp?.id)!;
        const vb = b.visits.find((x) => x.checkpointId === cp?.id)!;
        return isFinish ? (vb.inAt ?? 0) - (va.inAt ?? 0) : (vb.outAt ?? 0) - (va.outAt ?? 0);
      }),
  );
  const outOfRace = $derived(standings.filter(out));
  const shown = $derived(tab === 'arriving' ? arriving : tab === 'here' ? here : left);
  const recent = $derived(
    app.race
      ? [...app.race.records.filter((r) => r.checkpointId === cp?.id)].sort((a, b) => b.at - a.at).slice(0, 15)
      : [],
  );
  const musher = (bib: number) => app.race?.teams.find((t) => t.bib === bib)?.musher ?? `Bib ${bib}`;
  const lastName = (name: string) => name.split(' ').slice(-1)[0];

  let lastCp: string | undefined;
  $effect(() => {
    // Open on the most useful tab when the checkpoint changes (not after every entry).
    const id = cp?.id;
    if (id && id !== lastCp) {
      lastCp = id;
      window.scrollTo({ top: 0 });
      tab = untrack(() => (here.length && !arriving.length ? 'here' : 'arriving'));
    }
  });

  function tap(t: TeamResult) {
    const at = nowSeconds();
    if (isStart) return (sheet = { bib: t.bib, kind: 'out', at });
    if (isFinish) return (sheet = { bib: t.bib, kind: 'in', at });
    const inHere = t.status === 'in-checkpoint' && t.position?.checkpointId === cp?.id;
    sheet = { bib: t.bib, kind: inHere ? 'out' : 'in', at };
  }

  function goKeypad() {
    const bib = Number(keypad);
    const team = standings.find((t) => t.bib === bib);
    if (!keypad || !team) {
      toasts.show(`No team with bib ${keypad || '—'} on the roster`, { kind: 'warn' });
      return;
    }
    keypad = '';
    showKeypad = false;
    tap(team);
  }

  async function voidRecord(r: CheckpointRecord) {
    await app.append([{ type: 'record.void', data: { target: r.id, voided: true, reason: 'Voided at checkpoint' } }]);
    toasts.show(`Entry for #${r.bib} voided`, {
      kind: 'info',
      action: {
        label: 'Restore',
        run: async () => {
          await app.append([{ type: 'record.void', data: { target: r.id, voided: false } }]);
        },
      },
    });
  }
</script>

{#if !config}
  <div class="page">
    <div class="empty card">
      <ClipboardList size={32} />Create or load a race first. <a class="btn primary" href={resolve('/')}>Go to home</a>
    </div>
  </div>
{:else if !cp}
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Where are you logging?</h1>
        <p>Pick this tablet's checkpoint. You can change it any time.</p>
      </div>
    </div>
    <div class="cp-grid">
      {#each config.checkpoints as c, i (c.id)}
        <button class="cp-choice" onclick={() => app.setCheckpoint(c.id)} data-testid="choose-{c.id}">
          <span class="code">{c.code}</span>
          <span class="name">{c.name}</span>
          <span class="muted small"
            >{i === 0 ? 'Start' : i === config.checkpoints.length - 1 ? 'Finish' : `Checkpoint ${i}`}</span
          >
        </button>
      {/each}
    </div>
  </div>
{:else}
  <div class="page">
    <div class="page-head">
      <div>
        <p class="eyebrow"><MapPin size={16} /> Logging at</p>
        <h1 data-testid="log-checkpoint">{cp.name}</h1>
      </div>
      <div class="row">
        <button class="btn big" onclick={() => (showKeypad = !showKeypad)} aria-expanded={showKeypad}
          ><Keyboard size={22} />Enter bib</button
        >
        <button class="btn big ghost" onclick={() => app.setCheckpoint(null)}
          ><ChevronLeft size={20} />Change checkpoint</button
        >
      </div>
    </div>

    {#if showKeypad}
      <section class="card keypad-card">
        <div class="display num" aria-live="polite">{keypad || 'Bib #'}</div>
        <div class="keypad">
          {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d (d)}
            <button class="key" onclick={() => (keypad = (keypad + d).slice(0, 4))}>{d}</button>
          {/each}
          <button class="key" aria-label="Delete" onclick={() => (keypad = keypad.slice(0, -1))}><X size={28} /></button
          >
          <button class="key" onclick={() => (keypad = (keypad + '0').slice(0, 4))}>0</button>
          <button class="key go" onclick={goKeypad}>Go</button>
        </div>
      </section>
    {/if}

    <div class="tabs segmented" role="group" aria-label="Views">
      {#if !isFinish}
        <button aria-pressed={tab === 'arriving'} onclick={() => (tab = 'arriving')}>
          {isStart ? 'To start' : 'Arriving'} <span class="badge">{arriving.length}</span>
        </button>
      {:else}
        <button aria-pressed={tab === 'arriving'} onclick={() => (tab = 'arriving')}>
          Still racing <span class="badge">{arriving.length}</span>
        </button>
      {/if}
      {#if !isStart && !isFinish}
        <button aria-pressed={tab === 'here'} onclick={() => (tab = 'here')} data-testid="tab-here">
          In checkpoint <span class="badge accent">{here.length}</span>
        </button>
      {/if}
      <button aria-pressed={tab === 'left'} onclick={() => (tab = 'left')}>
        {isFinish ? 'Finished' : isStart ? 'Started' : 'Left'} <span class="badge">{left.length}</span>
      </button>
    </div>

    {#if shown.length === 0}
      <div class="empty card">
        {#if tab === 'arriving'}No teams are on their way here.{:else if tab === 'here'}No teams are in {cp.name} right now.{:else}No
          team has {isFinish ? 'finished' : 'left'} yet.{/if}
      </div>
    {:else}
      <div class="bibs" data-testid="team-grid">
        {#each shown as t (t.bib)}
          {@const v = t.visits.find((x) => x.checkpointId === cp.id)}
          <button
            class="bib-btn {tab}"
            onclick={() => tap(t)}
            data-testid="bib-{t.bib}"
            disabled={tab === 'left' && !isFinish}
          >
            <span class="n num">{t.bib}</span>
            <span class="who"
              >{lastName(t.musher)}{#if t.rookie}<span class="r">R</span>{/if}</span
            >
            <span class="sub small">
              {#if tab === 'here' && t.currentStop}
                {#if t.currentStop.eligibleAt && t.currentStop.eligibleAt > clock.now}
                  <span class="wait">{formatClock(t.currentStop.eligibleAt - clock.now)}</span>
                {:else if t.currentStop.eligibleAt}
                  <span class="go">Free to go</span>
                {:else}
                  {formatDuration(clock.now - t.currentStop.since)} in
                {/if}
              {:else if tab === 'left'}
                {isFinish ? `in ${fmtTime(v?.inAt, tz)}` : `out ${fmtTime(v?.outAt, tz)}`}
              {:else if t.position}
                {t.position.phase === 'out' ? 'left' : 'at'}
                {app.config?.checkpoints[t.position.index]?.code}
                {fmtRelative(t.position.at, clock.now)}
              {:else}
                starts {fmtTime(t.startAt, tz)}
              {/if}
            </span>
            <span class="action">{tab === 'here' || isStart ? 'Sign out' : tab === 'left' ? '' : 'Sign in'}</span>
          </button>
        {/each}
      </div>
    {/if}

    {#if outOfRace.length}
      <p class="muted small">Out of race: {outOfRace.map((t) => `#${t.bib} ${t.musher} (${t.status})`).join(', ')}</p>
    {/if}

    <section class="card flush">
      <div class="card-head pad"><h2>Recent entries at {cp.name}</h2></div>
      {#if recent.length === 0}
        <div class="empty">Entries appear here as you log them.</div>
      {:else}
        <div class="table-wrap">
          <table class="data">
            <thead
              ><tr
                ><th>Time</th><th>Bib</th><th>Musher</th><th>Entry</th><th>Dogs</th><th>Vet</th><th>By</th><th></th></tr
              ></thead
            >
            <tbody>
              {#each recent as r (r.id)}
                <tr>
                  <td class="num nowrap"><strong>{fmtTime(r.at, tz)}</strong></td>
                  <td><span class="bib">{r.bib}</span></td>
                  <td>{musher(r.bib)}</td>
                  <td>
                    <span class="badge {r.kind === 'in' ? 'accent' : 'info'}"
                      >{r.kind === 'in' ? 'Sign in' : 'Sign out'}</span
                    >
                    {#if r.rest}<span class="badge warn"
                        >{config.rules.rests.find((x) => x.id === r.rest)?.label ?? r.rest}</span
                      >{/if}
                    {#if r.note}<div class="muted small">{r.note}</div>{/if}
                  </td>
                  <td class="num nowrap"><Dog size={14} /> {r.dogs ?? '—'}</td>
                  <td
                    >{#if r.vet}<Stethoscope size={18} />{/if}</td
                  >
                  <td class="muted small">{r.by ?? ''}</td>
                  <td class="nowrap">
                    <button
                      class="btn sm ghost"
                      aria-label="Edit entry"
                      onclick={() => (sheet = { bib: r.bib, kind: r.kind, at: r.at, editing: r })}
                      ><Pencil size={16} /></button
                    >
                    <button class="btn sm ghost" aria-label="Void entry" onclick={() => voidRecord(r)}
                      ><Ban size={16} /></button
                    >
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
      {#if app.race?.voided.some((r) => r.checkpointId === cp.id)}
        <p class="muted small pad-b">
          <RotateCcw size={14} /> Voided entries stay in the audit trail and can be restored from the team page.
        </p>
      {/if}
    </section>
  </div>
{/if}

{#if sheet && cp}
  <EntrySheet
    bib={sheet.bib}
    kind={sheet.kind}
    checkpointId={cp.id}
    tappedAt={sheet.at}
    editing={sheet.editing}
    onclose={() => (sheet = null)}
  />
{/if}

<style>
  .eyebrow {
    display: flex;
    gap: 6px;
    align-items: center;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 0.78rem;
    font-weight: 750;
    color: var(--accent);
  }
  h1 {
    font-size: clamp(1.8rem, 4vw, 2.6rem);
  }
  .cp-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  }
  .cp-choice {
    display: grid;
    gap: 4px;
    text-align: left;
    padding: 18px;
    min-height: 110px;
    border-radius: var(--radius);
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
    box-shadow: var(--shadow);
  }
  .cp-choice:hover {
    border-color: var(--accent);
  }
  .cp-choice .code {
    font-weight: 800;
    color: var(--accent);
    letter-spacing: 0.08em;
  }
  .cp-choice .name {
    font-size: 1.2rem;
    font-weight: 750;
  }
  .tabs {
    justify-self: start;
    flex-wrap: wrap;
  }
  .tabs button {
    min-height: 52px;
    font-size: 1.05rem;
    padding: 0 18px;
    display: inline-flex;
    gap: 8px;
    align-items: center;
  }
  .bibs {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
  .bib-btn {
    display: grid;
    gap: 2px;
    justify-items: start;
    text-align: left;
    padding: 14px 16px;
    min-height: 132px;
    border-radius: 18px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
    box-shadow: var(--shadow);
    touch-action: manipulation;
    position: relative;
  }
  .bib-btn:active {
    transform: scale(0.97);
  }
  .bib-btn:disabled {
    cursor: default;
    opacity: 0.75;
    box-shadow: none;
  }
  .bib-btn.here {
    border-color: var(--accent);
    background: linear-gradient(180deg, var(--accent-soft), var(--surface) 70%);
  }
  .bib-btn .n {
    font-size: 2.6rem;
    font-weight: 850;
    line-height: 1;
    letter-spacing: -0.03em;
  }
  .who {
    font-weight: 700;
    font-size: 1.05rem;
    display: flex;
    gap: 6px;
    align-items: center;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .r {
    font-size: 0.7rem;
    background: var(--ice-soft);
    color: var(--ice);
    border-radius: 6px;
    padding: 0 5px;
    font-weight: 800;
  }
  .sub {
    color: var(--muted);
  }
  .wait {
    color: var(--accent);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .go {
    color: var(--ok);
    font-weight: 800;
  }
  .action {
    position: absolute;
    top: 12px;
    right: 12px;
    font-size: 0.72rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .keypad-card {
    display: grid;
    gap: 12px;
    max-width: 420px;
  }
  .display {
    font-size: 2.6rem;
    font-weight: 850;
    text-align: center;
    padding: 8px;
    border-radius: 14px;
    background: var(--surface-2);
  }
  .keypad {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  .key {
    min-height: 72px;
    border-radius: 16px;
    border: 1px solid var(--line-strong);
    background: var(--surface-2);
    color: var(--ink);
    font: inherit;
    font-size: 1.8rem;
    font-weight: 800;
    cursor: pointer;
    display: grid;
    place-items: center;
    touch-action: manipulation;
  }
  .key:active {
    background: var(--surface-3);
  }
  .key.go {
    background: var(--accent);
    color: #fff;
    border: 0;
  }
  .pad {
    padding: 16px 18px 0;
  }
  .pad-b {
    padding: 0 18px 14px;
  }
</style>
