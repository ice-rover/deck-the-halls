#!/usr/bin/env node
// Writes the precache list and content-hash VERSION into sw.js.
// Usage: node tools/build-sw.mjs          update sw.js
//        node tools/build-sw.mjs --check  exit 1 if sw.js is out of date
// Run it after changing any game file and before committing.

import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_FILES = ['index.html', 'manifest.webmanifest'];
const DIRS = ['css', 'js', 'vendor', 'data', 'icons'];
const SKIP = /(^|\/)\.gitkeep$/;

async function walk(dir) {
  const out = [];
  for (const e of await readdir(join(root, dir), { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p.split(sep).join('/'));
  }
  return out;
}

export async function precacheList() {
  const files = [...ROOT_FILES];
  for (const d of DIRS) files.push(...(await walk(d)));
  return files.filter((f) => !SKIP.test(f)).sort();
}

const files = await precacheList();
const hash = createHash('sha256');
for (const f of files) {
  hash.update(f);
  hash.update(await readFile(join(root, f)));
}
const version = hash.digest('hex').slice(0, 12);
const block = `// <generated>\nconst VERSION = '${version}';\nconst FILES = ${JSON.stringify(['./', ...files], null, 2)};\n// </generated>`;

const swPath = join(root, 'sw.js');
const sw = await readFile(swPath, 'utf8');
const next = sw.replace(/\/\/ <generated>[\s\S]*?\/\/ <\/generated>/, block);

if (process.argv.includes('--check')) {
  if (next !== sw) {
    console.error('sw.js is out of date: run `npm run build:sw`');
    process.exit(1);
  }
  console.log(`sw.js up to date (version ${version}, ${files.length} files)`);
} else {
  await writeFile(swPath, next);
  console.log(`sw.js version ${version}: ${files.length} files precached (${relative(process.cwd(), swPath)})`);
}
