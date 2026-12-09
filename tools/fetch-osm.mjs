#!/usr/bin/env node
// Bakes an OSM building snapshot so the game loads without hitting Overpass.
// Usage: [OVERPASS_URL=…] node tools/fetch-osm.mjs [radius_m]   (default 1400)
// Output: data/helsinki.json

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ORIGIN, bboxAround } from '../js/geo.js';
import { fetchOverpassAny, OSM_ATTRIBUTION } from '../js/osm.js';

const radius = Number(process.argv[2] || 1400);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = join(root, 'data', 'helsinki.json');

console.log(`Fetching OSM buildings within ${radius} m of ${ORIGIN.name}…`);
// OVERPASS_URL=https://… overrides the default instance list.
const urls = process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : undefined;
const buildings = await fetchOverpassAny(bboxAround(radius), {
  urls,
  onError: (url, e) => console.warn(`  ${url} failed: ${e.message}`),
});
if (!buildings.length) throw new Error('No buildings returned; snapshot not written.');
const snapshot = {
  version: 1,
  origin: ORIGIN,
  radius,
  generated: new Date().toISOString(),
  attribution: OSM_ATTRIBUTION,
  buildings,
};
await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, JSON.stringify(snapshot));
console.log(`Wrote ${buildings.length} buildings to ${outFile}`);
