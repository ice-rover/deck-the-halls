#!/usr/bin/env node
// Bakes the Terrarium elevation tiles for a town into data/<id>/terrain/{z}/{x}/{y}.png
// so the game runs offline. Usage: node tools/fetch-terrain.mjs <town-id|all>

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { originTiles, setOrigin } from '../js/geo.js';
import { LOCATIONS } from '../js/locations.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv[2] || 'all';
const towns = arg === 'all' ? LOCATIONS : LOCATIONS.filter((l) => l.id === arg);
if (!towns.length) throw new Error(`Unknown town "${arg}". Known: ${LOCATIONS.map((l) => l.id).join(', ')}`);
const url = (t) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${t.z}/${t.x}/${t.y}.png`;

for (const loc of towns) {
  setOrigin(loc.origin);
  const { tiles } = originTiles(loc.terrain.zoom, loc.terrain.tileRadius);
  let bytes = 0;
  for (const t of tiles) {
    const res = await fetch(url(t));
    if (!res.ok) throw new Error(`${url(t)}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const out = join(root, 'data', loc.id, 'terrain', String(t.z), String(t.x), `${t.y}.png`);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, buf);
    bytes += buf.length;
  }
  console.log(`${loc.name}: wrote ${tiles.length} tiles (${(bytes / 1024).toFixed(0)} KB) to data/${loc.id}/terrain/`);
}
