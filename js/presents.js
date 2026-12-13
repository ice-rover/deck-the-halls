// Presents: guided arcs to a locked chimney, or a free fall when fired with no lock.

import * as THREE from 'three';
import { clamp } from './util.js';

const WRAP_COLORS = [0xd62828, 0x2a9d4b, 0x2b6cd6, 0xf2c14e, 0x9b5de5, 0xffffff];
const RIBBON_COLORS = [0xffd700, 0xffffff, 0xd62828, 0x2a9d4b];
const G = 9.81;

export function makePresentMesh(i) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(
    PresentSystem.boxGeo,
    new THREE.MeshLambertMaterial({ color: WRAP_COLORS[i % WRAP_COLORS.length], emissive: 0x222222 }),
  );
  const ribbonMat = new THREE.MeshBasicMaterial({ color: RIBBON_COLORS[(i * 7) % RIBBON_COLORS.length] });
  const r1 = new THREE.Mesh(PresentSystem.ribbonGeo, ribbonMat);
  const r2 = r1.clone();
  r2.rotation.y = Math.PI / 2;
  g.add(box, r1, r2);
  return g;
}

export class PresentSystem {
  static boxGeo = new THREE.BoxGeometry(0.9, 0.9, 0.9);
  static ribbonGeo = new THREE.BoxGeometry(0.95, 0.95, 0.18);

  constructor(scene, { onHit, onMiss, surfaceAt }) {
    this.scene = scene;
    this.onHit = onHit;
    this.onMiss = onMiss;
    this.surfaceAt = surfaceAt;
    this.active = [];
    this.count = 0;
  }

  get inFlight() {
    return this.active.length;
  }

  // Guided delivery: quadratic Bézier from the sleigh to the chimney mouth,
  // bowed by the sleigh's velocity so it leaves "with" the sleigh.
  fireAt(from, vel, target) {
    const p0 = from.clone().add(new THREE.Vector3(0, -1.5, 0));
    const p2 = target.pos.clone();
    const dist = p0.distanceTo(p2);
    const dur = clamp(dist / 110, 0.6, 4);
    const p1 = p0.clone().lerp(p2, 0.5);
    p1.y = Math.max(p1.y, p2.y) + dist * 0.12;
    p1.addScaledVector(vel, dur * 0.25);
    this.#spawn({ kind: 'guided', p0, p1, p2, dur, t: 0, target });
  }

  // No lock: the present just falls with the sleigh's momentum.
  drop(from, vel) {
    this.#spawn({
      kind: 'free',
      pos: from.clone().add(new THREE.Vector3(0, -1.5, 0)),
      vel: vel.clone().multiplyScalar(0.9).add(new THREE.Vector3(0, -4, 0)),
      t: 0,
    });
  }

  #spawn(p) {
    p.mesh = makePresentMesh(this.count++);
    p.spin = new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    this.scene.add(p.mesh);
    this.active.push(p);
  }

  update(dt) {
    const tmp = new THREE.Vector3();
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.t += dt;
      let done = false;
      if (p.kind === 'guided') {
        const u = Math.min(1, p.t / p.dur);
        const a = 1 - u;
        tmp.set(0, 0, 0)
          .addScaledVector(p.p0, a * a)
          .addScaledVector(p.p1, 2 * a * u)
          .addScaledVector(p.p2, u * u);
        p.mesh.position.copy(tmp);
        if (u >= 1) {
          this.onHit(p.target, p);
          done = true;
        }
      } else {
        p.vel.y -= G * dt;
        p.vel.multiplyScalar(1 - 0.15 * dt);
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);
        if (p.pos.y <= this.surfaceAt(p.pos.x, p.pos.z) || p.t > 20) {
          this.onMiss(p);
          done = true;
        }
      }
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      if (done) {
        this.scene.remove(p.mesh);
        p.mesh.traverse((o) => o.material?.dispose?.());
        this.active.splice(i, 1);
      }
    }
  }

  clear() {
    for (const p of this.active) this.scene.remove(p.mesh);
    this.active.length = 0;
  }
}

// Short-lived particle bursts (sparkles on delivery, puffs on a miss).
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.bursts = [];
  }

  burst(pos, { color = 0xffd75e, count = 70, speed = 9, life = 1.3, size = 1.4, gravity = -3 } = {}) {
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    const v = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      p.set([pos.x, pos.y, pos.z], i * 3);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize();
      dir.multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      v.set([dir.x, dir.y, dir.z], i * 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const mat = new THREE.PointsMaterial({
      color, size, transparent: true, opacity: 1, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.bursts.push({ pts, v, t: 0, life, gravity });
  }

  update(dt) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.t += dt;
      const attr = b.pts.geometry.attributes.position;
      const a = attr.array;
      for (let k = 0; k < a.length; k += 3) {
        b.v[k + 1] += b.gravity * dt;
        a[k] += b.v[k] * dt;
        a[k + 1] += b.v[k + 1] * dt;
        a[k + 2] += b.v[k + 2] * dt;
      }
      attr.needsUpdate = true;
      b.pts.material.opacity = Math.max(0, 1 - b.t / b.life);
      if (b.t >= b.life) {
        this.scene.remove(b.pts);
        b.pts.geometry.dispose();
        b.pts.material.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }
}
