# Contributing to Trailclock

Thanks for helping. Trailclock is used where mistakes cost real time on a trail, so changes come with tests.

## Getting started

Requires Node.js 22.17 or newer.

```bash
npm install
```

```bash
npm run dev
```

Load the demo race from the home page to get realistic data.

## Before you open a pull request

```bash
npm run lint && npm run check && npm test
```

For changes to the web app or the hub, also run the end-to-end tests:

```bash
npm run build && npm run test:e2e
```

If Playwright cannot find a browser, run `npm exec -w @trailclock/web -- playwright install chromium`.

## Guidelines

- **Rules changes** go in `packages/rules` with unit tests in `packages/rules/test`. Link or quote the race rule you are
  encoding. The rules library is Apache-2.0 and must stay free of runtime dependencies.
- **Sync changes** must keep every replica converging to the same state; extend the shuffled-delivery tests in
  `packages/sync/test`. Never change the meaning of an existing event type: add a new one.
- **UI changes** should work with gloves on (large targets), in the dark theme and on a phone. Add a screenshot to the
  pull request.
- Keep commits focused and use [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`).
- Add a line to `CHANGELOG.md` under **Unreleased**.

## Adding a race template

1. Add a preset to `packages/rules/src/presets.ts` and export it in `presets`.
2. The preset test in `packages/rules/test/config.test.ts` validates every preset automatically; add tests for anything
   unusual about the rules.
3. Note in the preset description what was checked against the official rules, and what was not.

## License

By contributing you agree that your contributions to `packages/rules` are licensed under Apache-2.0 and all other
contributions under AGPL-3.0-only, as described in the README.
