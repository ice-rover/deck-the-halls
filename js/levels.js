// "Santa missed some presents": a short list of chimneys per level, delivered
// before sunrise. Later levels add more chimneys, spread them wider, tuck them
// between taller buildings and thicken the snowstorm.

import { mulberry32, clamp, lerp } from './util.js';

const CLUTTER_RADIUS = 70; // metres around a chimney to look for taller buildings
const CLUTTER_RISE = 8; // a neighbour counts if its roof is this much higher

// How boxed-in each chimney is: taller neighbours, weighted by height and closeness.
export function scoreClutter(targets, records) {
  for (const t of targets.list) {
    const { x, z, y } = t.base;
    let c = 0;
    for (const r of records) {
      if (r === t.building || r.top < y + CLUTTER_RISE) continue;
      const dx = Math.max(r.minX - x, 0, x - r.maxX);
      const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
      const d = Math.hypot(dx, dz);
      if (d > CLUTTER_RADIUS) continue;
      c += ((r.top - y) / 10) * (1 - d / CLUTTER_RADIUS);
    }
    t.clutter = c;
  }
  // Rank 0..1 so levels can ask for "the easiest third", "the hardest half"…
  const sorted = [...targets.list].sort((a, b) => a.clutter - b.clutter);
  sorted.forEach((t, i) => (t.clutterRank = i / Math.max(1, sorted.length - 1)));
}

// Level settings. Level 1 is a gentle two-minute intro; by level 8 the
// chimneys are boxed in, the snow is thick and the clock is tight.
export function levelSpec(level) {
  const L = Math.max(1, level);
  const k = clamp((L - 1) / 7, 0, 1); // 0 at level 1, 1 from level 8
  return {
    level: L,
    count: Math.min(2 + L, 12), // 3, 4, 5 … 12 chimneys
    reach: Math.min(900 + 250 * L, 3300), // max distance from the start
    minRank: lerp(0, 0.45, k), // how boxed-in the chimneys are allowed / required to be
    maxRank: lerp(0.45, 1, clamp(k * 1.6, 0, 1)),
    spacing: lerp(160, 110, k), // keep the chimneys apart so the route matters
    slack: lerp(1.9, 1.35, k), // time allowance over a brisk flight of the route
    fog: lerp(0.00032, 0.00085, k), // the snowstorm closes in
    snow: lerp(1, 2.2, k), // snowfall speed
  };
}

const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Short route by nearest-neighbour from the start: used to size the time limit.
function routeLength(start, picks) {
  let at = start;
  let total = 0;
  const left = [...picks];
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (dist2d(at, left[i].pos) < dist2d(at, left[bi].pos)) bi = i;
    total += dist2d(at, left[bi].pos);
    at = left[bi].pos;
    left.splice(bi, 1);
  }
  return total;
}

// Pick the chimneys for a level. The same level always picks the same chimneys,
// so friends race the same night.
export function planLevel(level, targets, spawn) {
  const spec = levelSpec(level);
  const start = { x: spawn.x, z: spawn.z };
  const rng = mulberry32(1000 + level * 7919);
  const pool = targets.list.filter((t) => dist2d(start, t.pos) <= spec.reach && dist2d(start, t.pos) > 250);

  const pick = (minRank, maxRank, spacing) => {
    const cands = pool.filter((t) => t.clutterRank >= minRank && t.clutterRank <= maxRank);
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [cands[i], cands[j]] = [cands[j], cands[i]];
    }
    const out = [];
    for (const t of cands) {
      if (out.length >= spec.count) break;
      if (out.some((o) => dist2d(o.pos, t.pos) < spacing)) continue;
      out.push(t);
    }
    return out;
  };

  // Relax the rules step by step if the town can't fill the level.
  let picks = pick(spec.minRank, spec.maxRank, spec.spacing);
  if (picks.length < spec.count) picks = pick(0, 1, spec.spacing);
  if (picks.length < spec.count) picks = pick(0, 1, spec.spacing / 2);
  if (picks.length < spec.count) picks = pool.slice(0, spec.count);

  // ~55 m/s average with turns, plus time to line up each chimney.
  const route = routeLength(start, picks);
  const time = Math.round(((route / 55 + picks.length * 9) * spec.slack + 15) / 5) * 5;
  return { ...spec, targets: picks, time, route };
}
