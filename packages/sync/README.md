# @trailclock/sync

The event log behind [Trailclock](https://github.com/lobojoel2003/Trailclock): immutable events stamped with hybrid
logical clocks, a SQLite event store (browser or `node:sqlite`), a resumable sync protocol with version vectors, sync
bundle files, and a lossless 160-character message codec for satellite messengers.

- `Replica` creates local events and merges remote ones.
- `materialize(raceId, events)` folds events into the race state; any delivery order gives the same result.
- `syncWithHub(...)` / `handleSyncRequest(...)` are the two ends of HTTP sync.
- `encodeMessages(...)` / `decodeMessages(...)` turn events into `TC1 …*xx` text messages and back.
- `createBundle(...)` / `parseBundle(...)` read and write sync bundle files.
- `@trailclock/sync/node` exports `NodeSqliteDriver` for Node.js 22.17+.

License: [AGPL-3.0-only](../../LICENSE).
