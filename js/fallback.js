// Procedural stand-in town, same schema as parseOverpass(), used only when
// neither the baked snapshot nor live Overpass is available.

import { mulberry32 } from './util.js';

export function generateFallbackTown(radius = 1200, seed = 2412) {
  const rng = mulberry32(seed);
  const out = [];
  const block = 90;
  const street = 22;
  const pitch = block + street;
  const n = Math.floor(radius / pitch);
  let id = 0;
  for (let bx = -n; bx <= n; bx++) {
    for (let bz = -n; bz <= n; bz++) {
      const cx = bx * pitch;
      const cz = bz * pitch;
      const d = Math.hypot(cx, cz);
      if (d > radius || rng() < 0.08) continue;
      const centre = d < radius * 0.45;
      if (centre) {
        // Perimeter apartment block with a courtyard.
        const h = 14 + Math.floor(rng() * 6) * 3.2;
        const s = block / 2;
        const t = s - 18;
        out.push({
          id: `f${id++}`,
          type: 'apartments',
          h: +h.toFixed(1),
          outer: [cx - s, cz - s, cx + s, cz - s, cx + s, cz + s, cx - s, cz + s],
          holes: [[cx - t, cz - t, cx + t, cz - t, cx + t, cz + t, cx - t, cz + t]],
          addr: `Block ${bx},${bz}`,
        });
      } else {
        // Houses along the block edges.
        for (let k = 0; k < 6; k++) {
          const hx = cx - block / 2 + 12 + (k % 3) * 30 + (rng() - 0.5) * 6;
          const hz = cz + (k < 3 ? -block / 4 : block / 4) + (rng() - 0.5) * 6;
          const w = 9 + rng() * 5;
          const dpt = 8 + rng() * 4;
          out.push({
            id: `f${id++}`,
            type: 'house',
            h: +(6 + rng() * 3).toFixed(1),
            outer: [hx - w / 2, hz - dpt / 2, hx + w / 2, hz - dpt / 2, hx + w / 2, hz + dpt / 2, hx - w / 2, hz + dpt / 2],
            addr: `House ${id}`,
          });
        }
      }
    }
  }
  return out;
}
