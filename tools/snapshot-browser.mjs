#!/usr/bin/env node
// Bakes data/helsinki.json by running the game's own Overpass loader inside
// headless Chromium. This is the same request a player's browser makes.
// Usage: node tools/snapshot-browser.mjs [radius_m]   (default 1400)

import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { serveStatic } from './serve-static.mjs';

const radius = Number(process.argv[2] || 1400);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = join(root, 'data', 'helsinki.json');

const server = await serveStatic(root);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log(`  [browser] ${m.text()}`));
  // Any page on the served origin will do; it only needs to import js/osm.js.
  await page.goto(`${server.url}README.md`);
  console.log(`Fetching OSM buildings within ${radius} m via headless Chromium…`);
  const snapshot = await page.evaluate(async (radius) => {
    const { ORIGIN, bboxAround } = await import('/js/geo.js');
    const { fetchOverpassAny, makeSnapshot } = await import('/js/osm.js');
    const buildings = await fetchOverpassAny(bboxAround(radius), {
      onError: (url, e) => console.warn(`${url} failed: ${e.message}`),
    });
    return makeSnapshot(buildings, { origin: ORIGIN, radius, source: fetchOverpassAny.lastUrl });
  }, radius);
  if (!snapshot.buildings.length) throw new Error('No buildings returned; snapshot not written.');
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(snapshot));
  console.log(`Wrote ${snapshot.buildings.length} buildings from ${snapshot.source} to ${outFile}`);
} finally {
  await browser.close();
  server.close();
}
