<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { formatDuration, formatSpeed } from '@trailclock/rules';
  import { app, APP_VERSION } from '#lib/state/app.svelte.ts';
  import { fmtDate, fmtDateTime } from '#lib/format.ts';
  import { statusText } from '#lib/export.ts';
  import { ChevronLeft, Printer } from '#lib/icons.ts';
  import Logo from '#lib/components/Logo.svelte';

  const config = $derived(app.config);
  const tz = $derived(config?.timezone);
  const bibParam = $derived(page.params.bib);
  const teams = $derived(
    (app.evaluation?.standings ?? [])
      .filter((t) => (bibParam ? String(t.bib) === bibParam : t.rookie))
      .sort((a, b) => a.bib - b.bib),
  );
  const DAY = 86_400_000;
</script>

<div class="toolbar no-print">
  <a class="btn" href={resolve('/export')}><ChevronLeft size={18} />Back</a>
  <button class="btn primary" onclick={() => window.print()}><Printer size={18} />Print or save as PDF</button>
</div>

{#if !config || teams.length === 0}
  <div class="page"><div class="empty card">No report cards to show.</div></div>
{:else}
  {#each teams as t (t.bib)}
    {@const violations = t.warnings.filter((w) => w.severity === 'violation')}
    <article class="sheet">
      <header>
        <Logo size={44} />
        <div>
          <h1>Rookie report card</h1>
          <p>{config.name} · {fmtDate(config.startAt, tz)}</p>
        </div>
        <div class="bibbox"><span>Bib</span><strong>{t.bib}</strong></div>
      </header>

      <section class="grid">
        <div><span class="k">Musher</span><span class="v">{t.musher}</span></div>
        <div><span class="k">Kennel</span><span class="v">{t.team.kennel ?? '—'}</span></div>
        <div><span class="k">Hometown</span><span class="v">{t.team.hometown ?? '—'}</span></div>
        <div>
          <span class="k">Result</span><span class="v"
            >{t.status === 'finished' ? `Finished, position ${t.rank}` : statusText(t, config)}{t.team.statusReason
              ? ` (${t.team.statusReason})`
              : ''}</span
          >
        </div>
        <div><span class="k">Start</span><span class="v">{fmtDateTime(t.startAt, tz)}</span></div>
        <div><span class="k">Finish</span><span class="v">{t.finishAt ? fmtDateTime(t.finishAt, tz) : '—'}</span></div>
        <div>
          <span class="k">Race time</span><span class="v"
            >{t.finishAt && t.raceTimeMs !== undefined ? formatDuration(t.raceTimeMs, { days: true }) : '—'}</span
          >
        </div>
        <div>
          <span class="k">Dogs start / end / dropped</span><span class="v"
            >{t.dogsStart ?? '—'} / {t.dogs ?? '—'} / {t.dogsDropped}</span
          >
        </div>
        <div>
          <span class="k">Report due to qualifying body</span><span class="v"
            >{t.finishAt ? fmtDate(t.finishAt + 10 * DAY, tz) : 'within 10 days of finishing'}</span
          >
        </div>
      </section>

      <h2>Mandatory rests</h2>
      <table>
        <thead><tr><th>Rule</th><th>Where</th><th>Required</th><th>Taken</th><th>Result</th></tr></thead>
        <tbody>
          {#each t.rests as r (r.ruleId)}
            <tr
              ><td>{r.label}</td><td>{app.cpName(r.checkpointId)}</td><td>{formatDuration(r.requiredMs)}</td><td
                >{r.takenMs ? formatDuration(r.takenMs) : '—'}</td
              ><td>{r.state}{r.shortByMs ? `, short ${formatDuration(r.shortByMs)}` : ''}</td></tr
            >
          {:else}
            <tr><td colspan="5">No mandatory rests in this race.</td></tr>
          {/each}
        </tbody>
      </table>

      <h2>Checkpoint times</h2>
      <table>
        <thead
          ><tr
            ><th>Checkpoint</th><th>In</th><th>Out</th><th>Stop</th><th>Leg</th><th>Speed</th><th>Dogs</th><th>Vet</th
            ></tr
          ></thead
        >
        <tbody>
          {#each t.visits as v (v.checkpointId)}
            <tr>
              <td>{app.cpName(v.checkpointId)}</td>
              <td>{v.inAt ? fmtDateTime(v.inAt, tz) : '—'}</td>
              <td>{v.outAt ? fmtDateTime(v.outAt, tz) : '—'}</td>
              <td>{v.stopMs !== undefined ? formatDuration(v.stopMs) : '—'}</td>
              <td>{v.legMs !== undefined ? formatDuration(v.legMs) : '—'}</td>
              <td>{formatSpeed(v.legSpeed, config.rules.units)}</td>
              <td>{v.dogsIn ?? '—'}/{v.dogsOut ?? '—'}</td>
              <td>{v.vet ? '✓' : ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>

      <h2>Rule checks</h2>
      {#if violations.length === 0}
        <p>No rule violations recorded by Trailclock.</p>
      {:else}
        <ul>
          {#each violations as w (w.key)}<li>{w.message}</li>{/each}
        </ul>
      {/if}

      <h2>Race official's evaluation</h2>
      <div class="eval">
        {#each ['Dog care and handling', 'Trail and camping skills', 'Knowledge of and respect for the rules', 'Sportsmanship and conduct'] as item (item)}
          <div class="item"><span>{item}</span><span class="boxes">☐ Excellent ☐ Satisfactory ☐ Needs work</span></div>
        {/each}
        <div class="item"><span>Recommended as qualified</span><span class="boxes">☐ Yes ☐ No</span></div>
      </div>
      <div class="lines"><span>Comments</span><i></i><i></i><i></i></div>
      <div class="sign">
        <div><i></i><span>Race marshal / judge — name and signature</span></div>
        <div><i></i><span>Date</span></div>
      </div>
      <footer>
        Generated by Trailclock v{APP_VERSION} from the race's checkpoint log. Check every entry against the official race
        records before submitting.
      </footer>
    </article>
  {/each}
{/if}

<style>
  .toolbar {
    display: flex;
    gap: 10px;
    padding: 16px clamp(14px, 3vw, 32px);
  }
  .sheet {
    background: #fff;
    color: #111;
    max-width: 820px;
    margin: 0 auto 28px;
    padding: 36px 40px;
    border-radius: 6px;
    box-shadow: var(--shadow);
    font-size: 13px;
    page-break-after: always;
  }
  header {
    display: flex;
    gap: 16px;
    align-items: center;
    border-bottom: 3px solid #0b2236;
    padding-bottom: 14px;
    margin-bottom: 16px;
  }
  header div:nth-child(2) {
    flex: 1;
  }
  h1 {
    font-size: 22px;
  }
  h2 {
    font-size: 14px;
    margin: 18px 0 6px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #0b2236;
  }
  .bibbox {
    display: grid;
    text-align: center;
    border: 2px solid #0b2236;
    border-radius: 8px;
    padding: 4px 14px;
  }
  .bibbox span {
    font-size: 10px;
    text-transform: uppercase;
  }
  .bibbox strong {
    font-size: 26px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px 18px;
  }
  .grid div {
    display: grid;
  }
  .k {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #555;
  }
  .v {
    font-weight: 600;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    padding: 4px 6px;
    border-bottom: 1px solid #ddd;
  }
  th {
    font-size: 10px;
    text-transform: uppercase;
    color: #555;
  }
  .eval {
    display: grid;
    gap: 6px;
  }
  .item {
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }
  .boxes {
    white-space: nowrap;
  }
  .lines {
    display: grid;
    gap: 18px;
    margin-top: 14px;
  }
  .lines i,
  .sign i {
    display: block;
    border-bottom: 1px solid #999;
    height: 1px;
  }
  .sign {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 24px;
    margin-top: 36px;
  }
  .sign span {
    font-size: 10px;
    color: #555;
  }
  footer {
    margin-top: 22px;
    font-size: 10px;
    color: #666;
  }
  @media print {
    .sheet {
      box-shadow: none;
      margin: 0;
      padding: 0;
      max-width: none;
    }
  }
</style>
