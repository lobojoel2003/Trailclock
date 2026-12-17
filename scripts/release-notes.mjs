#!/usr/bin/env node
// Print the CHANGELOG section for a version. Usage: npm run release:notes -- 1.2.0
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] ?? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version).replace(
  /^v/,
  '',
);
const text = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const start = text.indexOf(`## [${version}]`);
if (start === -1) {
  console.error(`CHANGELOG.md has no section for ${version}`);
  process.exit(1);
}
const rest = text.slice(start);
const end = rest.slice(1).search(/\n## \[/);
const section = (end === -1 ? rest : rest.slice(0, end + 1)).split('\n').slice(1).join('\n').trim();
// Keep link reference definitions so [x]: links render.
const links = text.split('\n').filter((l) => /^\[[^\]]+\]: https?:\/\//.test(l));
process.stdout.write(`${section}\n\n${links.join('\n')}\n`);
