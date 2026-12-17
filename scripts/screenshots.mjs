#!/usr/bin/env node
// Capture the README screenshots from the demo race. Run `npm run build` first.
// Usage: npm run screenshots
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs/images');
mkdirSync(out, { recursive: true });
const PORT = 4391;
const base = `http://127.0.0.1:${PORT}`;

const hub = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'apps/hub/dist/main.js')], {
  env: {
    ...process.env,
    PORT: String(PORT),
    HOST: '127.0.0.1',
    TRAILCLOCK_STATIC_DIR: join(root, 'apps/web/build'),
    TRAILCLOCK_DATA_DIR: mkdtempSync(join(tmpdir(), 'trailclock-shots-')),
  },
  stdio: 'ignore',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${base}/api/health`)).ok) break;
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});

async function session({ width = 1440, height = 900, theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: theme,
    hasTouch: mobile,
    isMobile: mobile,
  });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await page.getByTestId('load-demo').click();
  await page.getByText('Leaders').waitFor();
  return { ctx, page };
}

async function clearToasts(page) {
  for (const b of await page.locator('.toast .close').all()) await b.click().catch(() => {});
}

async function shot(page, name, path) {
  if (path) await page.goto(base + path);
  await page.waitForTimeout(700);
  await clearToasts(page);
  await page.screenshot({ path: join(out, name) });
  console.log(`docs/images/${name}`);
}

async function chooseCheckpoint(page, id) {
  await page.goto(base + '/log');
  await page.getByTestId(`choose-${id}`).click();
}

// Desktop / race office
{
  const { ctx, page } = await session();
  await shot(page, 'overview.png');
  await shot(page, 'standings.png', '/standings');
  await shot(page, 'rest-board.png', '/rest');
  await shot(page, 'alerts.png', '/warnings');
  await shot(page, 'team.png', '/team/10');
  await shot(page, 'sync.png', '/sync');
  await page.goto(base + '/report-cards/6');
  await page.waitForTimeout(500);
  await page
    .locator('.sheet')
    .first()
    .screenshot({ path: join(out, 'report-card.png') });
  console.log('docs/images/report-card.png');
  await ctx.close();
}

// Tablet at a checkpoint
{
  const { ctx, page } = await session({ width: 1180, height: 820 });
  await chooseCheckpoint(page, 'lynx-creek');
  await page.getByTestId('tab-here').click();
  await shot(page, 'checkpoint-log.png');
  await page.locator('[data-testid^="bib-"]:has(.wait)').first().click();
  await page.getByTestId('entry-sheet').waitFor();
  await shot(page, 'entry-sheet.png');
  await ctx.close();
}

// Night shift: dark theme on a tablet
{
  const { ctx, page } = await session({ width: 1180, height: 820, theme: 'dark' });
  await shot(page, 'rest-board-dark.png', '/rest');
  await ctx.close();
}

// Phone
{
  const { ctx, page } = await session({ width: 390, height: 844, mobile: true });
  await chooseCheckpoint(page, 'finish');
  await shot(page, 'phone-log.png');
  await ctx.close();
}

// Banner
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const logo = readFileSync(join(root, 'apps/web/static/favicon.svg'), 'utf8').replace(
    '<svg ',
    '<svg width="150" height="150" ',
  );
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <div style="width:1280px;height:400px;display:flex;align-items:center;gap:44px;padding:0 90px;box-sizing:border-box;
      font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#fff;
      background:radial-gradient(900px 300px at 0% -10%,rgba(63,207,142,.28),transparent),radial-gradient(700px 300px at 100% 0%,rgba(90,180,242,.32),transparent),linear-gradient(135deg,#0b2236,#123d5f)">
      ${logo}
      <div>
        <div style="font-size:74px;font-weight:800;letter-spacing:-2px;line-height:1">Trailclock</div>
        <div style="font-size:28px;color:#cfe0ee;margin-top:14px;max-width:820px;line-height:1.3">Checkpoint logs, rest checks and live standings for sled dog races. Offline first.</div>
      </div>
    </div></body></html>`);
  await page.screenshot({ path: join(out, 'banner.png') });
  console.log('docs/images/banner.png');
  await ctx.close();
}

await browser.close();
hub.kill();
