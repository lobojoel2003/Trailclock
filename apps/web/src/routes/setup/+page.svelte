<script lang="ts">
  import { resolve } from '$app/paths';
  import {
    courseLength,
    formatDuration,
    parseDuration,
    slugify,
    suggestCode,
    validateRaceConfig,
    validateTeams,
    type CheckpointDef,
    type RaceConfig,
    type RestRule,
    type TeamEntry,
  } from '@trailclock/rules';
  import type { EventInput } from '@trailclock/sync';
  import { app } from '#lib/state/app.svelte.ts';
  import { toasts } from '#lib/state/toast.svelte.ts';
  import { deviceZone, fromLocalInput, toLocalInput } from '#lib/format.ts';
  import { parseRosterCsv } from '#lib/export.ts';
  import { ChevronLeft, ChevronRight, CircleAlert, Plus, RotateCcw, Settings, Trash, Upload } from '#lib/icons.ts';

  type Tab = 'race' | 'course' | 'rules' | 'roster';
  const ROSTER_EXAMPLE = '2, Ada Lindqvist, no, Northwind Kennel, Two Rivers, 12\n3, Bo Kerrigan, yes';
  let tab = $state<Tab>('race');

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  let draft = $state<RaceConfig | null>(null);
  let roster = $state<TeamEntry[]>([]);
  let loadedFor = $state<string | null>(null);
  let pasteOpen = $state(false);
  let paste = $state('');

  function load() {
    draft = app.config ? clone(app.config) : null;
    roster = clone(app.race?.teams ?? []);
    loadedFor = app.raceId;
  }

  $effect(() => {
    if (app.raceId !== loadedFor || (!draft && app.config)) load();
  });

  const issues = $derived(draft ? [...validateRaceConfig(draft), ...validateTeams(roster)] : []);
  const errors = $derived(issues.filter((i) => i.severity === 'error'));
  const dirty = $derived(
    Boolean(draft && app.config) &&
      (JSON.stringify(draft) !== JSON.stringify(app.config) ||
        JSON.stringify(roster) !== JSON.stringify(app.race?.teams ?? [])),
  );
  const zones = (() => {
    try {
      return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
    } catch {
      return [
        'America/Anchorage',
        'America/Whitehorse',
        'America/Edmonton',
        'America/Chicago',
        'Europe/Oslo',
        'Europe/Stockholm',
        'UTC',
      ];
    }
  })();

  async function save() {
    if (!draft || !app.config || errors.length) return;
    const inputs: EventInput[] = [];
    const patch: Record<string, unknown> = {};
    for (const key of ['name', 'startAt', 'timezone', 'notes', 'checkpoints', 'rules'] as const) {
      if (JSON.stringify(draft[key]) !== JSON.stringify(app.config[key])) patch[key] = draft[key] ?? null;
    }
    if (Object.keys(patch).length) inputs.push({ type: 'race.config', data: $state.snapshot(patch) as never });

    const before = new Map((app.race?.teams ?? []).map((t) => [t.bib, t]));
    const after = new Set(roster.map((t) => t.bib));
    roster.forEach((t, i) => {
      const entry: TeamEntry = { ...$state.snapshot(t), startPosition: i + 1 };
      const prev = before.get(t.bib);
      const fields = ['musher', 'rookie', 'kennel', 'hometown', 'dogsAtStart', 'startPosition'] as const;
      const data: Record<string, unknown> = { bib: t.bib };
      for (const f of fields) {
        const value = entry[f] === '' || entry[f] === false ? undefined : entry[f];
        const old = prev?.[f] === false ? undefined : prev?.[f];
        if (!prev || value !== old) data[f] = value ?? null;
      }
      if (Object.keys(data).length > 1) inputs.push({ type: 'team.upsert', data: data as never });
    });
    for (const bib of before.keys()) if (!after.has(bib)) inputs.push({ type: 'team.remove', data: { bib } });

    if (!inputs.length) return;
    await app.append(inputs);
    load();
    toasts.show('Race setup saved');
  }

  function addCheckpoint() {
    if (!draft) return;
    const name = `Checkpoint ${draft.checkpoints.length - 1}`;
    const taken = draft.checkpoints.map((c) => c.code);
    let id = slugify(name);
    while (draft.checkpoints.some((c) => c.id === id)) id = `${id}-x`;
    draft.checkpoints.splice(draft.checkpoints.length - 1, 0, {
      id,
      code: suggestCode(name, taken),
      name,
      distanceFromPrev: 0,
    });
  }

  function renameCheckpoint(cp: CheckpointDef, name: string) {
    cp.name = name;
    if (!app.config?.checkpoints.some((c) => c.id === cp.id)) {
      let id = slugify(name);
      while (draft!.checkpoints.some((c) => c !== cp && c.id === id)) id = `${id}-x`;
      cp.id = id;
      cp.code = suggestCode(
        name,
        draft!.checkpoints.filter((c) => c !== cp).map((c) => c.code),
      );
    }
  }

  function move<T>(list: T[], i: number, by: number) {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
  }

  function addRest() {
    if (!draft) return;
    let id = 'rest';
    for (let n = 1; draft.rules.rests.some((r) => r.id === id); n++) id = `rest-${n}`;
    draft.rules.rests.push({ id, label: 'New mandatory rest', kind: 'single', minutes: 240 });
  }

  function toggleAt(rule: RestRule, target: string, on: boolean) {
    const rest = (rule.at ?? []).filter((t) => t !== target);
    const next = on ? [...rest, target] : rest;
    rule.at = next.length ? next : undefined;
  }

  function addTeam() {
    const bib = Math.max(0, ...roster.map((t) => t.bib)) + 1;
    roster.push({ bib, musher: '' });
  }

  function importRoster() {
    const rows = parseRosterCsv(paste);
    let added = 0;
    for (const row of rows) {
      const existing = roster.find((t) => t.bib === row.bib);
      if (existing) Object.assign(existing, row);
      else {
        roster.push(row);
        added += 1;
      }
    }
    toasts.show(`${rows.length} rows read, ${added} new teams. Review, then save.`, {
      kind: rows.length ? 'ok' : 'warn',
    });
    paste = '';
    pasteOpen = false;
  }
</script>

<div class="page">
  <div class="page-head">
    <div>
      <h1>Race setup</h1>
      <p>Course, rules and roster are configuration: every device gets the same copy when it syncs.</p>
    </div>
    {#if draft}
      <div class="row">
        <button class="btn" onclick={load} disabled={!dirty}><RotateCcw size={18} />Discard</button>
        <button class="btn primary big" onclick={save} disabled={!dirty || errors.length > 0} data-testid="save-setup"
          >Save changes</button
        >
      </div>
    {/if}
  </div>

  {#if !draft}
    <div class="empty card">
      <Settings size={32} />No race selected. <a class="btn primary" href={resolve('/')}>Create or load a race</a>
    </div>
  {:else}
    <div class="segmented tabs" role="group" aria-label="Views">
      {#each [['race', 'Race'], ['course', 'Course'], ['rules', 'Rules'], ['roster', `Teams (${roster.length})`]] as [id, label] (id)}
        <button aria-pressed={tab === id} onclick={() => (tab = id as Tab)}>{label}</button>
      {/each}
    </div>

    {#if issues.length}
      <div class="notice {errors.length ? 'bad' : 'warn'}">
        <CircleAlert size={20} />
        <ul class="issues">
          {#each issues as i, n (n)}<li><span class="mono small">{i.path}</span> {i.message}</li>{/each}
        </ul>
      </div>
    {/if}

    {#if tab === 'race'}
      <section class="card form-grid">
        <label class="field wide">Race name <input bind:value={draft.name} maxlength="120" /></label>
        <label class="field">
          First start <span class="hint">device time ({deviceZone()})</span>
          <input
            type="datetime-local"
            value={toLocalInput(draft.startAt).slice(0, 16)}
            onchange={(e) => {
              const v = fromLocalInput((e.currentTarget as HTMLInputElement).value);
              if (v) draft!.startAt = v;
            }}
          />
        </label>
        <label class="field">
          Race time zone <span class="hint">used to display times</span>
          <input
            list="zones"
            value={draft.timezone ?? ''}
            onchange={(e) => (draft!.timezone = (e.currentTarget as HTMLInputElement).value || undefined)}
            placeholder={deviceZone()}
          />
          <datalist id="zones"
            >{#each zones as z (z)}<option value={z}></option>{/each}</datalist
          >
        </label>
        <label class="field"
          >Start
          <select bind:value={draft.rules.start.mode}>
            <option value="interval">Interval start</option>
            <option value="mass">Mass start</option>
          </select>
        </label>
        {#if draft.rules.start.mode === 'interval'}
          <label class="field"
            >Minutes between teams <input
              type="number"
              min="0.5"
              step="0.5"
              bind:value={draft.rules.start.intervalMinutes}
            /></label
          >
        {/if}
        <label class="field"
          >Distance units
          <select bind:value={draft.rules.units}
            ><option value="mi">Miles</option><option value="km">Kilometres</option></select
          >
        </label>
        <label class="field wide"
          >Notes for officials <textarea
            value={draft.notes ?? ''}
            oninput={(e) => (draft!.notes = (e.currentTarget as HTMLTextAreaElement).value || undefined)}
          ></textarea></label
        >
        <p class="muted small wide">
          Race id <span class="mono" data-testid="race-id">{draft.id}</span> — share it with checkers who join from the hub.
        </p>
      </section>
    {:else if tab === 'course'}
      <section class="card flush">
        <div class="table-wrap">
          <table class="data course">
            <thead
              ><tr
                ><th></th><th>Checkpoint</th><th>Code</th><th>Distance from previous ({draft.rules.units})</th><th
                  >Tags</th
                ><th>Vet check</th><th>Optional</th><th></th></tr
              ></thead
            >
            <tbody>
              {#each draft.checkpoints as cp, i (cp.id)}
                {@const edge = i === 0 || i === draft.checkpoints.length - 1}
                <tr>
                  <td class="muted small nowrap"
                    >{i === 0 ? 'Start' : i === draft.checkpoints.length - 1 ? 'Finish' : i}</td
                  >
                  <td
                    ><input
                      value={cp.name}
                      onchange={(e) => renameCheckpoint(cp, (e.currentTarget as HTMLInputElement).value)}
                      aria-label="Checkpoint name"
                    /></td
                  >
                  <td
                    ><input
                      class="code"
                      bind:value={cp.code}
                      maxlength="5"
                      aria-label="Short code"
                      oninput={() => (cp.code = cp.code.toUpperCase())}
                    /></td
                  >
                  <td
                    >{#if i > 0}<input
                        type="number"
                        min="0"
                        step="0.1"
                        value={cp.distanceFromPrev ?? ''}
                        onchange={(e) => {
                          const v = (e.currentTarget as HTMLInputElement).value;
                          cp.distanceFromPrev = v === '' ? undefined : Number(v);
                        }}
                        aria-label="Distance"
                      />{/if}</td
                  >
                  <td
                    ><input
                      value={(cp.tags ?? []).join(', ')}
                      placeholder="e.g. yukon"
                      onchange={(e) => {
                        const tags = (e.currentTarget as HTMLInputElement).value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        cp.tags = tags.length ? tags : undefined;
                      }}
                      aria-label="Tags"
                    /></td
                  >
                  <td
                    >{#if !edge}<input
                        type="checkbox"
                        checked={Boolean(cp.vetCheck)}
                        onchange={(e) => (cp.vetCheck = (e.currentTarget as HTMLInputElement).checked || undefined)}
                        aria-label="Vet check required"
                      />{/if}</td
                  >
                  <td
                    >{#if !edge}<input
                        type="checkbox"
                        checked={Boolean(cp.optional)}
                        onchange={(e) => (cp.optional = (e.currentTarget as HTMLInputElement).checked || undefined)}
                        aria-label="Sign-in optional"
                      />{/if}</td
                  >
                  <td class="nowrap">
                    {#if !edge}
                      <button
                        class="btn sm ghost"
                        aria-label="Move up"
                        disabled={i <= 1}
                        onclick={() => move(draft!.checkpoints, i, -1)}><ChevronLeft size={16} /></button
                      >
                      <button
                        class="btn sm ghost"
                        aria-label="Move down"
                        disabled={i >= draft.checkpoints.length - 2}
                        onclick={() => move(draft!.checkpoints, i, 1)}><ChevronRight size={16} /></button
                      >
                      <button
                        class="btn sm ghost"
                        aria-label="Remove checkpoint"
                        onclick={() => draft!.checkpoints.splice(i, 1)}><Trash size={16} /></button
                      >
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <div class="row pad">
          <button class="btn" onclick={addCheckpoint}><Plus size={18} />Add checkpoint</button>
          <label class="check"
            ><input
              type="checkbox"
              bind:checked={
                () => Boolean(draft!.rules.vetCheckEverywhere),
                (v) => (draft!.rules.vetCheckEverywhere = v || undefined)
              }
            />Vet sign-off required at every checkpoint</label
          >
          <span class="spacer"></span>
          <span class="muted"
            >Course length: <strong>{courseLength(draft.checkpoints) ?? '—'} {draft.rules.units}</strong></span
          >
        </div>
      </section>
    {:else if tab === 'rules'}
      <div class="stack">
        {#each draft.rules.rests as rule, i (i)}
          <section class="card rule">
            <div class="form-grid">
              <label class="field wide">Name <input bind:value={rule.label} maxlength="80" /></label>
              <label class="field"
                >Kind
                <select bind:value={rule.kind}>
                  <option value="single">One stop of at least…</option>
                  <option value="cumulative">Total rest of at least…</option>
                  <option value="each">Every stop at least…</option>
                </select>
              </label>
              <label class="field"
                >Length <span class="hint">e.g. 24h, 8h 30m</span>
                <input
                  value={formatDuration(rule.minutes * 60_000)}
                  onchange={(e) => {
                    const ms = parseDuration((e.currentTarget as HTMLInputElement).value);
                    if (ms) rule.minutes = Math.round(ms / 60_000);
                  }}
                />
              </label>
              <label class="field">Rule id <input bind:value={rule.id} class="mono" /></label>
              {#if rule.kind === 'cumulative'}
                <label class="field"
                  >Count stops of at least (minutes) <input
                    type="number"
                    min="0"
                    value={rule.minStopMinutes ?? ''}
                    onchange={(e) => {
                      const v = (e.currentTarget as HTMLInputElement).value;
                      rule.minStopMinutes = v === '' ? undefined : Number(v);
                    }}
                  /></label
                >
              {/if}
              <label class="check wide"
                ><input
                  type="checkbox"
                  checked={Boolean(rule.addStartDifferential)}
                  onchange={(e) =>
                    (rule.addStartDifferential = (e.currentTarget as HTMLInputElement).checked || undefined)}
                />Add each team's start differential to this rest</label
              >
            </div>
            <fieldset class="where">
              <legend>Where it can be taken <span class="muted small">(none ticked = any checkpoint)</span></legend>
              <div class="row">
                {#each draft.checkpoints.slice(1, -1) as cp (cp.id)}
                  <label class="check small"
                    ><input
                      type="checkbox"
                      checked={rule.at?.includes(cp.id) ?? false}
                      onchange={(e) => toggleAt(rule, cp.id, (e.currentTarget as HTMLInputElement).checked)}
                    />{cp.name}</label
                  >
                {/each}
                {#each [...new Set(draft.checkpoints.flatMap((c) => c.tags ?? []))] as tag (tag)}
                  <label class="check small tag"
                    ><input
                      type="checkbox"
                      checked={rule.at?.includes(`#${tag}`) ?? false}
                      onchange={(e) => toggleAt(rule, `#${tag}`, (e.currentTarget as HTMLInputElement).checked)}
                    />any #{tag}</label
                  >
                {/each}
              </div>
            </fieldset>
            <div class="row">
              <span class="spacer"></span>
              <button class="btn sm danger" onclick={() => draft!.rules.rests.splice(i, 1)}
                ><Trash size={16} />Remove rule</button
              >
            </div>
          </section>
        {/each}
        <div><button class="btn" onclick={addRest}><Plus size={18} />Add mandatory rest</button></div>
        <section class="card form-grid">
          <h2 class="wide">Dogs</h2>
          <label class="field"
            >Most dogs at the start <input
              type="number"
              min="1"
              value={draft.rules.dogs.maxStart ?? ''}
              onchange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                draft!.rules.dogs.maxStart = v === '' ? undefined : Number(v);
              }}
            /></label
          >
          <label class="field"
            >Fewest dogs at the start <input
              type="number"
              min="1"
              value={draft.rules.dogs.minStart ?? ''}
              onchange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                draft!.rules.dogs.minStart = v === '' ? undefined : Number(v);
              }}
            /></label
          >
          <label class="field"
            >Fewest dogs on the towline at the finish <input
              type="number"
              min="1"
              value={draft.rules.dogs.minFinish ?? ''}
              onchange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                draft!.rules.dogs.minFinish = v === '' ? undefined : Number(v);
              }}
            /></label
          >
          <label class="field"
            >Make-up multiplier for short rests <span class="hint">e.g. 2 = make up twice the shortfall</span><input
              type="number"
              min="0"
              step="0.5"
              value={draft.rules.shortRestMakeUpMultiplier ?? ''}
              onchange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                draft!.rules.shortRestMakeUpMultiplier = v === '' ? undefined : Number(v);
              }}
            /></label
          >
        </section>
      </div>
    {:else}
      <section class="card flush">
        <div class="row pad">
          <button class="btn" onclick={addTeam} data-testid="add-team"><Plus size={18} />Add team</button>
          <button class="btn" onclick={() => (pasteOpen = !pasteOpen)}
            ><Upload size={18} />Paste from spreadsheet</button
          >
          <span class="muted small">Order is start order.</span>
        </div>
        {#if pasteOpen}
          <div class="stack pad">
            <label class="field"
              >One team per line: bib, musher, rookie (yes/no), kennel, hometown, dogs
              <textarea bind:value={paste} placeholder={ROSTER_EXAMPLE}></textarea>
            </label>
            <div><button class="btn primary" onclick={importRoster}>Add to roster</button></div>
          </div>
        {/if}
        <div class="table-wrap">
          <table class="data roster">
            <thead
              ><tr
                ><th>Start</th><th>Bib</th><th>Musher</th><th>Rookie</th><th>Kennel</th><th>Hometown</th><th>Dogs</th
                ><th></th></tr
              ></thead
            >
            <tbody>
              {#each roster as team, i (i)}
                <tr>
                  <td class="muted num">{i + 1}</td>
                  <td><input type="number" class="bibin" min="0" bind:value={team.bib} aria-label="Bib" /></td>
                  <td><input bind:value={team.musher} aria-label="Musher" placeholder="Musher name" /></td>
                  <td
                    ><input
                      type="checkbox"
                      checked={Boolean(team.rookie)}
                      onchange={(e) => (team.rookie = (e.currentTarget as HTMLInputElement).checked || undefined)}
                      aria-label="Rookie"
                    /></td
                  >
                  <td
                    ><input
                      value={team.kennel ?? ''}
                      onchange={(e) => (team.kennel = (e.currentTarget as HTMLInputElement).value || undefined)}
                      aria-label="Kennel"
                    /></td
                  >
                  <td
                    ><input
                      value={team.hometown ?? ''}
                      onchange={(e) => (team.hometown = (e.currentTarget as HTMLInputElement).value || undefined)}
                      aria-label="Hometown"
                    /></td
                  >
                  <td
                    ><input
                      type="number"
                      class="bibin"
                      min="0"
                      value={team.dogsAtStart ?? ''}
                      onchange={(e) => {
                        const v = (e.currentTarget as HTMLInputElement).value;
                        team.dogsAtStart = v === '' ? undefined : Number(v);
                      }}
                      aria-label="Dogs at start"
                    /></td
                  >
                  <td class="nowrap">
                    <button
                      class="btn sm ghost"
                      aria-label="Earlier start"
                      disabled={i === 0}
                      onclick={() => move(roster, i, -1)}><ChevronLeft size={16} /></button
                    >
                    <button
                      class="btn sm ghost"
                      aria-label="Later start"
                      disabled={i === roster.length - 1}
                      onclick={() => move(roster, i, 1)}><ChevronRight size={16} /></button
                    >
                    <button class="btn sm ghost" aria-label="Remove team" onclick={() => roster.splice(i, 1)}
                      ><Trash size={16} /></button
                    >
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}

    <section class="card danger-zone">
      <h2>This device</h2>
      <p class="muted">
        Removing the race deletes it from this device only. Other devices and the hub keep their copies.
      </p>
      <div>
        <button
          class="btn danger"
          onclick={async () => {
            if (confirm(`Remove "${draft!.name}" from this device?`)) {
              await app.deleteLocalRace(draft!.id);
              toasts.show('Race removed from this device', { kind: 'info' });
            }
          }}
        >
          <Trash size={18} />Remove race from this device
        </button>
      </div>
    </section>
  {/if}
</div>

<style>
  .tabs {
    justify-self: start;
  }
  .form-grid {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    align-items: start;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .issues {
    margin: 0;
    padding-left: 18px;
  }
  .course input:not([type='checkbox']),
  .roster input:not([type='checkbox']) {
    min-width: 110px;
  }
  .code {
    width: 90px;
    min-width: 0 !important;
    text-transform: uppercase;
    font-family: var(--mono);
  }
  .bibin {
    width: 90px;
    min-width: 0 !important;
  }
  .pad {
    padding: 14px 18px;
  }
  .rule {
    display: grid;
    gap: 14px;
  }
  .where {
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 12px 14px;
    margin: 0;
  }
  .where legend {
    font-weight: 650;
    padding: 0 6px;
  }
  .tag {
    color: var(--ice);
  }
  .danger-zone {
    display: grid;
    gap: 8px;
  }
</style>
