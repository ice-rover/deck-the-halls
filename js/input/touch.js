// Touchscreen controls (also work with a mouse):
//   left half  : floating stick, appears where the thumb lands
//                drag down = nose up (flight-sim), sideways = bank
//   right edge : throttle slider
//   FIRE / ASSIST buttons
// All elements live in #touch-controls (see index.html / style.css).

const STICK_RADIUS = 60; // px for full deflection

export class TouchSource {
  constructor(root) {
    this.root = root;
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.throttleAbs = null;
    this.firePressed = false;
    this.assistPressed = false;
    this.pausePressed = false;
    this.fireHeld = false;

    this.zone = root.querySelector('#stick-zone');
    this.base = root.querySelector('#stick-base');
    this.knob = root.querySelector('#stick-knob');
    this.track = root.querySelector('#throttle-track');
    this.fill = root.querySelector('#throttle-fill');
    this.handle = root.querySelector('#throttle-handle');
    this.fireBtn = root.querySelector('#btn-fire');
    this.assistBtn = root.querySelector('#btn-assist');
    this.pauseBtn = document.querySelector('#btn-pause');

    this.#bindStick();
    this.#bindThrottle();
    this.#bindButton(this.fireBtn, () => (this.firePressed = true));
    this.#bindButton(this.assistBtn, () => (this.assistPressed = true));
    this.#bindButton(this.pauseBtn, () => (this.pausePressed = true));
  }

  #bindStick() {
    const s = this.stick;
    this.zone.addEventListener('pointerdown', (e) => {
      if (s.id !== null) return;
      s.id = e.pointerId;
      this.zone.setPointerCapture(e.pointerId);
      const r = this.root.getBoundingClientRect();
      s.ox = e.clientX - r.left;
      s.oy = e.clientY - r.top;
      s.x = s.y = 0;
      this.base.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
      this.base.classList.add('active');
      this.#drawKnob();
      e.preventDefault();
    });
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      const r = this.root.getBoundingClientRect();
      let dx = e.clientX - r.left - s.ox;
      let dy = e.clientY - r.top - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_RADIUS) {
        dx *= STICK_RADIUS / d;
        dy *= STICK_RADIUS / d;
      }
      s.x = dx / STICK_RADIUS;
      s.y = dy / STICK_RADIUS;
      this.#drawKnob();
    });
    const end = (e) => {
      if (e.pointerId !== s.id) return;
      s.id = null;
      s.x = s.y = 0;
      this.base.classList.remove('active');
      this.#drawKnob();
    };
    this.zone.addEventListener('pointerup', end);
    this.zone.addEventListener('pointercancel', end);
    this.zone.addEventListener('lostpointercapture', end);
  }

  #drawKnob() {
    const s = this.stick;
    this.knob.style.transform = `translate(${s.x * STICK_RADIUS}px, ${s.y * STICK_RADIUS}px)`;
  }

  #bindThrottle() {
    let id = null;
    const set = (e) => {
      const r = this.track.getBoundingClientRect();
      this.throttleAbs = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    };
    this.track.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      this.track.setPointerCapture(id);
      set(e);
      e.preventDefault();
    });
    this.track.addEventListener('pointermove', (e) => e.pointerId === id && set(e));
    const end = (e) => {
      if (e.pointerId === id) id = null;
    };
    this.track.addEventListener('pointerup', end);
    this.track.addEventListener('pointercancel', end);
    this.track.addEventListener('lostpointercapture', end);
  }

  #bindButton(el, onPress) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      onPress();
    });
    const up = () => el.classList.remove('pressed');
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  poll(dt, f) {
    const s = this.stick;
    // Mild expo curve for fine control near centre.
    const expo = (v) => Math.sign(v) * (0.35 * Math.abs(v) + 0.65 * v * v);
    f.roll += expo(s.x);
    f.pitch += expo(s.y);
    if (this.throttleAbs != null) {
      f.throttleAbs = this.throttleAbs;
      this.throttleAbs = null;
    }
    if (this.firePressed) f.fire = true;
    if (this.assistPressed) f.assist = true;
    if (this.pausePressed) f.pause = true;
    if (s.id !== null || this.firePressed || this.assistPressed) this.manager.lastDevice = 'touch';
    this.firePressed = this.assistPressed = this.pausePressed = false;
  }

  sync(manager) {
    const pct = `${(manager.throttle * 100).toFixed(0)}%`;
    this.fill.style.height = pct;
    this.handle.style.bottom = pct;
  }

  setAssist(on) {
    this.assistBtn.classList.toggle('on', on);
    this.assistBtn.textContent = on ? 'ASSIST ON' : 'ASSIST OFF';
  }

  setFireReady(locked) {
    this.fireBtn.classList.toggle('locked', locked);
  }
}
