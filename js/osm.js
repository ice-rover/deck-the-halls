// OpenStreetMap building loading. Pure JS (no three.js) so tools/snapshot-browser.mjs
// can reuse it in a page to bake a snapshot into data/.

import { toLocal } from './geo.js';

// Public Overpass instances, tried in order. Only used when no baked snapshot exists.
export const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
export const OVERPASS_URL = OVERPASS_URLS[0];
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';

const LEVEL_H = 3.2;
const DEFAULT_H = {
  house: 7, detached: 7, semidetached_house: 7, terrace: 9, bungalow: 5, cabin: 4,
  garage: 3, garages: 3, shed: 3, hut: 3, kiosk: 3, roof: 5, carport: 3,
  church: 24, cathedral: 40, chapel: 10,
  apartments: 20, residential: 18, dormitory: 18, hotel: 22,
  commercial: 20, office: 22, retail: 12, industrial: 10, warehouse: 10,
  train_station: 18, public: 18, civic: 18, government: 18, university: 18, school: 14,
};

export function buildQuery(b) {
  const bb = [b.south, b.west, b.north, b.east].map((v) => v.toFixed(5)).join(',');
  return `[out:json][timeout:90];(way["building"](${bb});relation["building"]["type"="multipolygon"](${bb}););out geom;`;
}

function num(v) {
  if (v == null) return NaN;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

export function buildingHeights(tags) {
  let h = num(tags.height);
  if (!(h > 0)) {
    const lv = num(tags['building:levels']);
    const roofLv = num(tags['roof:levels']);
    if (lv > 0) h = lv * LEVEL_H + (roofLv > 0 ? roofLv * LEVEL_H * 0.6 : 0);
    else h = DEFAULT_H[tags.building] ?? 15;
  }
  let min = num(tags.min_height);
  if (!(min >= 0)) {
    const ml = num(tags['building:min_level']);
    min = ml > 0 ? ml * LEVEL_H : 0;
  }
  if (min >= h) min = 0;
  return { h: Math.min(h, 200), min };
}

// Flat [x0,z0,x1,z1,...] ring in local metres, closing point removed.
function ringFromGeom(geom) {
  const pts = [];
  for (const p of geom) {
    const { x, z } = toLocal(p.lat, p.lon);
    pts.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
  }
  const n = pts.length;
  if (n >= 4 && pts[0] === pts[n - 2] && pts[1] === pts[n - 1]) pts.length -= 2;
  return pts.length >= 6 ? pts : null;
}

function pack(el, t, h, min, outer, holes) {
  const b = { id: `${el.type[0]}${el.id}`, type: t.building, h: +h.toFixed(1), outer };
  if (min > 0) b.min = +min.toFixed(1);
  if (holes.length) b.holes = holes;
  if (t.name) b.name = t.name;
  if (t['addr:street']) b.addr = `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim();
  return b;
}

export function parseOverpass(json) {
  const out = [];
  for (const el of json.elements || []) {
    const t = el.tags || {};
    if (!t.building || t.building === 'no') continue;
    const { h, min } = buildingHeights(t);
    if (el.type === 'way' && el.geometry) {
      const r = ringFromGeom(el.geometry);
      if (r) out.push(pack(el, t, h, min, r, []));
    } else if (el.type === 'relation' && el.members) {
      const outers = [];
      const inners = [];
      for (const m of el.members) {
        const g = m.geometry;
        if (m.type !== 'way' || !g || g.length < 4) continue;
        const closed = g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
        if (!closed) continue;
        const r = ringFromGeom(g);
        if (r) (m.role === 'inner' ? inners : outers).push(r);
      }
      // Holes are only kept when there is a single outer ring to attach them to.
      for (const o of outers) out.push(pack(el, t, h, min, o, outers.length === 1 ? inners : []));
    }
  }
  return out;
}

export async function fetchOverpass(bbox, { signal, url = OVERPASS_URL } = {}) {
  const res = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams({ data: buildQuery(bbox) }),
    signal,
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const msg = text.match(/Error<\/strong>:\s*([^<]+)/)?.[1] || text.slice(0, 120);
    throw new Error(`Overpass: ${msg.trim()}`);
  }
  // Overpass reports bans, quota and timeouts with HTTP 200 and an error/remark field.
  if (json.error) throw new Error(`Overpass: ${json.error}`);
  if (!json.elements) throw new Error('Overpass: no elements in response');
  if (json.remark && /error|timed out|runtime/i.test(json.remark)) throw new Error(`Overpass: ${json.remark}`);
  return parseOverpass(json);
}

// The data/<town>/buildings.json format read by main.js.
export function makeSnapshot(buildings, { origin, radius, source }) {
  return {
    version: 1,
    origin,
    radius,
    generated: new Date().toISOString(),
    source,
    attribution: OSM_ATTRIBUTION,
    buildings,
  };
}

export async function fetchOverpassAny(bbox, { signal, urls = OVERPASS_URLS, onError } = {}) {
  let last;
  for (const url of urls) {
    try {
      const list = await fetchOverpass(bbox, { signal, url });
      fetchOverpassAny.lastUrl = url;
      return list;
    } catch (e) {
      last = e;
      onError?.(url, e);
    }
  }
  throw last;
}
