#!/usr/bin/env node
// Bakes the Terrarium elevation tiles the game uses into data/terrain/{z}/{x}/{y}.png
// so it runs offline. Usage: node tools/fetch-terrain.mjs

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { originTiles } from '../js/geo.js';
import { CONFIG } from '../js/config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { zoom, tileRadius } = CONFIG.terrain;
const { tiles } = originTiles(zoom, tileRadius);
const url = (t) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${t.z}/${t.x}/${t.y}.png`;

let bytes = 0;
for (const t of tiles) {
  const res = await fetch(url(t));
  if (!res.ok) throw new Error(`${url(t)}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const out = join(root, 'data', 'terrain', String(t.z), String(t.x), `${t.y}.png`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, buf);
  bytes += buf.length;
}
console.log(`Wrote ${tiles.length} tiles (${(bytes / 1024).toFixed(0)} KB) to data/terrain/${zoom}/`);
