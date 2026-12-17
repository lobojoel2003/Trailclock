import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@trailclock/rules': src('./packages/rules/src/index.ts'),
      '@trailclock/sync/node': src('./packages/sync/src/node.ts'),
      '@trailclock/sync': src('./packages/sync/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/hub/test/**/*.test.ts', 'apps/web/src/**/*.test.ts'],
    environment: 'node',
    // node:sqlite is stable enough for us; keep its experimental notice out of test output.
    execArgv: ['--disable-warning=ExperimentalWarning'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/hub/src/**/*.ts'],
      reporter: ['text', 'lcov', 'json-summary'],
    },
  },
});
