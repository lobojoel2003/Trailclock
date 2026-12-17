#!/usr/bin/env node
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventStore } from '@trailclock/sync';
import { NodeSqliteDriver } from '@trailclock/sync/node';
import { createHubServer } from './server.js';

const here = dirname(fileURLToPath(import.meta.url));

function packageVersion(): string {
  try {
    return (JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as { version: string }).version;
  } catch {
    return '0.0.0';
  }
}

const env = process.env;
const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? '0.0.0.0';
const dataDir = resolve(env.TRAILCLOCK_DATA_DIR ?? join(process.cwd(), 'data'));
const staticDir = resolve(env.TRAILCLOCK_STATIC_DIR ?? join(here, '..', '..', 'web', 'build'));
const token = env.TRAILCLOCK_TOKEN || undefined;
const corsOrigins = (env.TRAILCLOCK_CORS_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const version = {
  version: env.TRAILCLOCK_VERSION ?? packageVersion(),
  build: env.TRAILCLOCK_BUILD ?? 'dev',
  commit: env.TRAILCLOCK_COMMIT ?? 'local',
};

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

mkdirSync(dataDir, { recursive: true });
const driver = new NodeSqliteDriver(join(dataDir, 'trailclock.db'));
const store = new EventStore(driver);
await store.init();

const server = createHubServer({ store, token, staticDir, corsOrigins, version, log });
server.listen(port, host, () => {
  log(
    `Trailclock hub ${version.version} (build ${version.build}, ${version.commit}) listening on http://${host}:${port}`,
  );
  log(
    `data: ${dataDir} · web app: ${staticDir} · auth: ${token ? 'race token required' : 'OPEN (set TRAILCLOCK_TOKEN)'}`,
  );
});

function shutdown(signal: string) {
  log(`${signal} received, shutting down`);
  server.close(() => {
    driver.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
