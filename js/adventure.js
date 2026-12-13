// Kid mode: "Santa's house visits". The sleigh flies itself to a house and
// lands on the roof. Santa walks to the glowing chimney, which takes him
// inside; he throws presents into the glowing stockings, walks into the fireplace glow to
// get back up, then climbs into the sleigh for the next house.
//
// Phases: fly → roof → inside → back (roof again) → done.

import * as THREE from 'three';
import { mulberry32, pointInRing, clamp } from './util.js';
import { reindeer } from './sleigh.js';
import { makePresentMesh, Effects } from './presents.js';
import { buildInterior } from './interior.js';

const EYE = 1.7;
const EYE_INSIDE = 1.55;
const WALK = 3.4; // m/s
const TURN = 2.0; // rad/s
const RADIUS = 0.3;
const AIM_CONE = 0.5; // rad either side for aim help
const AIM_RANGE = 15;
const FLY_SPEED = 50; // m/s along the autopilot path

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

function orbMesh(radius, color) {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 16),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.6, 24, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  g.add(shell, core);
  // Sparkles orbiting inside.
  const n = 40;
  const p = new Float32Array(n * 3);
  const sp = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)),
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  g.add(sp);
  g.userData = { radius, sparkles: sp, shell };
  return g;
}

function animateOrb(orb, time) {
  const { radius, sparkles, shell } = orb.userData;
  const a = sparkles.geometry.attributes.position.array;
  for (let i = 0; i < a.length / 3; i++) {
    const t = time * (0.6 + (i % 5) * 0.15) + i * 2.4;
    const r = radius * (0.5 + 0.4 * Math.sin(i * 1.7));
    a[i * 3] = Math.cos(t) * r;
    a[i * 3 + 1] = Math.sin(t * 1.3 + i) * radius * 0.7;
    a[i * 3 + 2] = Math.sin(t) * r;
  }
  sparkles.geometry.attributes.position.needsUpdate = true;
  shell.material.opacity = 0.22 + Math.sin(time * 3) * 0.08;
  const s = 1 + Math.sin(time * 2.2) * 0.04;
  orb.scale.setScalar(s);
}

function disposeTree(o) {
  o.traverse((c) => {
    c.geometry?.dispose();
    for (const m of [c.material].flat()) m?.dispose?.();
  });
}

// Parked sleigh: body, runners and (if the roof is big enough) two pairs of reindeer.
function parkedSleigh(withTeam) {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xb3121f, emissive: 0x2a0306 });
  const gold = new THREE.MeshLambertMaterial({ color: 0xd4a537, emissive: 0x3a2a08 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 2.4), red);
  body.position.y = 0.75;
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.3), red);
  back.position.set(0, 1.4, 1.05);
  const sack = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), new THREE.MeshLambertMaterial({ color: 0x8a6a3a }));
  sack.position.set(0, 1.4, 0.55);
  g.add(body, back, sack);
  for (const side of [-0.6, 0.6]) {
    const runner = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.9), gold);
    runner.position.set(side, 0.1, -0.15);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.1), gold);
    tip.position.set(side, 0.3, -1.55);
    g.add(runner, tip);
  }
  if (withTeam) {
    for (let i = 0; i < 2; i++) {
      for (const side of [-1, 1]) {
        const r = reindeer(i === 1 && side === -1);
        r.position.set(side * 0.5, 0.95, -2.8 - i * 1.9);
        g.add(r);
      }
    }
  }
  return g;
}

export class Adventure {
  constructor({ scene, camera, sky, sleighView, input, touch, sfx, getWorld, onHouseDone }) {
    Object.assign(this, { scene, camera, sky, sleighView, input, touch, sfx, getWorld, onHouseDone });
    this.effects = new Effects(scene);
    this.phase = 'idle';
    this.time = 0;
    this.fade = null;
    this.inside = null;
    this.projectiles = [];
    this.thrown = 0;
    this.messages = [];
    // A lantern so the roof isn't too dark around Santa (always present, so
    // switching it on doesn't recompile every material).
    this.lantern = new THREE.PointLight(0xffe2b0, 0, 18, 1.4);
    scene.add(this.lantern);
    this.chimneyOrb = orbMesh(1.5, 0xffd23f);
    this.sleighOrb = orbMesh(2.2, 0x5fe0ff);
    this.exitOrb = orbMesh(0.95, 0xff9a40);
  }

  get activeScene() {
    return this.phase === 'inside' ? this.inside.scene : this.scene;
  }

  // ---------- house selection ----------

  #insideRoof(rec, x, z, margin) {
    const inside = (px, pz) => pointInRing(px, pz, rec.outer) && !rec.holes.some((h) => pointInRing(px, pz, h));
    if (!inside(x, z)) return false;
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      if (!inside(x + Math.cos(ang) * margin, z + Math.sin(ang) * margin)) return false;
    }
    return true;
  }

  // Where the sleigh parks: fits on the roof, about `want` metres from the chimney,
  // with a clear approach from behind.
  #planRoof(target, want) {
    const rec = target.building;
    const { surfaceAt } = this.getWorld();
    const top = rec.top;
    const cx = target.base.x, cz = target.base.z;
    let best = null;
    for (const team of [true, false]) {
      const front = team ? 5.0 : 1.7;
      const step = Math.max(0.8, Math.sqrt(rec.area) / 14);
      for (let x = rec.minX; x <= rec.maxX; x += step) {
        for (let z = rec.minZ; z <= rec.maxZ; z += step) {
          if (Math.hypot(x - cx, z - cz) < 3.5) continue;
          if (!this.#insideRoof(rec, x, z, 1.0)) continue;
          for (let k = 0; k < 12; k++) {
            const h = (k * Math.PI) / 6;
            const fx = Math.sin(h), fz = -Math.cos(h);
            const rx = -fz, rz = fx;
            let fits = true;
            for (const [a, b] of [[-1.2, -1.6], [1.2, -1.6], [-1.2, front], [1.2, front], [0, front / 2]]) {
              const px = x + rx * a + fx * b, pz = z + rz * a + fz * b;
              if (!this.#insideRoof(rec, px, pz, 0.2) || Math.hypot(px - cx, pz - cz) < 1.6) {
                fits = false;
                break;
              }
            }
            if (!fits) continue;
            // Approach from behind: how much sticks up above the roof along 200 m.
            let block = 0;
            for (let d = 30; d <= 200; d += 34) block = Math.max(block, surfaceAt(x - fx * d, z - fz * d) - top - d * 0.15);
            const score = Math.abs(Math.hypot(x - cx, z - cz) - want) + Math.max(0, block) * 0.5;
            if (!best || score < best.score) best = { x, z, heading: h, team, score, top };
          }
        }
      }
      if (best) break;
    }
    return best;
  }

  pickHouse(house, from) {
    const { targets } = this.getWorld();
    const rng = mulberry32(500 + house * 97);
    const all = targets.list
      .filter((t) => {
        const r = t.building;
        return r.area > 140 && r.area < 1400 && r.top - r.ground < 32;
      })
      .map((t) => ({ t, d: Math.hypot(t.pos.x - from.x, t.pos.z - from.z) }));
    let near = all.filter((c) => c.d > 250 && c.d < 1200);
    if (near.length < 6) near = all.filter((c) => c.d > 60); // small town or edge of the map
    near.sort((a, b) => a.t.clutterRank - b.t.clutterRank || a.d - b.d);
    // Easier, open roofs first; pick among a few so houses vary.
    const pool = near.slice(0, Math.max(6, Math.floor(near.length * 0.4)));
    const want = Math.min(4 + house * 1.5, 16);
    for (let tries = 0; tries < 12 && pool.length; tries++) {
      const i = Math.floor(rng() * pool.length);
      const t = pool.splice(i, 1)[0].t;
      const park = this.#planRoof(t, want);
      if (park) return { target: t, park };
    }
    // Last resort: the nearest roof the sleigh fits on.
    for (const { t } of near.sort((a, b) => a.d - b.d).slice(0, 40)) {
      const park = this.#planRoof(t, want);
      if (park) return { target: t, park };
    }
    return null;
  }

  // ---------- phases ----------

  // from: { x, y, z, heading } (degrees) — the town's start or the last roof.
  start(house, from, { fromRoof = false } = {}) {
    this.house = house;
    this.clearHouse();
    const pick = this.pickHouse(house, from);
    if (!pick) throw new Error('No house with a roof the sleigh fits on');
    this.target = pick.target;
    this.park = pick.park;
    this.getWorld().targets.reset([this.target]);
    this.#buildFlight(from, fromRoof);
    this.phase = 'fly';
    this.fast = false;
    this.camera.near = 0.3;
    this.camera.updateProjectionMatrix();
    this.sleighView.group.visible = true;
    this.lantern.intensity = 0;
    this.say(`Flying to house ${house}…`, 'Hold on to your hat!');
  }

  clearHouse() {
    if (this.parked) {
      this.scene.remove(this.parked);
      disposeTree(this.parked);
      this.parked = null;
    }
    this.scene.remove(this.chimneyOrb, this.sleighOrb);
    this.#leaveInside();
    this.fade = null;
  }

  #buildFlight(from, fromRoof) {
    const { surfaceAt } = this.getWorld();
    const p = this.park;
    const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
    const hd = (from.heading * Math.PI) / 180;
    const P0 = new THREE.Vector3(from.x, from.y, from.z);
    const P1 = P0.clone().add(new THREE.Vector3(Math.sin(hd), 0, -Math.cos(hd)).multiplyScalar(fromRoof ? 50 : 120));
    P1.y += fromRoof ? 30 : 0;
    const land = new THREE.Vector3(p.x, p.top + 9, p.z);
    const PA = new THREE.Vector3(p.x - fx * 230, 0, p.z - fz * 230);
    const PB = new THREE.Vector3(p.x - fx * 70, p.top + 22, p.z - fz * 70);
    // Cruise above everything between the take-off and the approach.
    let cruise = 0;
    for (let k = 0; k <= 40; k++) {
      const x = P1.x + (PA.x - P1.x) * (k / 40), z = P1.z + (PA.z - P1.z) * (k / 40);
      for (const s of [-50, 0, 50]) cruise = Math.max(cruise, surfaceAt(x + s, z), surfaceAt(x, z + s));
    }
    cruise += 70;
    let approach = p.top + 40;
    for (let d = 70; d <= 230; d += 20) approach = Math.max(approach, surfaceAt(p.x - fx * d, p.z - fz * d) + 30);
    P1.y = Math.max(P1.y, Math.min(cruise, P0.y + 60));
    PA.y = Math.max(approach, Math.min(cruise, approach + 40));
    const mid = P1.clone().lerp(PA, 0.5);
    mid.y = cruise;
    this.curve = new THREE.CatmullRomCurve3([P0, P1, mid, PA, PB, land], false, 'centripetal');
    this.flyLen = this.curve.getLength();
    this.flyT = 0;
    this.lastHeading = null;
  }

  #land() {
    const p = this.park;
    this.parked = parkedSleigh(p.team);
    this.parked.position.set(p.x, p.top, p.z);
    this.parked.rotation.y = -p.heading;
    this.scene.add(this.parked);
    this.sleighView.group.visible = false;
    const t = this.target;
    this.chimneyOrb.position.set(t.base.x, t.base.y + 1.4, t.base.z);
    this.scene.add(this.chimneyOrb);
    // Santa steps out on the sleigh's right.
    const rx = Math.cos(p.heading), rz = Math.sin(p.heading);
    this.#placeOnRoof(p.x + rx * 1.7, p.z + rz * 1.7, t.base.x, t.base.z);
    this.phase = 'roof';
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    this.lantern.intensity = 2.2;
    this.say('Find the glowing chimney!', 'Walk into it to go down');
  }

  // Put Santa at (x, z) (or the nearest free spot) facing (lx, lz).
  #placeOnRoof(x, z, lx, lz) {
    const rec = this.target.building;
    let px = x, pz = z;
    if (!this.#roofFree(px, pz)) {
      search: for (let r = 0.5; r < 12; r += 0.5) {
        for (let a = 0; a < 16; a++) {
          const qx = x + Math.cos((a * Math.PI) / 8) * r, qz = z + Math.sin((a * Math.PI) / 8) * r;
          if (this.#roofFree(qx, qz)) {
            px = qx;
            pz = qz;
            break search;
          }
        }
      }
    }
    this.pos = new THREE.Vector3(px, rec.top + EYE, pz);
    this.yaw = Math.atan2(-(lx - px), -(lz - pz));
    this.pitch = -0.12;
  }

  #roofFree(x, z) {
    const rec = this.target.building;
    if (!this.#insideRoof(rec, x, z, 0.45)) return false;
    const t = this.target.base;
    if (Math.abs(x - t.x) < 0.7 + RADIUS && Math.abs(z - t.z) < 0.7 + RADIUS) return false;
    if (this.parked && Math.hypot(x - this.park.x, z - this.park.z) < 1.5) return false;
    return true;
  }

  #enterInside() {
    this.inside = buildInterior(this.house);
    this.insideFx = new Effects(this.inside.scene);
    this.exitOrb.position.copy(this.inside.exitPos);
    this.exitOrb.visible = false;
    this.inside.scene.add(this.exitOrb);
    const s = this.inside.spawn;
    this.pos = new THREE.Vector3(s.x, EYE_INSIDE, s.z);
    this.yaw = s.yaw;
    this.pitch = 0;
    this.phase = 'inside';
    this.lantern.intensity = 0;
    const n = this.inside.targets.length;
    this.say(`Fill the ${n} glowing stockings!`, 'Aim at a stocking and press THROW');
  }

  #leaveInside() {
    if (!this.inside) return;
    for (const p of this.projectiles) this.inside.scene.remove(p.mesh);
    this.projectiles.length = 0;
    this.inside.scene.remove(this.exitOrb);
    this.inside.dispose();
    this.inside = null;
  }

  #backOnRoof() {
    this.#leaveInside();
    this.scene.remove(this.chimneyOrb);
    this.getWorld().targets.setState(this.target, 'delivered');
    this.sleighOrb.position.set(this.park.x, this.park.top + 1.2, this.park.z);
    this.scene.add(this.sleighOrb);
    const t = this.target.base;
    const dx = this.park.x - t.x, dz = this.park.z - t.z, d = Math.hypot(dx, dz) || 1;
    this.#placeOnRoof(t.x + (dx / d) * 1.9, t.z + (dz / d) * 1.9, this.park.x, this.park.z);
    this.phase = 'back';
    this.lantern.intensity = 2.2;
    this.say('Back to the sleigh!', 'Walk into the blue glow');
  }

  #finish() {
    this.phase = 'done';
    this.scene.remove(this.sleighOrb);
    this.onHouseDone?.({ house: this.house, thrown: this.thrown, targets: this.targetCount });
  }

  // The next house starts from this roof.
  takeoffPoint() {
    const p = this.park;
    return { x: p.x, y: p.top + 3, z: p.z, heading: (p.heading * 180) / Math.PI };
  }

  // Fade to gold, run fn at the darkest moment, fade back.
  #transition(fn) {
    if (this.fade) return;
    this.fade = { t: 0, dur: 1.0, fn, done: false };
  }

  say(text, sub = '') {
    this.message = { text, sub, t: 0 };
  }

  // ---------- per frame ----------

  update(dt, time) {
    this.time = time;
    if (this.fade) {
      this.fade.t += dt;
      if (!this.fade.done && this.fade.t >= this.fade.dur / 2) {
        this.fade.done = true;
        this.fade.fn();
      }
      if (this.fade.t >= this.fade.dur) this.fade = null;
    }
    if (this.message) this.message.t += dt;
    const fire = this.input.actions.fire;

    if (this.phase === 'fly') this.#fly(dt, fire);
    else if (this.phase === 'roof' || this.phase === 'back') this.#walkRoof(dt);
    else if (this.phase === 'inside') this.#walkInside(dt, fire);

    animateOrb(this.chimneyOrb, time);
    animateOrb(this.sleighOrb, time);
    animateOrb(this.exitOrb, time);
    this.effects.update(dt);
    this.insideFx?.update(dt);
    this.inside?.update(time);
    if (this.parked) {
      for (const r of this.parked.children) {
        if (!r.userData.legs) continue;
        r.position.y = 0.95 + Math.max(0, Math.sin(time * 1.5 + r.position.z)) * 0.03;
      }
    }
    if (this.phase !== 'fly' && this.pos) {
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.lantern.position.set(this.pos.x, this.pos.y + 1.5, this.pos.z);
    }
  }

  #fly(dt, fire) {
    if (fire && !this.fast) {
      this.fast = true;
      this.sfx?.jingle();
      this.say('Faster, reindeer!');
    }
    const speed = FLY_SPEED * (this.fast ? 2.2 : 1);
    this.flyT = Math.min(1, this.flyT + (speed * dt) / this.flyLen);
    // Ease in from the start and out onto the roof.
    const t = this.flyT;
    const uu = t * t * (3 - 2 * t);
    const pos = this.curve.getPointAt(uu);
    const ahead = this.curve.getPointAt(Math.min(1, uu + 0.015));
    const dir = _v.subVectors(ahead, pos);
    if (dir.lengthSq() < 1e-6) dir.set(Math.sin(this.park.heading), 0, -Math.cos(this.park.heading));
    this.camera.position.copy(pos);
    // Look along the path, banked into turns.
    const heading = Math.atan2(dir.x, -dir.z);
    let turn = 0;
    if (this.lastHeading != null) {
      let dh = heading - this.lastHeading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      turn = dt > 0 ? dh / dt : 0;
    }
    this.lastHeading = heading;
    this.bank = (this.bank || 0) + (clamp(turn * 0.8, -0.5, 0.5) - (this.bank || 0)) * Math.min(1, dt * 3);
    this.camera.up.copy(UP);
    this.camera.lookAt(ahead.x, ahead.y - 0.15 * dir.length(), ahead.z);
    this.camera.quaternion.multiply(_q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -this.bank));
    this.flySpeed = speed;
    this.lantern.intensity = 0;
    if (this.flyT > 0.97) this.#transition(() => this.#land());
  }

  #move(dt, canStand) {
    const raw = this.input.raw;
    this.yaw -= raw.turn * TURN * dt;
    const f = raw.forward, s = raw.strafe;
    if (!f && !s) return;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const dx = (fx * f + rx * s) * WALK * dt, dz = (fz * f + rz * s) * WALK * dt;
    // Slide along walls: try both axes, then each alone.
    if (canStand(this.pos.x + dx, this.pos.z + dz)) {
      this.pos.x += dx;
      this.pos.z += dz;
    } else if (canStand(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
    else if (canStand(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
  }

  #walkRoof(dt) {
    if (this.fade) return;
    this.#move(dt, (x, z) => this.#roofFree(x, z));
    const orb = this.phase === 'roof' ? this.chimneyOrb : this.sleighOrb;
    const reach = this.phase === 'roof' ? 1.5 : 2.4;
    if (Math.hypot(this.pos.x - orb.position.x, this.pos.z - orb.position.z) < reach) {
      if (this.phase === 'roof') this.#transition(() => this.#enterInside());
      else this.#transition(() => this.#finish());
    }
  }

  // Target the aim helper would send a present to, or null.
  aimTarget() {
    if (this.phase !== 'inside' || !this.inside) return null;
    let best = null, bestA = AIM_CONE;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const t of this.inside.targets) {
      if (t.hit) continue;
      const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > AIM_RANGE || d < 0.3) continue;
      const a = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
      if (a < bestA && this.inside.lineClear(this.pos.x, this.pos.z, t.pos.x - (dx / d) * 0.3, t.pos.z - (dz / d) * 0.3)) {
        bestA = a;
        best = t;
      }
    }
    return best;
  }

  #walkInside(dt, fire) {
    const ins = this.inside;
    if (!this.fade) this.#move(dt, (x, z) => !ins.blocked(x, z, RADIUS));
    const aim = this.aimTarget();
    this.aim = aim;
    this.touch.setFireReady(!!aim);
    if (fire && this.projectiles.length < 4) this.#throw(aim);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt;
      let done = false;
      if (p.target) {
        const u = Math.min(1, p.t / p.dur);
        const a = p.from, c = p.ctrl, b = p.target.pos;
        p.mesh.position.set(
          (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * c.x + u * u * b.x,
          (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * c.y + u * u * b.y,
          (1 - u) * (1 - u) * a.z + 2 * (1 - u) * u * c.z + u * u * b.z,
        );
        if (u >= 1) {
          this.#hit(p.target);
          done = true;
        }
      } else {
        p.vel.y -= 9.8 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        const q = p.mesh.position;
        const t = ins.targets.find((x) => !x.hit && x.pos.distanceTo(q) < 0.55);
        if (t) {
          this.#hit(t);
          done = true;
        } else if (q.y < 0.12 || q.y > 2.9 || ins.blocked(q.x, q.z, 0.05) || p.t > 3) {
          this.insideFx.burst(q, { color: 0xffffff, count: 20, speed: 2, life: 0.6, size: 0.12, gravity: -2 });
          done = true;
        }
      }
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 4;
      if (done) {
        ins.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    const left = ins.targets.filter((t) => !t.hit).length;
    if (left === 0 && !this.exitOrb.visible) {
      this.exitOrb.visible = true;
      this.say('All the stockings are full!', 'Find the glowing fireplace');
    }
    if (this.exitOrb.visible && !this.fade && Math.hypot(this.pos.x - ins.exitPos.x, this.pos.z - ins.exitPos.z) < 1.2) {
      this.#transition(() => this.#backOnRoof());
    }
  }

  #throw(target) {
    const ins = this.inside;
    const mesh = makePresentMesh(this.thrown);
    mesh.scale.setScalar(0.32);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const from = new THREE.Vector3(this.pos.x + fx * 0.5, this.pos.y - 0.3, this.pos.z + fz * 0.5);
    mesh.position.copy(from);
    ins.scene.add(mesh);
    this.thrown++;
    this.sfx?.jingle();
    if (target) {
      const d = from.distanceTo(target.pos);
      const ctrl = from.clone().lerp(target.pos, 0.5);
      ctrl.y += 0.4 + d * 0.06;
      target.claimed = true;
      this.projectiles.push({ mesh, target, from, ctrl, t: 0, dur: 0.25 + d / 11 });
    } else {
      this.projectiles.push({ mesh, vel: new THREE.Vector3(fx * 9, 2.2, fz * 9), t: 0 });
    }
  }

  #hit(t) {
    if (t.hit) return;
    t.hit = true;
    t.fill?.();
    this.sfx?.hoHoHo();
    // A wrapped present peeks out of the top of the stocking.
    const gift = makePresentMesh(this.thrown + 3);
    gift.scale.setScalar(0.24);
    gift.position.copy(t.giftPos ?? t.pos);
    gift.rotation.set(0.2, 0.5, 0.15);
    t.gift = gift;
    this.inside.scene.add(gift);
    this.insideFx.burst(t.pos, { color: 0xffd75e, count: 60, speed: 3, life: 1.1, size: 0.12, gravity: -2 });
    this.insideFx.burst(t.pos, { color: 0x3dff8a, count: 30, speed: 2, life: 1.1, size: 0.1, gravity: -2 });
    const left = this.inside.targets.filter((x) => !x.hit).length;
    if (left > 0) this.say(left === 1 ? 'One more stocking!' : `${left} stockings to go!`);
  }

  get targetCount() {
    return this.inside?.targets.length ?? this.lastTargetCount ?? 0;
  }

  // What the kid HUD shows.
  hudState() {
    const s = {
      phase: this.phase, house: this.house, message: this.message,
      fade: this.fade ? Math.sin((Math.PI * this.fade.t) / this.fade.dur) : 0,
      arrow: null, aim: !!this.aim && this.phase === 'inside',
    };
    if (this.phase === 'inside' && this.inside) {
      const ts = this.inside.targets;
      this.lastTargetCount = ts.length;
      s.hits = ts.filter((t) => t.hit).length;
      s.total = ts.length;
      let goal = null;
      if (s.hits === s.total) goal = this.inside.exitPos;
      else if (!this.aim) {
        let bd = Infinity;
        for (const t of ts) {
          if (t.hit) continue;
          const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
          if (d < bd) (bd = d, (goal = t.pos));
        }
      }
      if (goal) s.arrow = this.#relAngle(this.inside.waypoint(this.pos.x, this.pos.z, goal));
    } else if (this.phase === 'roof') {
      s.arrow = this.#relAngle(this.chimneyOrb.position);
    } else if (this.phase === 'back') {
      s.arrow = this.#relAngle(this.sleighOrb.position);
    }
    return s;
  }

  // Angle from straight ahead to a point, clockwise, in radians.
  #relAngle(p) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    return Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
  }

  // Debug / test helpers.
  skipFlight() {
    if (this.phase === 'fly') this.#land();
  }
}
