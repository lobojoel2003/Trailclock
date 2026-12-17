<script lang="ts">
  import { resolve } from '$app/paths';
  import { createBundle, bundleFileName } from '@trailclock/sync';
  import { app } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { download, logCsv, resultsCsv, splitsCsv, statusText } from '#lib/export.ts';
  import { Award, Download, FileDown, FileText, Printer, Trophy } from '#lib/icons.ts';

  const ev = $derived(app.evaluation);
  const config = $derived(app.config);
  const rookies = $derived(ev?.standings.filter((t) => t.rookie) ?? []);
  const stem = $derived(config?.id ?? 'race');

  function exportAll() {
    if (!ev || !config || !app.race) return;
    download(`${stem}-results.csv`, resultsCsv(ev, config), 'text/csv;charset=utf-8');
    setTimeout(() => download(`${stem}-splits.csv`, splitsCsv(ev, config), 'text/csv;charset=utf-8'), 150);
    setTimeout(() => download(`${stem}-checkpoint-log.csv`, logCsv(app.race!, config), 'text/csv;charset=utf-8'), 300);
    toasts.show('Results, splits and the checkpoint log downloaded');
  }

  async function bundle() {
    if (!app.raceId) return;
    const events = await app.store.events(app.raceId);
    download(
      bundleFileName(app.raceId),
      JSON.stringify(createBundle(app.raceId, events, { node: app.node })),
      'application/json',
    );
  }
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Results and reports</h1>
      <p>Everything officials need after the finish, in one step.</p>
    </div>
    <button class="btn primary big" onclick={exportAll} disabled={!ev} data-testid="export-all"
      ><Download size={20} />Export results package</button
    >
  </div>

  {#if !ev || !config || !app.race}
    <div class="empty card">No race yet.</div>
  {:else}
    <div class="grid-2">
      <section class="card stack">
        <h2><Trophy size={20} /> Results</h2>
        <p class="muted">
          Ranks, start and finish times, race time, start differential, dogs and rule checks for every team.
        </p>
        <div class="row">
          <button
            class="btn"
            onclick={() => download(`${stem}-results.csv`, resultsCsv(ev, config), 'text/csv;charset=utf-8')}
            data-testid="export-results"><FileDown size={18} />Results CSV</button
          >
          <button
            class="btn"
            onclick={() => download(`${stem}-splits.csv`, splitsCsv(ev, config), 'text/csv;charset=utf-8')}
            ><FileDown size={18} />Checkpoint splits CSV</button
          >
          <button
            class="btn"
            onclick={() =>
              download(
                `${stem}-standings.json`,
                JSON.stringify({ race: config, generatedAt: ev.now, standings: ev.standings }, null, 2),
                'application/json',
              )}><FileText size={18} />Standings JSON</button
          >
        </div>
      </section>
      <section class="card stack">
        <h2><FileText size={20} /> Audit trail</h2>
        <p class="muted">
          Every sign-in and sign-out, who recorded it and whether it was voided. The bundle holds the complete edit
          history.
        </p>
        <div class="row">
          <button
            class="btn"
            onclick={() => download(`${stem}-checkpoint-log.csv`, logCsv(app.race!, config), 'text/csv;charset=utf-8')}
            ><FileDown size={18} />Checkpoint log CSV</button
          >
          <button class="btn" onclick={bundle}><FileDown size={18} />Full race bundle</button>
        </div>
      </section>
    </div>

    <section class="card flush">
      <div class="card-head pad">
        <h2><Award size={20} /> Rookie report cards</h2>
        {#if rookies.length}<a class="btn" href={resolve('/report-cards/[[bib]]', {})}
            ><Printer size={18} />Print all ({rookies.length})</a
          >{/if}
      </div>
      {#if rookies.length === 0}
        <div class="empty">No rookies on the roster. Mark rookies on the Teams tab in Setup.</div>
      {:else}
        <table class="data">
          <tbody>
            {#each rookies as t (t.bib)}
              <tr>
                <td><span class="bib">{t.bib}</span></td>
                <td>{t.musher}</td>
                <td class="muted">{t.status === 'finished' ? `Finished, position ${t.rank}` : statusText(t, config)}</td
                >
                <td class="r"
                  ><a class="btn sm" href={resolve('/report-cards/[[bib]]', { bib: String(t.bib) })}
                    ><Printer size={16} />Report card</a
                  ></td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </section>
  {/if}
</div>

<style>
  .pad {
    padding: 16px 18px 0;
  }
  h2 {
    display: flex;
    gap: 8px;
    align-items: center;
  }
</style>
