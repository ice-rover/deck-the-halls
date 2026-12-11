#!/usr/bin/env node
// Bakes data/<id>/buildings.json by running the game's own Overpass loader inside
// headless Chromium. This is the same request a player's browser makes
// (overpass-api.de has refused Node's fetch while serving browsers).
// Usage: node tools/snapshot-browser.mjs <town-id|all>

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { serveStatic } from './serve-static.mjs';
import { LOCATIONS } from '../js/locations.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv[2] || 'all';
const towns = arg === 'all' ? LOCATIONS : LOCATIONS.filter((l) => l.id === arg);
if (!towns.length) throw new Error(`Unknown town "${arg}". Known: ${LOCATIONS.map((l) => l.id).join(', ')}`);

const server = await serveStatic(root);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log(`  [browser] ${m.text()}`));
  // Any page on the served origin will do; it only needs to import the modules.
  await page.goto(`${server.url}README.md`);
  for (const loc of towns) {
    console.log(`${loc.name}: fetching OSM buildings within ${loc.radius} m via headless Chromium…`);
    const snapshot = await page.evaluate(async (loc) => {
      const { ORIGIN, bboxAround, setOrigin } = await import('/js/geo.js');
      const { fetchOverpassAny, makeSnapshot } = await import('/js/osm.js');
      setOrigin(loc.origin);
      const buildings = await fetchOverpassAny(bboxAround(loc.radius), {
        onError: (url, e) => console.warn(`${url} failed: ${e.message}`),
      });
      return makeSnapshot(buildings, { origin: { ...ORIGIN }, radius: loc.radius, source: fetchOverpassAny.lastUrl });
    }, loc);
    if (!snapshot.buildings.length) throw new Error(`${loc.name}: no buildings returned; snapshot not written.`);
    const outFile = join(root, 'data', loc.id, 'buildings.json');
    await mkdir(dirname(outFile), { recursive: true });
    await writeFile(outFile, JSON.stringify(snapshot));
    console.log(`${loc.name}: wrote ${snapshot.buildings.length} buildings from ${snapshot.source} to data/${loc.id}/buildings.json`);
  }
} finally {
  await browser.close();
  server.close();
}
