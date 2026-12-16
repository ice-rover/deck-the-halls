// Arcade-sim sleigh flight model.
// Body axes: -z forward, +y up, +x right. Stick back (pitch +) raises the nose,
// roll + banks right, yaw + turns the nose right.

import * as THREE from 'three';
import { clamp } from './util.js';

const G = 9.81;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();

export class Sleigh {
  constructor(cfg) {
    this.cfg = cfg;
    this.drag = cfg.maxThrust / (cfg.topSpeed * cfg.topSpeed);
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.right = new THREE.Vector3(1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);
    this.speed = cfg.startSpeed;
    this.throttle = cfg.startThrottle;
    this.maxThrottle = 1; // lowered while the reindeer are tired
    this.assist = true;
    this.stall = 0;
    this.groundWarning = false;
  }

  reset({ x, y, z, heading = 0 }, speed = this.cfg.startSpeed) {
    this.pos.set(x, y, z);
    this.quat.setFromEuler(_e.set(0, -heading * (Math.PI / 180), 0, 'YXZ'));
    this.speed = speed;
    this.throttle = this.cfg.startThrottle;
    this.stall = 0;
    this.#axes();
    this.vel.copy(this.fwd).multiplyScalar(this.speed);
  }

  #axes() {
    this.fwd.set(0, 0, -1).applyQuaternion(this.quat);
    this.right.set(1, 0, 0).applyQuaternion(this.quat);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
  }

  get bank() {
    return Math.asin(clamp(-this.right.y, -1, 1)); // + = right wing down
  }

  get pitch() {
    return Math.asin(clamp(this.fwd.y, -1, 1)); // + = nose up
  }

  get heading() {
    const h = (Math.atan2(this.fwd.x, -this.fwd.z) * 180) / Math.PI;
    return (h + 360) % 360;
  }

  get verticalSpeed() {
    return this.vel.y;
  }

  // controls: { pitch, roll, yaw } in [-1, 1], throttle in [0, 1]
  // surfaceAt(x, z) → height of whatever is below (ground or roof)
  update(dt, controls, surfaceAt) {
    const c = this.cfg;
    this.#axes();
    this.throttle = clamp(controls.throttle, 0, this.maxThrottle);
    let pitchIn = controls.pitch;
    let rollIn = controls.roll;
    const yawIn = controls.yaw;
    const bank = this.bank;
    const pitch = this.pitch;

    this.groundWarning = false;
    if (this.assist) {
      const a = c.assist;
      // Wings level and nose to the horizon when the stick is centred.
      if (Math.abs(rollIn) < 0.15) rollIn += clamp(-bank * a.levelRoll, -1, 1);
      else if ((bank > a.maxBank && rollIn > 0) || (bank < -a.maxBank && rollIn < 0)) rollIn = 0;
      if (Math.abs(pitchIn) < 0.15) pitchIn += clamp(-pitch * a.levelPitch, -0.6, 0.6);
      else if ((pitch > a.maxPitch && pitchIn > 0) || (pitch < -a.maxPitch && pitchIn < 0)) pitchIn = 0;
    }

    // Terrain/roof look-ahead; with assist this pulls up automatically.
    const t = c.assist.floorLookahead;
    _p.copy(this.pos).addScaledVector(this.vel, t);
    const clearance = Math.min(
      this.pos.y - surfaceAt(this.pos.x, this.pos.z),
      _p.y - surfaceAt(_p.x, _p.z),
    );
    if (clearance < c.assist.floorAgl && this.vel.y < 2) {
      this.groundWarning = true;
      if (this.assist) {
        pitchIn = Math.max(pitchIn, 0.9);
        rollIn = clamp(-bank * 2, -1, 1);
      }
    }

    _e.set(pitchIn * c.pitchRate * dt, -yawIn * c.yawRate * dt, -rollIn * c.rollRate * dt, 'XYZ');
    this.quat.multiply(_q.setFromEuler(_e));

    // Coordinated turn from bank (heading change about world up).
    const turnRate = (G * Math.tan(clamp(this.bank, -1.3, 1.3))) / Math.max(this.speed, 20);
    this.quat.premultiply(_q.setFromAxisAngle(WORLD_UP, -turnRate * dt));

    // Stall: nose drops and the sleigh sinks.
    this.stall = clamp(((c.stallSpeed - this.speed) / c.stallSpeed) * 3, 0, 1);
    if (this.stall > 0) {
      this.#axes();
      // Drop toward ~-70° pitch, faster than full back stick so a stall always breaks.
      const nose = this.pitch + Math.PI / 2.5;
      const rate = this.stall * Math.min(nose, 1) * (c.pitchRate + 0.6);
      this.quat.multiply(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rate * dt));
    }
    this.quat.normalize();
    this.#axes();

    const thrust = this.throttle * c.maxThrust;
    const drag = this.drag * this.speed * this.speed;
    const gravity = -G * this.fwd.y;
    this.speed = clamp(this.speed + (thrust - drag + gravity) * dt, 0, c.neverExceed);

    this.vel.copy(this.fwd).multiplyScalar(this.speed);
    this.vel.y -= this.stall * 15;
    this.pos.addScaledVector(this.vel, dt);
  }
}
