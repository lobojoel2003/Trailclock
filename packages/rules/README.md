# @trailclock/rules

Race rules as configuration for sled dog races: mandatory rests, start differentials, dog limits, vet checks, rule
checks and standings. Dependency-free TypeScript, Apache-2.0. Part of [Trailclock](https://github.com/lobojoel2003/Trailclock).

```ts
import { evaluateRace, iditarodStyle, validateRaceConfig } from '@trailclock/rules';

const race = iditarodStyle.create({ id: 'my-race', startAt: Date.parse('2027-03-07T18:00:00Z') });
console.log(validateRaceConfig(race)); // [] when usable

const result = evaluateRace(race, teams, records, { now: Date.now() });
result.standings; // ranked teams with status, splits, rests, rest owed, race time, dogs and warnings
result.warnings; // REST_SHORT, REST_MISSED, DOGS_ADDED, MISSING_SIGN_OUT, …
```

- `teams`: `{ bib, musher, rookie?, startPosition?, dogsAtStart?, status?, statusAt?, statusReason? }[]`
- `records`: checkpoint log lines `{ id, bib, checkpointId, kind: 'in' | 'out', at, dogs?, vet?, rest?, note? }[]`

`evaluateRace` is pure: the same input and `now` always give the same output.

Rest rule kinds: `single` (one stop of at least N minutes), `cumulative` (stops adding up to N minutes) and `each`
(every stop at least N minutes), limited to checkpoints by id or `#tag`, optionally with the start differential added.

Templates are starting points: check them against your race's official rules. See the
[main README](https://github.com/lobojoel2003/Trailclock#race-rules-as-configuration) for the configuration format and
how standings and rests are worked out.

License: [Apache-2.0](LICENSE).
