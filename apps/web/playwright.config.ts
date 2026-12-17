import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 4319);
const dataDir = `test-results/hub-data-${Date.now()}`;

/**
 * End-to-end tests run the production build of the web app, served by the
 * real hub, so sync is exercised over HTTP exactly as on race day.
 * Build first: `npm run build` at the repository root.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false },
      testMatch: /log\.spec\.ts/,
    },
  ],
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning ../hub/dist/main.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: String(PORT),
      HOST: '127.0.0.1',
      TRAILCLOCK_STATIC_DIR: 'build',
      TRAILCLOCK_DATA_DIR: dataDir,
      TRAILCLOCK_TOKEN: 'e2e-race-token',
    },
  },
});
