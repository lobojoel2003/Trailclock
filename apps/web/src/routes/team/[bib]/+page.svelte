<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { formatDuration, formatSpeed, type CheckpointRecord, type TeamRaceStatus } from '@trailclock/rules';
  import { app } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { fmtDateTime, fmtTime, nowSeconds } from '#lib/format.ts';
  import {
    Award,
    Ban,
    ChevronLeft,
    Dog,
    Flag,
    Gauge,
    Pencil,
    RotateCcw,
    Route,
    Stethoscope,
    Timer,
    TriangleAlert,
  } from '#lib/icons.ts';
  import EntrySheet from '#lib/components/EntrySheet.svelte';
  import RestTimer from '#lib/components/RestTimer.svelte';
  import StatusBadge from '#lib/components/StatusBadge.svelte';
  import WarningList from '#lib/components/WarningList.svelte';

  const bib = $derived(Number(page.params.bib));
  const config = $derived(app.config);
  const tz = $derived(config?.timezone);
  const t = $derived(app.evaluation?.standings.find((x) => x.bib === bib));
  const records = $derived(
    app.race
      ? [
          ...app.race.records.filter((r) => r.bib === bib).map((r) => ({ r, voided: false })),
          ...app.race.voided.filter((r) => r.bib === bib).map((r) => ({ r, voided: true })),
        ].sort((a, b) => a.r.at - b.r.at)
      : [],
  );
  const restState: Record<string, string> = { done: 'ok', resting: 'accent', owed: '', short: 'bad', missed: 'bad' };
  const restLabel: Record<string, string> = {
    done: 'Done',
    resting: 'Resting',
    owed: 'Owed',
    short: 'Short',
    missed: 'Missed',
  };

  let editing = $state<CheckpointRecord | null>(null);
  let statusOpen = $state(false);
  let newStatus = $state<TeamRaceStatus>('scratched');
  let reason = $state('');

  async function setStatus(e: SubmitEvent) {
    e.preventDefault();
    await app.append([
      {
        type: 'team.upsert',
        data:
          newStatus === 'active'
            ? { bib, status: 'active', statusAt: null, statusReason: null }
            : { bib, status: newStatus, statusAt: nowSeconds(), statusReason: reason.trim() || null },
      },
    ]);
    toasts.show(newStatus === 'active' ? `#${bib} reinstated` : `#${bib} marked ${newStatus}`);
    statusOpen = false;
    reason = '';
  }

  async function toggleVoid(r: CheckpointRecord, voided: boolean) {
    await app.append([
      {
        type: 'record.void',
        data: { target: r.id, voided: !voided, ...(voided ? {} : { reason: 'Voided by official' }) },
      },
    ]);
    toasts.show(voided ? 'Entry restored' : 'Entry voided', { kind: 'info' });
  }
</script>

<div class="page">
  <a class="back" href={resolve('/standings')}><ChevronLeft size={18} />Standings</a>
  {#if !t || !config}
    <div class="empty card">No team with bib {page.params.bib} in this race.</div>
  {:else}
    <div class="page-head">
      <div class="title">
        <span class="bib big">{t.bib}</span>
        <div>
          <h1>{t.musher}</h1>
          <p class="row">
            <StatusBadge status={t.status} />
            {#if t.rank}<span class="badge info">Position {t.rank}</span>{/if}
            {#if t.rookie}<span class="badge rookie">Rookie</span>{/if}
            {#if t.team.kennel}<span class="muted">{t.team.kennel}</span>{/if}
            {#if t.team.hometown}<span class="muted">· {t.team.hometown}</span>{/if}
          </p>
          {#if t.team.statusReason}<p class="muted small">Reason: {t.team.statusReason}</p>{/if}
        </div>
      </div>
      <div class="row">
        {#if t.rookie}
          <a class="btn" href={resolve('/report-cards/[[bib]]', { bib: String(t.bib) })}
            ><Award size={18} />Report card</a
          >
        {/if}
        <button
          class="btn"
          onclick={() => {
            statusOpen = !statusOpen;
            newStatus =
              t.status === 'scratched' || t.status === 'withdrawn' || t.status === 'disqualified'
                ? 'active'
                : 'scratched';
          }}
        >
          <Flag size={18} />Race status
        </button>
      </div>
    </div>

    {#if statusOpen}
      <form class="card stack status-form" onsubmit={setStatus}>
        <h2>Change race status</h2>
        <div class="row">
          {#each ['scratched', 'withdrawn', 'disqualified', 'active'] as s (s)}
            <label class="check"
              ><input type="radio" name="status" value={s} bind:group={newStatus} />{s === 'active'
                ? 'Reinstate (active)'
                : s[0]!.toUpperCase() + s.slice(1)}</label
            >
          {/each}
        </div>
        {#if newStatus !== 'active'}
          <label class="field"
            >Reason <input
              bind:value={reason}
              maxlength="300"
              placeholder="e.g. Musher decision in the interest of the team"
            /></label
          >
        {/if}
        <div class="row">
          <button class="btn primary">Save status</button>
          <button type="button" class="btn ghost" onclick={() => (statusOpen = false)}>Cancel</button>
        </div>
      </form>
    {/if}

    <div class="kpis">
      <div class="kpi">
        <div class="label">{t.status === 'finished' ? 'Race time' : 'Time on course'}</div>
        <div class="value">{t.raceTimeMs !== undefined ? formatDuration(t.raceTimeMs, { days: true }) : '—'}</div>
        <div class="sub">started {fmtDateTime(t.startAt, tz)}{t.startLogged ? '' : ' (scheduled)'}</div>
      </div>
      <div class="kpi">
        <div class="label">Distance</div>
        <div class="value">{t.distanceCovered ?? '—'} <span class="unit">{config.rules.units}</span></div>
        <div class="sub"><Gauge size={13} /> moving {formatSpeed(t.movingSpeed, config.rules.units)}</div>
      </div>
      <div class="kpi">
        <div class="label">Dogs</div>
        <div class="value"><Dog size={22} /> {t.dogs ?? '—'}</div>
        <div class="sub">started {t.dogsStart ?? '—'} · dropped {t.dogsDropped}</div>
      </div>
      <div class="kpi">
        <div class="label">Rest owed</div>
        <div class="value">{t.restOwedMs ? formatDuration(t.restOwedMs) : '0m'}</div>
        <div class="sub">start differential {formatDuration(t.differentialMs)}</div>
      </div>
    </div>

    {#if t.currentStop}
      <section class="card">
        <div class="card-head"><h2><Timer size={20} /> In {app.cpName(t.currentStop.checkpointId)}</h2></div>
        <RestTimer stop={t.currentStop} size="lg" />
      </section>
    {/if}

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Mandatory rests</h2></div>
        {#if t.rests.length === 0}
          <p class="muted">This race has no mandatory rests.</p>
        {:else}
          <ul class="rests">
            {#each t.rests as r (r.ruleId)}
              <li>
                <span class="badge {restState[r.state]}">{restLabel[r.state]}</span>
                <div>
                  <strong>{r.label}</strong>
                  <div class="muted small">
                    Required {formatDuration(r.requiredMs)}
                    {#if r.checkpointId}· {app.cpName(r.checkpointId)}{/if}
                    {#if r.takenMs}· taken {formatDuration(r.takenMs)}{/if}
                    {#if r.shortByMs}· <span class="bad-text">short by {formatDuration(r.shortByMs)}</span>{/if}
                    {#if r.makeUpMs}· make up {formatDuration(r.makeUpMs)}{/if}
                    {#if r.state === 'resting' && r.eligibleAt}· eligible {fmtTime(r.eligibleAt, tz)}{/if}
                  </div>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
      <section class="card">
        <div class="card-head"><h2><TriangleAlert size={20} /> Alerts</h2></div>
        <WarningList warnings={t.warnings} linkTeams={false} />
      </section>
    </div>

    <section class="card flush">
      <div class="card-head pad"><h2><Route size={20} /> Checkpoint splits</h2></div>
      <div class="table-wrap">
        <table class="data" data-testid="splits">
          <thead>
            <tr>
              <th>Checkpoint</th><th>In</th><th>Out</th><th class="r">Stop</th><th class="r">Leg</th><th class="r"
                >Speed</th
              ><th class="r">Dogs in/out</th><th>Vet</th><th>Rest</th>
            </tr>
          </thead>
          <tbody>
            {#each t.visits as v (v.checkpointId)}
              <tr>
                <td
                  ><strong>{app.cpName(v.checkpointId)}</strong>{#if v.notes.length}<div class="muted small">
                      {v.notes.join(' · ')}
                    </div>{/if}</td
                >
                <td class="num nowrap">{v.inAt !== undefined ? fmtDateTime(v.inAt, tz) : '—'}</td>
                <td class="num nowrap">{v.outAt !== undefined ? fmtDateTime(v.outAt, tz) : '—'}</td>
                <td class="r num nowrap">{v.stopMs !== undefined ? formatDuration(v.stopMs) : '—'}</td>
                <td class="r num nowrap"
                  >{v.legMs !== undefined ? formatDuration(v.legMs) : '—'}{#if v.legDistance}<div class="muted small">
                      {v.legDistance}
                      {config.rules.units}
                    </div>{/if}</td
                >
                <td class="r num nowrap">{formatSpeed(v.legSpeed, config.rules.units)}</td>
                <td class="r num nowrap"
                  >{v.dogsIn ?? '—'} / {v.dogsOut ?? '—'}{#if v.dropped}<div class="small warn-text">
                      −{v.dropped} dropped
                    </div>{/if}</td
                >
                <td
                  >{#if v.vet}<Stethoscope size={18} />{/if}</td
                >
                <td
                  >{#each v.restRuleIds as id (id)}<span class="badge ok"
                      >{config.rules.rests.find((x) => x.id === id)?.label ?? id}</span
                    >{/each}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    <section class="card flush">
      <div class="card-head pad"><h2>Log entries and audit trail</h2></div>
      <div class="table-wrap">
        <table class="data">
          <thead
            ><tr><th>Time</th><th>Checkpoint</th><th>Entry</th><th>Dogs</th><th>By</th><th>History</th><th></th></tr
            ></thead
          >
          <tbody>
            {#each records as { r, voided } (r.id)}
              <tr class:voided>
                <td class="num nowrap">{fmtDateTime(r.at, tz)}</td>
                <td>{app.cpName(r.checkpointId)}</td>
                <td>
                  <span class="badge {r.kind === 'in' ? 'accent' : 'info'}"
                    >{r.kind === 'in' ? 'Sign in' : 'Sign out'}</span
                  >
                  {#if voided}<span class="badge bad">Voided</span>{/if}
                </td>
                <td class="num">{r.dogs ?? '—'}</td>
                <td class="muted small">{r.by ?? ''}</td>
                <td class="muted small">
                  {#each app.race?.history.get(r.id) ?? [] as h (h.eventId)}<div>
                      {h.summary}{h.by ? ` — ${h.by}` : ''}
                    </div>{/each}
                </td>
                <td class="nowrap">
                  {#if !voided}<button class="btn sm ghost" aria-label="Edit entry" onclick={() => (editing = r)}
                      ><Pencil size={16} /></button
                    >{/if}
                  <button
                    class="btn sm ghost"
                    aria-label={voided ? 'Restore entry' : 'Void entry'}
                    onclick={() => toggleVoid(r, voided)}
                  >
                    {#if voided}<RotateCcw size={16} />{:else}<Ban size={16} />{/if}
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</div>

{#if editing}
  <EntrySheet
    bib={editing.bib}
    kind={editing.kind}
    checkpointId={editing.checkpointId}
    tappedAt={editing.at}
    {editing}
    onclose={() => (editing = null)}
  />
{/if}

<style>
  .back {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 650;
  }
  .title {
    display: flex;
    gap: 16px;
    align-items: center;
  }
  .bib.big {
    font-size: 2rem;
    min-width: 2.2em;
    height: 1.9em;
    border-radius: 14px;
    background: var(--accent);
    color: #fff;
  }
  .title p {
    margin-top: 6px;
  }
  .unit {
    font-size: 1rem;
    color: var(--muted);
  }
  .kpi .sub {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .rests {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 10px;
  }
  .rests li {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .rests .badge {
    min-width: 72px;
    justify-content: center;
  }
  .bad-text {
    color: var(--bad);
    font-weight: 700;
  }
  .warn-text {
    color: var(--warn);
  }
  tr.voided td {
    opacity: 0.55;
    text-decoration: line-through;
  }
  tr.voided td:last-child {
    text-decoration: none;
    opacity: 1;
  }
  .pad {
    padding: 16px 18px 0;
  }
</style>
