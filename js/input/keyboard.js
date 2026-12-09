// Desktop keys. Flight-sim convention: Up/W = nose down, Down/S = nose up.

export class KeyboardSource {
  constructor(target = window) {
    this.down = new Set();
    this.pressed = new Set();
    target.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  #axis(neg, pos) {
    let v = 0;
    if (neg.some((k) => this.down.has(k))) v -= 1;
    if (pos.some((k) => this.down.has(k))) v += 1;
    return v;
  }

  poll(dt, f) {
    const pitch = this.#axis(['ArrowUp', 'KeyW'], ['ArrowDown', 'KeyS']);
    const roll = this.#axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']);
    const yaw = this.#axis(['KeyQ'], ['KeyE']);
    const thr = this.#axis(['KeyF', 'Minus', 'NumpadSubtract'], ['KeyR', 'Equal', 'NumpadAdd']);
    f.pitch += pitch;
    f.roll += roll;
    f.yaw += yaw;
    f.throttleRate += thr;
    if (this.pressed.has('Space') || this.pressed.has('Enter')) f.fire = true;
    if (this.pressed.has('KeyT')) f.assist = true;
    if (this.pressed.has('KeyP') || this.pressed.has('Escape')) f.pause = true;
    if (pitch || roll || yaw || thr || this.pressed.size) this.manager.lastDevice = 'keyboard';
    this.pressed.clear();
  }
}
