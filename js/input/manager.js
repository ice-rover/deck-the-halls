// Device-independent input. Each source implements poll(dt, frame) and writes
// into the shared frame; the manager combines them into flight controls.
//
// frame fields a source may set:
//   pitch, roll, yaw     : add, [-1, 1] (pitch + = nose up, roll + = bank right)
//   throttleRate         : add, [-1, 1] per second-ish (keys, triggers)
//   throttleAbs          : set, [0, 1] or null (touch slider)
//   fire, assist, pause  : set true on the frame the action is pressed
//
// To add a device (e.g. a DS4 with custom mapping), write a class with
// poll(dt, frame) and pass it to addSource().

import { clamp } from '../util.js';

export class InputManager {
  constructor({ throttle = 0.55, invertPitch = false } = {}) {
    this.sources = [];
    this.throttle = throttle;
    this.invertPitch = invertPitch;
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle };
    // Uninverted stick/keys, for walking (stick up / W = +forward).
    this.raw = { forward: 0, turn: 0, strafe: 0 };
    this.actions = { fire: false, assist: false, pause: false };
    this.lastDevice = 'none';
  }

  addSource(src) {
    this.sources.push(src);
    src.manager = this;
    return src;
  }

  setThrottle(v) {
    this.throttle = clamp(v, 0, 1);
  }

  update(dt) {
    const f = {
      pitch: 0, roll: 0, yaw: 0, throttleRate: 0, throttleAbs: null,
      fire: false, assist: false, pause: false,
    };
    for (const s of this.sources) s.poll(dt, f);

    if (f.throttleAbs != null) this.throttle = clamp(f.throttleAbs, 0, 1);
    this.throttle = clamp(this.throttle + f.throttleRate * dt * 0.5, 0, 1);

    const sign = this.invertPitch ? -1 : 1;
    this.controls.pitch = clamp(f.pitch * sign, -1, 1);
    this.controls.roll = clamp(f.roll, -1, 1);
    this.controls.yaw = clamp(f.yaw, -1, 1);
    this.controls.throttle = this.throttle;
    this.raw.forward = clamp(-f.pitch, -1, 1);
    this.raw.turn = clamp(f.roll, -1, 1);
    this.raw.strafe = clamp(f.yaw, -1, 1);
    this.actions.fire = f.fire;
    this.actions.assist = f.assist;
    this.actions.pause = f.pause;
    for (const s of this.sources) s.sync?.(this);
    return this.controls;
  }
}

export function deadzone(v, dz = 0.12) {
  if (Math.abs(v) < dz) return 0;
  return Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz));
}
