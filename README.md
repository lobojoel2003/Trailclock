<p align="center">
  <img src="docs/images/banner.png" alt="Trailclock: checkpoint logs, rest checks and live standings for sled dog races" width="100%">
</p>

<p align="center">
  <a href="https://github.com/lobojoel2003/Trailclock/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/lobojoel2003/Trailclock/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/lobojoel2003/Trailclock/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/lobojoel2003/Trailclock?sort=semver"></a>
  <a href="https://github.com/lobojoel2003/Trailclock/pkgs/container/trailclock"><img alt="Container image" src="https://img.shields.io/badge/ghcr.io-trailclock-0b2236?logo=docker&logoColor=white"></a>
  <a href="LICENSE"><img alt="App license: AGPL-3.0" src="https://img.shields.io/badge/app-AGPL--3.0-f26a21"></a>
  <a href="packages/rules/LICENSE"><img alt="Rules library license: Apache-2.0" src="https://img.shields.io/badge/rules%20library-Apache--2.0-2b8fd6"></a>
</p>

**Trailclock** gives checkpoint volunteers at distance sled dog races a simple offline log, and turns it into live
standings, rest timers and rule checks for race officials.

A checker taps a bib number, the time stamps itself, and the dog count and vet sign-off take seconds with gloves on.
Records sync whenever any link appears: a hub on the internet or the checkpoint's local network, a file carried on a
USB stick, or short text messages sent from a satellite messenger. Officials see standings, a rest timer for every team
and a warning when a team leaves before its mandatory rest ends. After the finish, results and rookie report cards
export in one step.

**Try it:** open the [live demo](https://lobojoel2003.github.io/Trailclock/) and press **Load demo race**: a 300-mile
race in progress with 14 fictional teams, already mid-race, with a few rule problems to find. Everything runs in your
browser and is stored on your device.

<p align="center">
  <img src="docs/images/overview.png" alt="Race overview with teams on the trail, in checkpoints and finished, leaders and latest entries" width="100%">
</p>

## Contents

- [Why Trailclock](#why-trailclock)
- [Features](#features)
- [Quick start](#quick-start)
- [Running a race](#running-a-race)
- [Race rules as configuration](#race-rules-as-configuration)
- [How standings and rests are worked out](#how-standings-and-rests-are-worked-out)
- [How sync works](#how-sync-works)
- [Architecture](#architecture)
- [Development](#development)
- [Versions, builds and releases](#versions-builds-and-releases)
- [Security](#security) · [Contributing](#contributing) · [License](#license)

## Why Trailclock

Distance races run on checkpoint logs. Volunteers write down each team's arrival and departure times and dog counts, and
race rules turn those times into rest checks and standings. The Iditarod's rules, for example, require one 24-hour stop
plus the start differential and two 8-hour stops, and mushers sign in and out and declare their dog count on arrival
([Iditarod 2027 rules](https://cloud.iditarod.com/wp-content/uploads/2026/06/Iditarod-Race-Rules-2027.pdf)). The
Iditarod's own [checkpoint worksheet](https://cloud.iditarod.com/wp-content/uploads/2012/09/MusherTrackingOption1.pdf)
tracks time in, dogs in, time out, dogs out and dogs dropped.

The largest races publish standings on their own sites; the many mid-distance races are the gap. The Iditarod recognises
[23 qualifying races](https://iditarod.com/iditarod-qualifying-races/), and each rookie needs a report card from that
race's officials within 10 days of finishing. Fans and officials still rebuild standings in spreadsheets, typing
departure times by hand ([Mushing Tech](https://mushingtech.blogspot.com/2013/02/using-my-spreadsheets-for-race-data_22.html)).
Earlier open-source attempts such as [MusherApp](https://github.com/Jenocke/MusherApp) and
[NL300vB](https://github.com/nellahcir/NL300vB) stopped early.

Trailclock is built for the conditions at a checkpoint: no reliable internet, cold hands, night shifts and several
volunteers logging on different tablets.

## Features

### A checkpoint log that works with gloves on

Pick the checkpoint once. Teams on their way, teams in the checkpoint and teams that have left are big buttons; tap one
(or type the bib on the keypad) and the time is stamped at the tap. The dog count is pre-filled from the last count,
the vet sign-off is one large toggle, and a musher's declared mandatory rest is one tap. Every entry can be edited or
voided, with a full audit trail, and an **Undo** follows every save.

<p align="center">
  <img src="docs/images/checkpoint-log.png" alt="Checkpoint log at Lynx Creek with three teams resting and their countdowns" width="49%">
  <img src="docs/images/entry-sheet.png" alt="Sign-out sheet warning that the team is leaving 1h 08m before its mandatory rest ends" width="49%">
</p>

Before saving, the sheet warns about anything officials will want to know: leaving before a mandatory rest ends, a
missing vet sign-off where one is required, more dogs than at the last count, or too few dogs at the finish. The entry
is still saved, because the log records what happened; the rule check shows up for officials.

### Rest board and rule checks

Every team in a checkpoint gets a timer: how long it has been in, which mandatory rests it is serving and when it may
leave. Rests that a stop already covers are ticked off. The dark theme is made for night shifts.

<p align="center">
  <img src="docs/images/rest-board-dark.png" alt="Rest board in the dark theme with countdown bars for teams at Lynx Creek" width="100%">
</p>

The **Alerts** page lists rule violations (short or missed mandatory rests, dogs added, dog limits at the start and
finish) and data problems (missing sign-ins or sign-outs, skipped checkpoints, duplicate entries from two tablets, dog
counts that do not add up, missing vet sign-offs, timestamps in the future).

<p align="center">
  <img src="docs/images/alerts.png" alt="Alerts page listing a short mandatory rest and data warnings" width="100%">
</p>

### Live standings

Standings order teams by trail position (furthest checkpoint first, then who arrived or left first), or by
**rest-adjusted** order, which charges each team the mandatory rest it still owes so that a team that has taken its
long rest is not ranked behind one that has not. Race time, rest owed, moving speed and dog counts are worked out from
the log; nobody types a formula.

<p align="center">
  <img src="docs/images/standings.png" alt="Standings with rank, status, position, race time, rest owed, speed and dogs" width="100%">
</p>

Each team has a page with its mandatory rests, checkpoint splits (stop, leg time, distance and speed), alerts, and every
log entry with its edit history. Officials can scratch, withdraw, disqualify or reinstate a team there.

<p align="center">
  <img src="docs/images/team.png" alt="Team page with time on course, distance, dogs, rest owed, mandatory rests and splits" width="100%">
</p>

### Results and rookie report cards in one step

**Export results package** downloads results, checkpoint splits and the full checkpoint log as CSV. Rookie report cards
are printable (or saved as PDF) for every rookie at once, with the result, rest compliance, checkpoint times, rule checks,
the 10-day due date and space for the race official's evaluation and signature.

<p align="center">
  <img src="docs/images/report-card.png" alt="Printable rookie report card" width="70%">
</p>

### Works offline, syncs over any link

The app is a progressive web app: install it on a tablet or phone and it opens without a network. Each device keeps the
race in SQLite and syncs when it can, with no conflicts to resolve by hand.

<p align="center">
  <img src="docs/images/sync.png" alt="Sync page with hub settings, sync bundles and satellite messages" width="70%">
  <img src="docs/images/phone-log.png" alt="Checkpoint log on a phone" width="24%">
</p>

| Link                       | How                                                                                                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Internet or local network  | A Trailclock **hub** at race HQ, on a checkpoint laptop or in the cloud. Devices sync automatically whenever it is reachable, with gzip and back-off on flaky links (Starlink, cellular, checkpoint Wi-Fi). |
| No network at all          | **Sync bundles**: save a file on one device, open it on another (USB stick, email, a bush plane). Importing twice is harmless.                                                                              |
| Satellite messenger or SMS | **Compact messages** of at most 160 characters, with a checksum that catches typing mistakes. Paste replies into the app at HQ, or forward the messenger's emails to the hub.                               |

## Quick start

### Try it in your browser

Use the [live demo](https://lobojoel2003.github.io/Trailclock/). Data stays on your device.

### Run a hub with Docker

```bash
docker run -d --name trailclock -p 8787:8787 -v trailclock-data:/data -e TRAILCLOCK_TOKEN=choose-a-long-secret ghcr.io/lobojoel2003/trailclock:latest
```

Open `http://<hub-address>:8787` on every tablet, then enter the hub address and race token on the **Sync** page.
A [`docker-compose.yml`](docker-compose.yml) is included.

### Run a hub without Docker

Download `trailclock-hub-<version>.tar.gz` from the [latest release](https://github.com/lobojoel2003/Trailclock/releases/latest).
It needs only Node.js 22.17 or newer.

```bash
tar -xzf trailclock-hub-1.0.0.tar.gz && cd trailclock-hub-1.0.0
```

```bash
TRAILCLOCK_TOKEN=choose-a-long-secret node --disable-warning=ExperimentalWarning hub/dist/main.js
```

### Hub settings

| Variable                  | Default                      | Meaning                                                                                                                                                     |
| ------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                    | `8787`                       | HTTP port.                                                                                                                                                  |
| `HOST`                    | `0.0.0.0`                    | Address to listen on.                                                                                                                                       |
| `TRAILCLOCK_TOKEN`        | _(none)_                     | Race token. When set, every `/api` route except `/api/health` requires `Authorization: Bearer <token>`. **Set it for any hub reachable from the internet.** |
| `TRAILCLOCK_DATA_DIR`     | `./data` (`/data` in Docker) | Where the SQLite database lives. Back it up.                                                                                                                |
| `TRAILCLOCK_STATIC_DIR`   | bundled web app              | Directory of the built web app to serve.                                                                                                                    |
| `TRAILCLOCK_CORS_ORIGINS` | _(none)_                     | Comma-separated origins allowed to call the API from a browser, e.g. `https://lobojoel2003.github.io`, or `*`.                                              |

Run the hub behind HTTPS (a reverse proxy such as Caddy or nginx) when it is reachable from the internet.

## Running a race

1. **Set up** (race HQ, before the start). Create a race from a template, then on **Setup** adjust the course
   (checkpoints, distances, tags, vet checks), the rest rules, dog limits and the roster. Paste the roster straight from
   a spreadsheet. Start order is roster order.
2. **Share it.** Connect HQ to the hub and sync. On each checkpoint tablet, open **Sync**, enter the hub address and
   token, press **Races on this hub** and **Join**. Give each tablet a name (for example "Frost Gap tablet 1"); it is
   recorded with every entry.
3. **Log.** On each tablet choose the checkpoint and sign teams in and out. With no link, keep logging: entries wait on
   the device and go out at the next sync, by bundle or by satellite message.
4. **Watch.** Officials follow **Standings**, the **Rest** board and **Alerts** from anywhere with a copy of the race.
5. **Finish.** **Export** the results package and print rookie report cards.

Check each tablet's clock before the race: times are stamped with the device clock, and the **Sync** page warns when a
device's clock is more than two minutes off the hub's.

## Race rules as configuration

Rules live in [`@trailclock/rules`](packages/rules), a small, dependency-free TypeScript library under the Apache-2.0
license, so each race sets its own rests and differentials and other software can reuse them. A race is plain JSON:

```json
{
  "id": "boreal-ridge-300-k3f9",
  "name": "Boreal Ridge 300",
  "startAt": 1803150000000,
  "timezone": "America/Anchorage",
  "checkpoints": [
    { "id": "start", "code": "STA", "name": "Spruce Hollow (start)" },
    { "id": "caribou-flats", "code": "CAR", "name": "Caribou Flats", "distanceFromPrev": 48 },
    { "id": "frost-gap", "code": "FRG", "name": "Frost Gap", "distanceFromPrev": 98, "tags": ["halfway"] },
    { "id": "finish", "code": "FIN", "name": "Aurora Landing (finish)", "distanceFromPrev": 154 }
  ],
  "rules": {
    "units": "mi",
    "start": { "mode": "interval", "intervalMinutes": 2 },
    "vetCheckEverywhere": true,
    "shortRestMakeUpMultiplier": 2,
    "rests": [
      {
        "id": "halfway-6",
        "label": "6-hour stop at Frost Gap",
        "kind": "single",
        "minutes": 360,
        "at": ["#halfway"],
        "addStartDifferential": true
      },
      {
        "id": "total-16",
        "label": "16 hours of total rest",
        "kind": "cumulative",
        "minutes": 960,
        "minStopMinutes": 60
      }
    ],
    "dogs": { "maxStart": 12, "minStart": 8, "minFinish": 6 }
  }
}
```

| Rest kind    | Meaning                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| `single`     | One continuous stop of at least `minutes` at an eligible checkpoint (for example a 24-hour layover).       |
| `cumulative` | Stops at eligible checkpoints must add up to `minutes`; with `minStopMinutes`, shorter stops do not count. |
| `each`       | Every stop at an eligible checkpoint must last at least `minutes`.                                         |

`at` lists checkpoint ids or `#tags`; leave it out to allow any checkpoint between the start and the finish.
`addStartDifferential` adds each team's start differential (the time until the last team started) to that rest.

Templates included: **Mid-distance 300**, **Iditarod-style 1,000 miles** (24-hour stop plus start differential, an
8-hour stop on the Yukon and an 8-hour stop at White Mountain, 2-minute interval start, southern route with approximate
distances), **Junior 150** (mass start, a minimum stop at every checkpoint and a turnaround layover) and a **Blank race**.

> [!IMPORTANT]
> Templates are starting points, not official rulebooks. Check checkpoints, distances, rest locations and dog limits
> against your race's current official rules before race day. Trailclock reports rule problems; race officials decide
> penalties.

Using the library on its own:

```ts
import { evaluateRace, midDistance300 } from '@trailclock/rules';

const race = midDistance300.create({ id: 'my-race', startAt: Date.parse('2027-02-20T19:00:00Z') });
const result = evaluateRace(race, teams, checkpointRecords, { now: Date.now(), sort: 'adjusted' });

for (const team of result.standings) console.log(team.rank, team.bib, team.musher, team.status, team.restOwedMs);
for (const warning of result.warnings) console.log(warning.severity, warning.code, warning.message);
```

The package tarball (`trailclock-rules-<version>.tgz`) is attached to every release: `npm install ./trailclock-rules-1.0.0.tgz`.

## How standings and rests are worked out

- **Start time** is the logged departure from the start, or the scheduled interval start if none is logged.
- **Start differential** is the time between a team's start and the last team's start (interval starts only).
- **Race time** is elapsed time from the team's own start, less its start differential when the rules add the
  differential to a rest (as the Iditarod does with the 24-hour stop). Finishers are ranked by race time.
- **Trail position** ranks teams still racing by furthest checkpoint, then teams that have left before teams still in,
  then by time.
- **Rest-adjusted** order ranks teams at the same checkpoint by the time they could leave, plus every mandatory rest
  they still owe.
- **Declared rests** count from sign-in to sign-out. Leaving early is a violation, with the make-up time when the race
  sets a multiplier. Undeclared stops that were long enough are credited automatically; each stop counts for at most
  one single-stop rule, and stops are matched to rules so that as many rules as possible are satisfied.
- At the **last checkpoint where a rest can be taken**, it becomes mandatory there, and leaving early is flagged.
- **Speed** is leg distance divided by run time between checkpoints; moving speed excludes rests.

## How sync works

Every change is an **event**: a sign-in, a sign-out, an edit, a void, a roster or rule change. Each device stamps its
events with its own id, a sequence number and a [hybrid logical clock](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
time, and never changes an event once written. Syncing exchanges the events the other side lacks, using a per-device
version vector, so a sync can stop and resume at any point and running it twice changes nothing.

Each device rebuilds the race by applying events in clock order. Two devices with the same events compute exactly the
same state, whatever order the events arrived in (the test suite checks this with shuffled delivery). Concurrent edits
resolve field by field; when two tablets log the same arrival, both entries are kept and flagged as a duplicate for an
official to void.

A satellite message carries the same events, losslessly. Here, in 100 characters: bib 7 signs in at Frost Gap with 11
dogs and declares the 6-hour stop, and bib 12 signs out with 10 dogs and a vet sign-off:

```text
TC1 boreal-ridge-300-k3f9 q7tx2m 41.n0dyts6w,I,FRG,7,4,11,r=halfway-6;42.n0dyv2hk,O,FRG,12,4,10,v*ar
```

The hub accepts messages pasted into the app or posted to `POST /api/messages?race=<id>` (for example by an
email-to-webhook service). When the same events later arrive over the internet, they are recognised as already held.

## Architecture

```mermaid
flowchart LR
  subgraph Checkpoint["Checkpoint tablet (PWA)"]
    UI[Svelte 5 UI] --> Engine["@trailclock/rules<br/>standings · rest checks"]
    UI --> Log["@trailclock/sync<br/>event log · HLC"]
    Log --> Worker["SQLite (WASM) in a worker<br/>OPFS storage"]
    SW[Service worker<br/>offline shell]
  end
  subgraph HQ["Race HQ or cloud"]
    Hub["Hub (Node.js)<br/>/api/sync · /api/messages"] --> DB[(SQLite)]
  end
  Log <-- "HTTP sync<br/>Starlink · Wi-Fi · cellular" --> Hub
  Log <-. "sync bundle file<br/>USB · email" .-> Other[Another device]
  Log -. "160-character messages<br/>satellite messenger" .-> Hub
```

| Part                                                                                               | Path                               | License    |
| -------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------- |
| Rules library: race configuration, rest checks, standings                                          | [`packages/rules`](packages/rules) | Apache-2.0 |
| Sync library: events, hybrid logical clock, SQLite store, sync protocol, compact messages, bundles | [`packages/sync`](packages/sync)   | AGPL-3.0   |
| Web app: SvelteKit 3 progressive web app, SQLite WASM on the Origin Private File System            | [`apps/web`](apps/web)             | AGPL-3.0   |
| Hub: Node.js HTTP server with built-in `node:sqlite`, no third-party runtime dependencies          | [`apps/hub`](apps/hub)             | AGPL-3.0   |

The web app keeps its SQLite database in the browser's Origin Private File System and asks the browser to keep it
persistent; where that is not available it falls back to an in-memory database saved to IndexedDB after every write. A
cross-tab lock stops two tabs writing to the same log.

## Development

Requires Node.js 22.17 or newer.

```bash
npm install
```

```bash
npm run dev
```

| Command               | What it does                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`         | Build the libraries and start the web app at http://localhost:5173 (no hub).                                                |
| `npm run build`       | Build the libraries, the hub and the web app.                                                                               |
| `npm run hub`         | Start the built hub at http://localhost:8787, serving the built web app.                                                    |
| `npm test`            | Unit and integration tests (Vitest): rules engine, sync, convergence, hub HTTP API, demo data.                              |
| `npm run test:e2e`    | End-to-end tests (Playwright) against the built app and a real hub, at desktop and tablet sizes. Run `npm run build` first. |
| `npm run check`       | Type-check the libraries, the hub and the web app (`svelte-check`).                                                         |
| `npm run lint`        | ESLint and Prettier. `npm run format` fixes formatting.                                                                     |
| `npm run screenshots` | Regenerate the images in `docs/images` from the demo race.                                                                  |
| `npm run icons`       | Regenerate the app icons from `apps/web/static/favicon.svg`.                                                                |

```text
apps/web        SvelteKit PWA: routes, components, SQLite worker, service worker, Playwright tests
apps/hub        Sync hub and static file server
packages/rules  Race rules, rest checks and standings (Apache-2.0)
packages/sync   Event log, HLC, sync protocol, compact codec, bundles
scripts         Release packaging, version bump, release notes, screenshots, icons
docs/images     README images
```

## Versions, builds and releases

Trailclock follows [Semantic Versioning](https://semver.org). All packages share one version, recorded in
[CHANGELOG.md](CHANGELOG.md). Every build carries a version, a **build number** (the CI run number) and the commit; the
app shows them on the **Sync** page and the hub reports them at `/api/health`.

To cut a release:

```bash
npm run version:bump -- minor
```

```bash
npm install --package-lock-only && git commit -am "chore(release): v1.1.0" && git tag -a v1.1.0 -m "Trailclock v1.1.0" && git push --follow-tags
```

Pushing a `v*.*.*` tag runs the release workflow: the full test suite, then a GitHub release with the notes from the
changelog and these files, and a multi-architecture container image.

| Artifact                          | Contents                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `trailclock-hub-<version>.tar.gz` | Self-contained hub with the web app; needs only Node.js.                                                      |
| `trailclock-web-<version>.zip`    | The web app for any static host.                                                                              |
| `trailclock-rules-<version>.tgz`  | npm package of the rules library.                                                                             |
| `trailclock-sync-<version>.tgz`   | npm package of the sync library.                                                                              |
| `SHA256SUMS.txt`                  | Checksums.                                                                                                    |
| `ghcr.io/lobojoel2003/trailclock` | Container image (`linux/amd64`, `linux/arm64`) tagged `<version>`, `<major>.<minor>`, `<major>` and `latest`. |

### Continuous integration and delivery

| Workflow                                   | When                                        | What                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CI](.github/workflows/ci.yml)             | Every push to `main` and every pull request | Lint, type-check, unit tests with coverage on Node 22 and 24; production build; end-to-end tests; release packaging dry run; Docker build and container smoke test. |
| [Release](.github/workflows/release.yml)   | Tag `v*.*.*`                                | CI, version check against the tag, GitHub release with artifacts, container image to GHCR.                                                                          |
| [Deploy demo](.github/workflows/pages.yml) | Every push to `main`                        | Builds the web app for GitHub Pages and deploys the live demo.                                                                                                      |
| [CodeQL](.github/workflows/codeql.yml)     | Pushes, pull requests, weekly               | Security analysis of the JavaScript and TypeScript code.                                                                                                            |
| [Dependabot](.github/dependabot.yml)       | Weekly                                      | Updates for npm packages, GitHub Actions and the Docker base image.                                                                                                 |

## Security

Race tokens protect the hub's API; set one, and serve the hub over HTTPS when it is on the internet. The web app sets a
strict Content Security Policy, and the hub validates every incoming event. See [SECURITY.md](SECURITY.md) to report a
vulnerability.

## Contributing

Contributions are welcome, especially rule templates for more races. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The app, the hub and the sync library are licensed under the [GNU Affero General Public License v3.0](LICENSE). The
rules library in [`packages/rules`](packages/rules) is licensed under the [Apache License 2.0](packages/rules/LICENSE),
so it can be used in other race software.

Trailclock is an independent project and is not affiliated with or endorsed by the Iditarod Trail Committee or any race.
The demo race, its checkpoints and its mushers are fictional.
