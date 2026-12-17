#!/usr/bin/env node
// Package a built tree into release artifacts under release/.
// Run `npm run build` first. Usage: node scripts/package-release.mjs <version>
import { execFileSync } from 'node:child_process';
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] ?? '').replace(/^v/, '');
if (!version) {
  console.error('Usage: node scripts/package-release.mjs <version>');
  process.exit(1);
}
const out = join(root, 'release');
const stage = join(out, 'stage');
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const need = (p) => {
  if (!existsSync(join(root, p))) throw new Error(`Missing ${p}: run npm run build first.`);
  return join(root, p);
};
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

// 1. Static web app (any static host, served at the site root).
const web = `trailclock-web-${version}`;
cpSync(need('apps/web/build'), join(stage, web), { recursive: true });
run('zip', ['-qr', join(out, `${web}.zip`), web], stage);

// 2. Self-contained hub: Node 22.17+ and nothing else to install.
const hub = `trailclock-hub-${version}`;
const h = join(stage, hub);
for (const pkg of ['rules', 'sync']) {
  cpSync(need(`packages/${pkg}/package.json`), join(h, `node_modules/@trailclock/${pkg}/package.json`));
  cpSync(need(`packages/${pkg}/dist`), join(h, `node_modules/@trailclock/${pkg}/dist`), { recursive: true });
}
cpSync(need('apps/hub/package.json'), join(h, 'hub/package.json'));
cpSync(need('apps/hub/dist'), join(h, 'hub/dist'), { recursive: true });
cpSync(need('apps/web/build'), join(h, 'web/build'), { recursive: true });
cpSync(need('LICENSE'), join(h, 'LICENSE'));
writeFileSync(
  join(h, 'README.txt'),
  [
    `Trailclock hub ${version}`,
    '',
    'Requires Node.js 22.17 or newer. Start it with:',
    '',
    '  TRAILCLOCK_TOKEN=choose-a-long-secret node --disable-warning=ExperimentalWarning hub/dist/main.js',
    '',
    'Then open http://<this-computer>:8787 on every tablet. Data is kept in ./data.',
    'Settings: PORT, HOST, TRAILCLOCK_TOKEN, TRAILCLOCK_DATA_DIR, TRAILCLOCK_CORS_ORIGINS.',
    'Documentation: https://github.com/lobojoel2003/Trailclock#readme',
    '',
  ].join('\n'),
);
run('tar', ['-czf', join(out, `${hub}.tar.gz`), hub], stage);

// 3. npm package tarballs for the libraries.
for (const pkg of ['rules', 'sync']) {
  run('npm', ['pack', '--silent', '--pack-destination', out], join(root, 'packages', pkg));
}

rmSync(stage, { recursive: true, force: true });

// 4. Checksums.
const files = readdirSync(out).sort();
const lines = [];
for (const f of files) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) =>
    createReadStream(join(out, f))
      .on('data', (d) => hash.update(d))
      .on('end', resolve)
      .on('error', reject),
  );
  lines.push(`${hash.digest('hex')}  ${f}`);
}
writeFileSync(join(out, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`);
console.log(`Release artifacts in release/:\n${files.map((f) => `  ${f}`).join('\n')}\n  SHA256SUMS.txt`);
