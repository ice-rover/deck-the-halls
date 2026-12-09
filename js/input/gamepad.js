// Gamepad API, "standard" mapping (DS4 over USB/Bluetooth in Chrome/Edge/Firefox).
// Left stick: pitch/roll · right stick X: yaw · R2/L2: throttle up/down
// Cross: fire · Triangle: assist · Options: pause
// Basic default mapping; tune per device later if needed.

import { deadzone } from './manager.js';

const BTN = { cross: 0, triangle: 3, l2: 6, r2: 7, options: 9 };

export class GamepadSource {
  constructor() {
    this.prev = [];
    this.connected = false;
    window.addEventListener('gamepadconnected', () => (this.connected = true));
  }

  #pad() {
    const pads = navigator.getGamepads?.() || [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  poll(dt, f) {
    const p = this.#pad();
    if (!p) return;
    const b = (i) => p.buttons[i] || { pressed: false, value: 0 };
    const edge = (i) => b(i).pressed && !this.prev[i];

    const roll = deadzone(p.axes[0] || 0);
    const pitch = deadzone(p.axes[1] || 0); // stick back = +1 = nose up
    const yaw = deadzone(p.axes[2] || 0);
    const thr = b(BTN.r2).value - b(BTN.l2).value;
    f.roll += roll;
    f.pitch += pitch;
    f.yaw += yaw;
    f.throttleRate += thr;
    if (edge(BTN.cross)) f.fire = true;
    if (edge(BTN.triangle)) f.assist = true;
    if (edge(BTN.options)) f.pause = true;
    if (roll || pitch || yaw || Math.abs(thr) > 0.05 || p.buttons.some((x) => x.pressed)) {
      this.manager.lastDevice = 'gamepad';
    }
    this.prev = p.buttons.map((x) => x.pressed);
  }
}
