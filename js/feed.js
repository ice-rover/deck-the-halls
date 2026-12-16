// Reindeer feed (Cadet and Pilot levels): the team burns energy as it flies,
// faster at high throttle. Fly through a glowing carrot ring to feed them.
// With an empty tank the reindeer are tired and the sleigh is held to low power.

import * as THREE from 'three';
import { clamp } from './util.js';

const RING_COLOR = 0x6dff7a;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function carrot() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(1.6, 7, 10).rotateX(Math.PI),
    new THREE.MeshBasicMaterial({ color: 0xff8a1e }),
  );
  g.add(body);
  const leaf = new THREE.MeshBasicMaterial({ color: 0x3dd65a });
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3, 6), leaf);
    l.position.set(Math.cos(i * 2.1) * 0.5, 4.8, Math.sin(i * 2.1) * 0.5);
    l.rotation.z = (i - 1) * 0.4;
    g.add(l);
  }
  return g;
}

export class Feed {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.glowTex = glowTexture();
    this.rings = [];
    this.enabled = false;
    this.energy = 1;
    this.cfg = null;
    this.prev = new THREE.Vector3();
    this.hasPrev = false;
  }

  clear() {
    for (const r of this.rings) {
      r.obj.traverse((o) => o.geometry?.dispose());
    }
    this.group.clear();
    this.rings = [];
    this.enabled = false;
    this.energy = 1;
    this.hasPrev = false;
  }

  // One ring on each leg of the route, at its middle, high enough to clear
  // whatever is under it. cfg: { radius, clearance, tank, refill, regrow }.
  setup(start, order, surfaceAt, cfg) {
    this.clear();
    this.cfg = cfg;
    this.enabled = true;
    const pts = [start, ...order.map((t) => t.pos)];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 250) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const ux = dx / len, uz = dz / len;
      // Highest surface under and around the ring, along and across the leg.
      let top = -Infinity;
      const R = cfg.radius * 1.6;
      for (let s = -1; s <= 1; s += 0.5) {
        for (let t = -1; t <= 1; t += 0.5) {
          top = Math.max(top, surfaceAt(mx + ux * s * R - uz * t * R, mz + uz * s * R + ux * t * R));
        }
      }
      const y = top + cfg.clearance + cfg.radius;
      this.#addRing(new THREE.Vector3(mx, y, mz), new THREE.Vector3(ux, 0, uz));
    }
  }

  #addRing(pos, normal) {
    const r = this.cfg.radius;
    const obj = new THREE.Group();
    obj.position.copy(pos);
    obj.rotation.y = Math.atan2(normal.x, normal.z);
    const hoop = new THREE.Mesh(
      new THREE.TorusGeometry(r, Math.max(0.8, r * 0.06), 8, 40),
      new THREE.MeshBasicMaterial({ color: RING_COLOR, transparent: true, opacity: 0.9, fog: false }),
    );
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: RING_COLOR, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    glow.scale.setScalar(r * 3.2);
    const food = carrot();
    food.scale.setScalar(r / 18);
    obj.add(hoop, glow, food);
    this.group.add(obj);
    this.rings.push({ pos, normal, obj, hoop, glow, food, eatenAt: -Infinity, index: this.rings.length });
  }

  ready(r, time) {
    return time - r.eatenAt >= this.cfg.regrow;
  }

  nearestReady(p, time) {
    let best = null, bd = Infinity;
    for (const r of this.rings) {
      if (!this.ready(r, time)) continue;
      const d = r.pos.distanceTo(p);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  get tired() {
    return this.enabled && this.energy <= 0;
  }

  get hungry() {
    return this.enabled && this.energy < 0.25;
  }

  // Drain the tank and check whether the sleigh flew through a ring since the
  // last frame. Returns the ring eaten, if any.
  update(dt, pos, throttle, time) {
    if (!this.enabled) return null;
    const c = this.cfg;
    this.energy = clamp(this.energy - ((0.5 + throttle) / (1.05 * c.tank)) * dt, 0, 1);
    let eaten = null;
    if (this.hasPrev) {
      for (const r of this.rings) {
        if (!this.ready(r, time)) continue;
        // Crossed the ring's plane, inside the hoop?
        const sa = _a.subVectors(this.prev, r.pos).dot(r.normal);
        const sb = _b.subVectors(pos, r.pos).dot(r.normal);
        if (sa === sb || Math.sign(sa) === Math.sign(sb)) continue;
        const f = sa / (sa - sb);
        _a.copy(this.prev).lerp(pos, f).sub(r.pos);
        if (_a.length() <= c.radius) {
          r.eatenAt = time;
          this.energy = clamp(this.energy + c.refill, 0, 1);
          eaten = r;
          break;
        }
      }
    }
    this.prev.copy(pos);
    this.hasPrev = true;
    return eaten;
  }

  // Reset the crossing check (after a crash teleports the sleigh).
  jump() {
    this.hasPrev = false;
  }

  animate(time) {
    for (const r of this.rings) {
      const on = !this.enabled || this.ready(r, time);
      // An eaten ring fades to a faint outline and grows back.
      const grow = on ? 1 : clamp((time - r.eatenAt) / this.cfg.regrow, 0, 1);
      r.hoop.material.opacity = on ? 0.9 : 0.12 + 0.2 * grow;
      r.glow.material.opacity = on ? 0.45 + 0.1 * Math.sin(time * 3 + r.index) : 0;
      r.food.visible = on;
      r.food.rotation.y = time * 1.5;
      r.food.position.y = Math.sin(time * 2 + r.index) * 0.6;
    }
  }
}
