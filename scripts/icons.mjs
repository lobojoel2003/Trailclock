#!/usr/bin/env node
// Render the SVG logo to the PNG icons a PWA needs. Usage: npm run icons
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'apps/web/static/favicon.svg'), 'utf8');
const out = join(root, 'apps/web/static/icons');
mkdirSync(out, { recursive: true });

const targets = [
  { file: 'icon-192.png', size: 192, pad: 0, bg: 'transparent' },
  { file: 'icon-512.png', size: 512, pad: 0, bg: 'transparent' },
  { file: 'apple-touch-icon.png', size: 180, pad: 0, bg: '#0b2236' },
  // Maskable icons keep their content inside the central 80% safe zone.
  { file: 'maskable-512.png', size: 512, pad: 0.12, bg: '#0b2236' },
];

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
for (const t of targets) {
  const inner = Math.round(t.size * (1 - t.pad * 2));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:${t.bg};display:grid;place-items:center;width:${t.size}px;height:${t.size}px">` +
      svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `) +
      '</body></html>',
  );
  await page.screenshot({ path: join(out, t.file), omitBackground: t.bg === 'transparent' });
  console.log(`wrote ${t.file}`);
}
await browser.close();
