// Extrudes building footprints into two merged meshes (walls + snowy roofs)
// and builds a spatial grid for collision and lookups.

import * as THREE from 'three';
import { ringArea, pointInRing, mulberry32 } from './util.js';

const WIN_COLS = 8; // windows per texture repeat, horizontally
const WIN_ROWS = 8;
const WIN_W = 3.5; // metres per window column
const WIN_H = 3.2; // metres per storey
const CELL = 64; // collision grid cell size

function makeWindowTextures(seed = 7) {
  const rng = mulberry32(seed);
  const S = 256;
  const cw = S / WIN_COLS;
  const ch = S / WIN_ROWS;
  const base = document.createElement('canvas');
  const glow = document.createElement('canvas');
  base.width = base.height = glow.width = glow.height = S;
  const b = base.getContext('2d');
  const g = glow.getContext('2d');
  b.fillStyle = '#8a8580';
  b.fillRect(0, 0, S, S);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  const warm = ['#ffd27a', '#ffc35c', '#ffe3a3', '#ffb347', '#fff0c8'];
  for (let r = 0; r < WIN_ROWS; r++) {
    for (let c = 0; c < WIN_COLS; c++) {
      const x = c * cw + cw * 0.28;
      const y = r * ch + ch * 0.25;
      const w = cw * 0.44;
      const h = ch * 0.5;
      const lit = rng() < 0.38;
      if (lit) {
        const col = warm[Math.floor(rng() * warm.length)];
        b.fillStyle = col;
        g.fillStyle = col;
        g.fillRect(x, y, w, h);
        // Occasional festive window.
        if (rng() < 0.12) {
          g.fillStyle = rng() < 0.5 ? '#ff3b3b' : '#3bff7a';
          g.fillRect(x, y + h - 3, w, 3);
        }
      } else {
        b.fillStyle = '#1c2433';
      }
      b.fillRect(x, y, w, h);
    }
  }
  const mk = (cv) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: mk(base), glow: mk(glow) };
}

// Ensure a ring has the given orientation (sign of shoelace area).
function oriented(ring, wantPositive) {
  const pos = ringArea(ring) > 0;
  if (pos === wantPositive) return ring;
  const r = [];
  for (let i = ring.length - 2; i >= 0; i -= 2) r.push(ring[i], ring[i + 1]);
  return r;
}

const WALL_TINTS = [0xd9c7a8, 0xc9b6a0, 0xe6dccb, 0xb58e78, 0xc7cbd1, 0xa9b4a0, 0xd4b48c, 0x9d8a7a];

export function buildCity(list, terrain) {
  const rng = mulberry32(99);
  const wall = { pos: [], uv: [], col: [] };
  const roof = { pos: [], col: [] };
  const records = [];
  const grid = new Map();
  const tint = new THREE.Color();
  const roofCol = new THREE.Color();

  for (const b of list) {
    // Walls face outward when the outer ring has negative shoelace area
    // and holes have positive area (see pushWalls).
    const outer = oriented(b.outer, false);
    const holes = (b.holes || []).map((h) => oriented(h, true));
    if (outer.length < 6) continue;

    let ground = Infinity;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < outer.length; i += 2) {
      const x = outer[i], z = outer[i + 1];
      ground = Math.min(ground, terrain.heightAt(x, z));
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const base = ground + (b.min || 0) - (b.min ? 0 : 1.5); // sink into slopes
    const top = ground + b.h;
    if (top - base < 1) continue;

    tint.setHex(WALL_TINTS[Math.floor(rng() * WALL_TINTS.length)]).offsetHSL(0, 0, (rng() - 0.5) * 0.08);
    pushWalls(wall, outer, base, top, ground, tint);
    for (const h of holes) pushWalls(wall, h, base, top, ground, tint);

    roofCol.setHex(0xf1f5fb).offsetHSL(0, 0, -rng() * 0.08);
    pushRoof(roof, outer, holes, top, roofCol);

    const rec = {
      index: records.length,
      id: b.id,
      type: b.type,
      name: b.name,
      addr: b.addr,
      outer,
      holes,
      base,
      top,
      ground,
      area: Math.abs(ringArea(outer)) - holes.reduce((a, h) => a + Math.abs(ringArea(h)), 0),
      minX, maxX, minZ, maxZ,
    };
    records.push(rec);
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx++) {
      for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz++) {
        const key = gx * 100003 + gz;
        let cell = grid.get(key);
        if (!cell) grid.set(key, (cell = []));
        cell.push(rec);
      }
    }
  }

  const tex = makeWindowTextures();
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wall.pos, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wall.uv, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wall.col, 3));
  wallGeo.computeVertexNormals();
  const walls = new THREE.Mesh(
    wallGeo,
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: tex.map,
      emissive: 0xffffff,
      emissiveMap: tex.glow,
      emissiveIntensity: 1.1,
    }),
  );
  walls.name = 'walls';

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roof.pos, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roof.col, 3));
  roofGeo.computeVertexNormals();
  const roofs = new THREE.Mesh(roofGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  roofs.name = 'roofs';

  const group = new THREE.Group();
  group.add(walls, roofs);

  return {
    group,
    records,
    // Building containing point (x, y, z), or null.
    buildingAt(x, y, z) {
      const cell = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
      if (!cell) return null;
      for (const r of cell) {
        if (y < r.base || y > r.top) continue;
        if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
        if (!pointInRing(x, z, r.outer)) continue;
        if (r.holes.some((h) => pointInRing(x, z, h))) continue;
        return r;
      }
      return null;
    },
    // Highest roof under (x, z), or -Infinity.
    roofAt(x, z) {
      const cell = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
      let best = -Infinity;
      if (!cell) return best;
      for (const r of cell) {
        if (r.top <= best) continue;
        if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
        if (!pointInRing(x, z, r.outer) || r.holes.some((h) => pointInRing(x, z, h))) continue;
        best = r.top;
      }
      return best;
    },
  };
}

function pushWalls(out, ring, base, top, ground, c) {
  const n = ring.length;
  let u = 0;
  const v0 = (base - ground) / (WIN_ROWS * WIN_H);
  const v1 = (top - ground) / (WIN_ROWS * WIN_H);
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const ax = ring[i], az = ring[i + 1], bx = ring[j], bz = ring[j + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const u0 = u / (WIN_COLS * WIN_W);
    u += len;
    const u1 = u / (WIN_COLS * WIN_W);
    // Two triangles: (A0, B0, B1) and (A0, B1, A1); normal ∝ (-dz, 0, dx).
    out.pos.push(ax, base, az, bx, base, bz, bx, top, bz, ax, base, az, bx, top, bz, ax, top, az);
    out.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    for (let k = 0; k < 6; k++) out.col.push(c.r, c.g, c.b);
  }
}

function pushRoof(out, outer, holes, y, c) {
  const toV2 = (r) => {
    const a = [];
    for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i], r[i + 1]));
    return a;
  };
  const contour = toV2(outer);
  const holeV = holes.map(toV2);
  const all = contour.concat(...holeV);
  let faces;
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour.slice(), holeV.map((h) => h.slice()));
  } catch {
    return;
  }
  for (const [ia, ib, ic] of faces) {
    const a = all[ia], b = all[ib], cc = all[ic];
    if (!a || !b || !cc) continue;
    // Upward normal needs (b-a)×(c-a).y = uz*vx - ux*vz > 0 (Vector2.y holds z).
    const up = (b.y - a.y) * (cc.x - a.x) - (b.x - a.x) * (cc.y - a.y) > 0;
    const [p, q] = up ? [b, cc] : [cc, b];
    out.pos.push(a.x, y, a.y, p.x, y, p.y, q.x, y, q.y);
    for (let k = 0; k < 3; k++) out.col.push(c.r, c.g, c.b);
  }
}
