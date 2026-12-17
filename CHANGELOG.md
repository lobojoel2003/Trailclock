# Changelog

All notable changes to Trailclock are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-17

First release.

### Added

- **Checkpoint log** for tablets and phones: tap a bib (or type it on a keypad), the time stamps itself, and the dog
  count, vet sign-off and declared mandatory rest take a tap each. Edit, void, restore and undo, with a full audit trail.
- **Rules engine** (`@trailclock/rules`, Apache-2.0): race rules as configuration, with single-stop, cumulative and
  per-checkpoint rests, start differentials, dog limits and vet checks; rest matching, rest timers and 20 rule and data
  checks; standings by trail position or rest-adjusted order; race time, splits and speeds.
- **Templates**: Mid-distance 300, Iditarod-style 1,000 miles, Junior 150 and a blank race.
- **Rest board** with a countdown for every team in a checkpoint, and an **Alerts** page for rule violations and data
  problems.
- **Live standings** and a **team page** with mandatory rests, checkpoint splits, alerts and race status changes
  (scratch, withdraw, disqualify, reinstate).
- **Exports**: results, checkpoint splits and checkpoint log as CSV, standings as JSON, full race bundles, and printable
  rookie report cards with the 10-day due date.
- **Offline first**: SQLite (WebAssembly) on the Origin Private File System in a worker, IndexedDB fallback,
  persistent storage, cross-tab lock and an installable progressive web app with an offline service worker.
- **Conflict-free sync** (`@trailclock/sync`): immutable events with hybrid logical clocks and version vectors;
  resumable, idempotent HTTP sync with gzip and back-off; sync bundle files; lossless 160-character messages with a
  checksum for satellite messengers and SMS; device clock-skew warning.
- **Hub**: Node.js server with built-in SQLite and no third-party runtime dependencies, race-token auth, CORS control,
  message import endpoint, race export and the web app served with offline-friendly caching.
- **Demo race**: a 300-mile race in progress with 14 fictional teams.
- **Light and dark themes**, large touch targets and keyboard-friendly controls.
- **Delivery**: Docker image, self-contained hub tarball, CI on Node 22 and 24 with unit, integration and end-to-end
  tests, tag-driven releases with build numbers, GitHub Pages demo, CodeQL and Dependabot.

[Unreleased]: https://github.com/lobojoel2003/Trailclock/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/lobojoel2003/Trailclock/releases/tag/v1.0.0
