// Chooses delivery chimneys on rooftops, draws chimneys + beacons, and runs
// reticle target lock.

import * as THREE from 'three';
import { mulberry32, pointInRing, ringCentroid, clamp } from './util.js';

const HOME_TYPES = new Set([
  'house', 'detached', 'semidetached_house', 'terrace', 'residential', 'apartments',
  'yes', 'dormitory', 'bungalow', 'cabin', 'farm', 'hotel',
]);
const CHIMNEY_H = 3;

const STATE_COLORS = {
  open: new THREE.Color(0xffc93c),
  pending: new THREE.Color(0xffffff),
  delivered: new THREE.Color(0x3dff8a),
  off: new THREE.Color(0x000000), // not on this level's list (beacon hidden)
};

function interiorPoint(rec, rng) {
  const inside = (x, z) => pointInRing(x, z, rec.outer) && !rec.holes.some((h) => pointInRing(x, z, h));
  const c = ringCentroid(rec.outer);
  if (inside(c.x, c.z)) return c;
  for (let k = 0; k < 40; k++) {
    const x = rec.minX + rng() * (rec.maxX - rec.minX);
    const z = rec.minZ + rng() * (rec.maxZ - rec.minZ);
    if (inside(x, z)) return { x, z };
  }
  return null;
}

export class Targets {
  constructor(records, { max = 220, spacing = 45, seed = 2412 } = {}) {
    const rng = mulberry32(seed);
    const candidates = records.filter((r) => HOME_TYPES.has(r.type) && r.area > 50 && r.area < 9000);
    // Fisher–Yates with a fixed seed so every player gets the same Christmas Eve.
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const taken = new Map();
    const cellKey = (x, z) => Math.floor(x / spacing) * 100003 + Math.floor(z / spacing);
    this.list = [];
    for (const rec of candidates) {
      if (this.list.length >= max) break;
      const p = interiorPoint(rec, rng);
      if (!p) continue;
      let crowded = false;
      const cx = Math.floor(p.x / spacing), cz = Math.floor(p.z / spacing);
      for (let dx = -1; dx <= 1 && !crowded; dx++) {
        for (let dz = -1; dz <= 1 && !crowded; dz++) {
          const o = taken.get((cx + dx) * 100003 + (cz + dz));
          if (o && Math.hypot(o.x - p.x, o.z - p.z) < spacing) crowded = true;
        }
      }
      if (crowded) continue;
      taken.set(cellKey(p.x, p.z), p);
      this.list.push({
        index: this.list.length,
        building: rec,
        base: new THREE.Vector3(p.x, rec.top, p.z),
        pos: new THREE.Vector3(p.x, rec.top + CHIMNEY_H, p.z), // chimney mouth
        state: 'open',
        label: rec.addr || rec.name || `Rooftop #${this.list.length + 1}`,
      });
    }
    this.lock = { target: null, candidate: null, progress: 0, locked: false };
    this.group = new THREE.Group();
    this.#buildMeshes();
  }

  // Chimneys still waiting for a present on this round.
  get remaining() {
    return this.list.filter((t) => t.state === 'open' || t.state === 'pending').length;
  }

  // Chimneys in play this round (all of them in free flight).
  get activeCount() {
    return this.list.filter((t) => t.state !== 'off').length;
  }

  #buildMeshes() {
    const n = Math.max(1, this.list.length);
    const chimneyGeo = new THREE.BoxGeometry(1.4, CHIMNEY_H, 1.4).translate(0, CHIMNEY_H / 2, 0);
    this.chimneys = new THREE.InstancedMesh(chimneyGeo, new THREE.MeshLambertMaterial({ color: 0x8a3b2a }), n);
    const beaconGeo = new THREE.OctahedronGeometry(1.1);
    this.beacons = new THREE.InstancedMesh(
      beaconGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }),
      n,
    );
    const m = new THREE.Matrix4();
    this.list.forEach((t, i) => {
      m.makeTranslation(t.base.x, t.base.y, t.base.z);
      this.chimneys.setMatrixAt(i, m);
      this.beacons.setColorAt(i, STATE_COLORS.open);
    });
    this.chimneys.count = this.beacons.count = this.list.length;
    this.beacons.frustumCulled = false;
    this.group.add(this.chimneys, this.beacons);
    this.#m = m;
    this.#q = new THREE.Quaternion();
    this.#s = new THREE.Vector3();
  }

  #m;
  #q;
  #s;

  setState(t, state) {
    t.state = state;
    this.beacons.setColorAt(t.index, STATE_COLORS[state]);
    this.beacons.instanceColor.needsUpdate = true;
  }

  // Open every chimney, or only those in `active` (a level's list).
  reset(active = null) {
    const on = active ? new Set(active) : null;
    for (const t of this.list) this.setState(t, !on || on.has(t) ? 'open' : 'off');
    this.lock = { target: null, candidate: null, progress: 0, locked: false };
  }

  // Beacons float above chimneys and grow with distance so they read from afar.
  updateBeacons(camPos, time) {
    const m = this.#m, q = this.#q, s = this.#s;
    const pos = new THREE.Vector3();
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, time * 1.5);
    for (const t of this.list) {
      const d = camPos.distanceTo(t.pos);
      const k = t.state === 'off' ? 0 : t.state === 'delivered' ? 0.7 : clamp(d / 120, 1, 7);
      pos.set(t.pos.x, t.pos.y + 3 + k * 1.2 + Math.sin(time * 2 + t.index) * 0.4, t.pos.z);
      s.setScalar(k);
      m.compose(pos, q, s);
      this.beacons.setMatrixAt(t.index, m);
    }
    this.beacons.instanceMatrix.needsUpdate = true;
  }

  // Reticle lock: pick the open target nearest the boresight inside the cone,
  // hold it for acquireTime to lock, keep it until it leaves keepCone.
  updateLock(dt, camPos, forward, cfg, assist) {
    const L = this.lock;
    const cone = cfg.cone + (assist ? cfg.assistConeBonus : 0);
    const v = new THREE.Vector3();
    const angleTo = (t) => {
      v.subVectors(t.pos, camPos);
      const d = v.length();
      return { d, a: Math.acos(clamp(v.dot(forward) / Math.max(d, 1e-6), -1, 1)) };
    };
    // Close drops (Pilot): no lock while the sleigh is too far above the roof.
    const maxAbove = cfg.maxAbove ?? Infinity;
    const above = (t) => camPos.y - t.base.y;
    const valid = (t, maxAngle) => {
      if (!t || t.state !== 'open') return false;
      const { d, a } = angleTo(t);
      return d <= cfg.range && d >= cfg.minRange && a <= maxAngle && above(t) <= maxAbove * 1.25;
    };
    L.tooHigh = null;

    if (L.locked && !valid(L.target, cfg.keepCone)) {
      L.locked = false;
      L.target = null;
    }
    if (L.locked) return L;

    let best = null;
    let bestScore = Infinity;
    for (const t of this.list) {
      if (t.state !== 'open') continue;
      const { d, a } = angleTo(t);
      if (d > cfg.range || d < cfg.minRange || a > cone) continue;
      if (above(t) > maxAbove) {
        if (!L.tooHigh || a < L.tooHighAngle) { L.tooHigh = t; L.tooHighAngle = a; L.tooHighBy = above(t) - maxAbove; }
        continue;
      }
      const score = a + d * 0.0004;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    if (best !== L.candidate) {
      L.candidate = best;
      L.progress = 0;
    }
    if (best) {
      L.progress = Math.min(1, L.progress + dt / cfg.acquireTime);
      if (L.progress >= 1) {
        L.locked = true;
        L.target = best;
        L.candidate = null;
      }
    }
    return L;
  }

  releaseLock() {
    Object.assign(this.lock, { target: null, candidate: null, progress: 0, locked: false });
  }

  nearestOpen(pos) {
    let best = null;
    let bd = Infinity;
    for (const t of this.list) {
      if (t.state !== 'open') continue;
      const d = t.pos.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }
}
