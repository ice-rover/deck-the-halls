// "Santa missed some presents": a short list of chimneys per level, delivered
// before sunrise. Every three levels the sleigh moves to a steeper town
// (js/locations.js); within a town, levels add chimneys, spread them wider and
// tuck them between taller buildings or against hillsides.

import { mulberry32, clamp, lerp } from './util.js';

const CLUTTER_RADIUS = 70; // metres around a chimney to look for taller buildings
const CLUTTER_RISE = 8; // a neighbour counts if its roof is this much higher

// How boxed-in each chimney is: taller neighbours, weighted by height and
// closeness, plus ground rising around it (a house on a hillside).
export function scoreClutter(targets, records, terrain) {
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
    if (terrain) {
      let rise = 0;
      for (let a = 0; a < 8; a++) {
        const dx = Math.cos((a * Math.PI) / 4), dz = Math.sin((a * Math.PI) / 4);
        for (const r of [120, 250]) rise = Math.max(rise, terrain.heightAt(x + dx * r, z + dz * r) - y);
      }
      c += Math.max(0, rise) / 15;
    }
    t.clutter = c;
  }
  // Rank 0..1 so levels can ask for "the easiest third", "the hardest half"…
  const sorted = [...targets.list].sort((a, b) => a.clutter - b.clutter);
  sorted.forEach((t, i) => (t.clutterRank = i / Math.max(1, sorted.length - 1)));
}

// Level settings. Level 1 is a gentle two-minute intro; by level 9 the
// chimneys are boxed in among the mountains, the snow is thick and the clock tight.
// `slack` is the difficulty's [level 1, level 9] time allowance.
export function levelSpec(level, { slack = [1.9, 1.35], fog = 0.00032 } = {}) {
  const L = Math.max(1, level);
  const k = clamp((L - 1) / 8, 0, 1); // 0 at level 1, 1 from level 9
  const inTown = (L - 1) % 3; // 0, 1, 2: first, middle, last level in a town
  return {
    level: L,
    count: Math.min(2 + L, 12), // 3, 4, 5 … 12 chimneys
    reach: 0.55 + 0.225 * inTown, // share of the town's radius in play
    minRank: lerp(0, 0.45, k) + 0.1 * inTown, // how boxed-in the chimneys are allowed / required to be
    maxRank: lerp(0.45, 1, clamp(k * 1.6 + 0.15 * inTown, 0, 1)),
    spacing: lerp(160, 110, k), // keep the chimneys apart so the route matters
    slack: lerp(slack[0], slack[1], k), // time allowance over a brisk flight of the route
    fog: fog * (1 + 0.3 * inTown), // the snowstorm thickens through each town (fog is set per town so mountains stay visible)
    snow: lerp(1, 2.2, k), // snowfall speed
    // Pilot close drops: the lock reaches less far each level, and only works
    // when the sleigh is down near the roof, so every delivery is a dive.
    drop: {
      range: Math.round(lerp(900, 250, clamp((L - 1) / 11, 0, 1))),
      height: Math.round(lerp(220, 60, clamp((L - 1) / 11, 0, 1))),
    },
  };
}

const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Short route by nearest-neighbour from the start: used to size the time limit.
// Returns metres flown and metres climbed (each climb costs extra time).
function routeLength(start, picks) {
  let at = start;
  let total = 0;
  let climb = 0;
  const order = [];
  const left = [...picks];
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (dist2d(at, left[i].pos) < dist2d(at, left[bi].pos)) bi = i;
    total += dist2d(at, left[bi].pos);
    climb += Math.max(0, left[bi].pos.y - at.y);
    at = left[bi].pos;
    order.push(left[bi]);
    left.splice(bi, 1);
  }
  return { total, climb, order };
}

// Pick the chimneys for a level. The same level always picks the same chimneys,
// so friends race the same night.
export function planLevel(level, targets, spawn, { loc, slack, closeDrops = false } = {}) {
  const spec = levelSpec(level, { slack, fog: loc?.fog });
  const start = { x: spawn.x, y: spawn.y - 150, z: spawn.z }; // ~ the ground under the start
  const rng = mulberry32(1000 + level * 7919);
  const radius = (loc?.radius ?? 1400) * spec.reach;
  const pool = targets.list.filter((t) => Math.hypot(t.pos.x, t.pos.z) <= radius && dist2d(start, t.pos) > 250);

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

  // ~55 m/s average with turns, ~6 m/s of climb, plus time to line up each chimney.
  const { total: route, climb, order } = routeLength(start, picks);
  // Close drops cost a dive and a pull-out at each chimney.
  const dive = closeDrops ? (900 - spec.drop.range) / 60 : 0;
  // Plus a few seconds a leg to line up the reindeer's carrot ring.
  const time = Math.round(((route / 55 + climb / 6 + picks.length * (12 + dive)) * spec.slack + 15) / 5) * 5;
  return { ...spec, closeDrops, targets: picks, order, start, time, route, climb };
}
