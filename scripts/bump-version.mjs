#!/usr/bin/env node
// Set one version across every package and open a CHANGELOG section for it.
// Usage: npm run version:bump -- <major|minor|patch|x.y.z>
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifests = [
  'package.json',
  'packages/rules/package.json',
  'packages/sync/package.json',
  'apps/hub/package.json',
  'apps/web/package.json',
];
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const write = (p, data) => writeFileSync(join(root, p), `${JSON.stringify(data, null, 2)}\n`);

const current = read('package.json').version;
const arg = process.argv[2];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;
let next;
if (SEMVER.test(arg ?? '')) next = arg;
else if (['major', 'minor', 'patch'].includes(arg)) {
  const [, ma, mi, pa] = SEMVER.exec(current).map(Number);
  next = arg === 'major' ? `${ma + 1}.0.0` : arg === 'minor' ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
} else {
  console.error('Usage: npm run version:bump -- <major|minor|patch|x.y.z>');
  process.exit(1);
}

for (const p of manifests) {
  const pkg = read(p);
  pkg.version = next;
  for (const field of ['dependencies', 'devDependencies']) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (name.startsWith('@trailclock/')) pkg[field][name] = next;
    }
  }
  write(p, pkg);
}

const changelogPath = join(root, 'CHANGELOG.md');
const changelog = readFileSync(changelogPath, 'utf8');
const today = new Date().toISOString().slice(0, 10);
if (!changelog.includes(`## [${next}]`)) {
  writeFileSync(changelogPath, changelog.replace('## [Unreleased]', `## [Unreleased]\n\n## [${next}] - ${today}`));
}

console.log(`Version ${current} → ${next}\n`);
console.log('Next steps:');
console.log('  npm install --package-lock-only');
console.log(`  git commit -am "chore(release): v${next}"`);
console.log(`  git tag -a v${next} -m "Trailclock v${next}"`);
console.log('  git push --follow-tags');
