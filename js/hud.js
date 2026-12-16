// Canvas-drawn HUD: heading tape, pitch ladder, speed/altitude boxes, reticle,
// target markers and lock box, off-screen target arrow, score and messages.

import * as THREE from 'three';
import { formatDistance, clamp } from './util.js';

const HUD = '#7dffb2';
const HUD_DIM = 'rgba(125,255,178,0.55)';
const WARN = '#ff5a4f';
const GOLD = '#ffc93c';
const FEED = '#ff9a3c'; // carrot orange: reindeer food rings and energy
const DEG = 180 / Math.PI;
const MARKER_RANGE = 1500;
const MARKER_MAX = 30;
const _v = new THREE.Vector3();

export class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.messages = [];
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scale = clamp(Math.min(this.w, this.h) / 420, 0.75, 1.4);
    this.measure();
  }

  // Corner text is placed beside the real DOM buttons, which already include the
  // safe-area insets (notch / rounded corners) that the canvas knows nothing about.
  measure() {
    const pause = document.querySelector('#btn-pause')?.getBoundingClientRect();
    const assist = document.querySelector('#btn-assist')?.getBoundingClientRect();
    const pad = 14;
    this.layout = {
      left: pause && pause.width ? pause.right + 12 : 72,
      top: pause && pause.height ? pause.top : pad,
      right: assist && assist.width ? assist.right : this.w - pad,
    };
  }

  flash(text, { color = HUD, time = 1.8, size = 1 } = {}) {
    this.messages.push({ text, color, time, life: time, size });
    if (this.messages.length > 4) this.messages.shift();
  }

  // Project a world point; returns {x, y, front} in CSS pixels.
  project(camera, p) {
    _v.copy(p).applyMatrix4(camera.matrixWorldInverse);
    const front = _v.z < 0;
    _v.applyMatrix4(camera.projectionMatrix);
    return { x: (_v.x * 0.5 + 0.5) * this.w, y: (-_v.y * 0.5 + 0.5) * this.h, front };
  }

  draw(s, dt) {
    const { ctx, w, h } = this;
    const k = this.scale;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1.5;
    ctx.font = `${Math.round(13 * k)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;

    const cx = w / 2;
    const cy = h / 2;
    const focal = (h / 2) / Math.tan(((s.camera.fov / 2) * Math.PI) / 180);

    this.#ladder(cx, cy, focal, s.sleigh.pitch, s.sleigh.bank, k);
    this.#headingTape(cx, 34 * k, s.sleigh.heading, k);
    this.#readouts(cx, cy, s, k);
    this.#targets(s, k);
    if (s.feed) this.#feed(s, k);
    this.#reticle(cx, cy, s.lock, k);
    this.#status(s, k);
    this.#messages(dt, cx, h * 0.3, k);
  }

  #ladder(cx, cy, focal, pitch, bank, k) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-bank);
    ctx.strokeStyle = HUD_DIM;
    ctx.fillStyle = HUD_DIM;
    ctx.textAlign = 'left';
    const pd = pitch * DEG;
    for (let a = -80; a <= 80; a += 10) {
      if (Math.abs(a - pd) > 30) continue;
      const y = focal * Math.tan(((pd - a) * Math.PI) / 180);
      const half = a === 0 ? 170 * k : 60 * k;
      const gap = 40 * k;
      ctx.setLineDash(a < 0 ? [6, 5] : []);
      ctx.beginPath();
      ctx.moveTo(-half, y);
      ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y);
      ctx.lineTo(half, y);
      ctx.stroke();
      if (a !== 0) ctx.fillText(String(a), half + 6, y);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  #headingTape(cx, y, heading, k) {
    const ctx = this.ctx;
    const ppd = 5 * k; // pixels per degree
    const span = 40;
    ctx.strokeStyle = HUD;
    ctx.fillStyle = HUD;
    ctx.textAlign = 'center';
    const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
    for (let d = Math.ceil((heading - span) / 5) * 5; d <= heading + span; d += 5) {
      const x = cx + (d - heading) * ppd;
      const dd = ((d % 360) + 360) % 360;
      const major = dd % 30 === 0;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + (major ? 10 : 5) * k);
      ctx.stroke();
      if (major) ctx.fillText(names[dd] ?? String(dd / 10).padStart(2, '0'), x, y + 20 * k);
    }
    ctx.strokeRect(cx - 22 * k, y - 22 * k, 44 * k, 18 * k);
    ctx.fillText(String(Math.round(heading) % 360).padStart(3, '0'), cx, y - 13 * k);
  }

  #readouts(cx, cy, s, k) {
    const ctx = this.ctx;
    const off = Math.min(this.w * 0.3, 240 * k);
    const bw = 70 * k;
    const bh = 26 * k;
    const sl = s.sleigh;
    ctx.strokeStyle = HUD;
    ctx.fillStyle = HUD;
    ctx.textAlign = 'center';

    // Speed (left)
    ctx.strokeRect(cx - off - bw, cy - bh / 2, bw, bh);
    ctx.fillText(String(Math.round(sl.speed * 3.6)), cx - off - bw / 2, cy);
    ctx.fillStyle = HUD_DIM;
    ctx.fillText('KM/H', cx - off - bw / 2, cy + bh);
    ctx.fillText(`THR ${Math.round(sl.throttle * 100)}%`, cx - off - bw / 2, cy + bh * 1.8);

    // Altitude (right): MSL big, AGL below
    ctx.fillStyle = HUD;
    ctx.strokeRect(cx + off, cy - bh / 2, bw, bh);
    ctx.fillText(String(Math.round(sl.pos.y)), cx + off + bw / 2, cy);
    ctx.fillStyle = HUD_DIM;
    ctx.fillText('ALT M', cx + off + bw / 2, cy + bh);
    ctx.fillText(`AGL ${Math.round(s.agl)}`, cx + off + bw / 2, cy + bh * 1.8);
    const vs = sl.verticalSpeed;
    ctx.fillText(`${vs >= 0 ? '▲' : '▼'}${Math.abs(vs).toFixed(0)} m/s`, cx + off + bw / 2, cy - bh);
  }

  #targets(s, k) {
    const ctx = this.ctx;
    const { camera, targets, lock, sleigh } = s;
    const pos = sleigh.pos;

    // Diamonds over the nearest open chimneys.
    ctx.lineWidth = 1.5;
    const near = [];
    for (const t of targets.list) {
      if (t.state === 'delivered' || t.state === 'off' || t === lock.target) continue;
      const d = t.pos.distanceTo(pos);
      if (d <= MARKER_RANGE) near.push([d, t]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, t] of near.slice(0, MARKER_MAX)) {
      const p = this.project(camera, t.pos);
      if (!p.front || p.x < 0 || p.x > this.w || p.y < 0 || p.y > this.h) continue;
      const r = (t.state === 'pending' ? 4 : 6) * k;
      ctx.globalAlpha = clamp(1.2 - d / MARKER_RANGE, 0.3, 1);
      ctx.strokeStyle = t.state === 'pending' ? '#ffffff' : GOLD;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Acquiring box shrinks onto the candidate.
    if (lock.candidate && !lock.locked) {
      const p = this.project(camera, lock.candidate.pos);
      if (p.front) {
        const r = (40 - 26 * lock.progress) * k;
        ctx.strokeStyle = GOLD;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
        ctx.setLineDash([]);
      }
    }

    // Close drops: a chimney in the sights but the sleigh is too high to lock it.
    if (lock.tooHigh && !lock.locked && !lock.candidate) {
      const p = this.project(camera, lock.tooHigh.pos);
      if (p.front) {
        ctx.save();
        const r = 14 * k;
        ctx.strokeStyle = WARN;
        ctx.fillStyle = WARN;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 4]);
        ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
        ctx.setLineDash([]);
        ctx.textAlign = 'center';
        ctx.font = `bold ${Math.round(13 * k)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.fillText(`TOO HIGH ▼${Math.ceil(lock.tooHighBy)} m`, p.x, p.y + r + 16 * k);
        ctx.restore();
      }
    }

    // Lock brackets + info.
    if (lock.locked && lock.target) {
      const t = lock.target;
      const p = this.project(camera, t.pos);
      if (p.front) {
        const r = 16 * k;
        const c = 6 * k;
        ctx.strokeStyle = WARN;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ctx.moveTo(p.x + sx * r, p.y + sy * (r - c));
          ctx.lineTo(p.x + sx * r, p.y + sy * r);
          ctx.lineTo(p.x + sx * (r - c), p.y + sy * r);
        }
        ctx.stroke();
        ctx.lineWidth = 1.5;
        ctx.fillStyle = WARN;
        ctx.textAlign = 'center';
        ctx.fillText('LOCK', p.x, p.y - r - 10 * k);
        ctx.fillStyle = HUD;
        ctx.fillText(formatDistance(t.pos.distanceTo(pos)), p.x, p.y + r + 10 * k);
        ctx.fillStyle = HUD_DIM;
        ctx.fillText(t.label, p.x, p.y + r + 26 * k);
      }
    }

    // Arrow toward the nearest open chimney when it is off-screen.
    const n = s.nearest;
    if (n) {
      const p = this.project(camera, n.pos);
      const onScreen = p.front && p.x > 0 && p.x < this.w && p.y > 0 && p.y < this.h;
      if (!onScreen) {
        _v.copy(n.pos).applyMatrix4(camera.matrixWorldInverse);
        let dx = _v.x;
        let dy = -_v.y;
        if (Math.hypot(dx, dy) < 1e-3) dy = 1;
        const ang = Math.atan2(dy, dx);
        const rx = this.w * 0.36;
        const ry = this.h * 0.34;
        const ax = this.w / 2 + Math.cos(ang) * rx;
        const ay = this.h / 2 + Math.sin(ang) * ry;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.fillStyle = GOLD;
        ctx.beginPath();
        ctx.moveTo(14 * k, 0);
        ctx.lineTo(-6 * k, -9 * k);
        ctx.lineTo(-6 * k, 9 * k);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = GOLD;
        ctx.textAlign = 'center';
        ctx.fillText(formatDistance(n.pos.distanceTo(pos)), ax - Math.cos(ang) * 26 * k, ay - Math.sin(ang) * 22 * k);
      }
    }
  }

  // Reindeer food: rings in view get a carrot-orange circle; when the team is
  // hungry an orange arrow points to the nearest ring off-screen.
  #feed(s, k) {
    const ctx = this.ctx;
    const { camera, feed, sleigh } = s;
    const pos = sleigh.pos;
    ctx.save();
    ctx.strokeStyle = FEED;
    ctx.fillStyle = FEED;
    ctx.lineWidth = 2;
    ctx.textAlign = 'center';
    for (const r of feed.rings) {
      if (!r.ready) continue;
      const d = r.pos.distanceTo(pos);
      if (d > 2500) continue;
      const p = this.project(camera, r.pos);
      if (!p.front || p.x < 0 || p.x > this.w || p.y < 0 || p.y > this.h) continue;
      ctx.globalAlpha = clamp(1.4 - d / 2500, 0.35, 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9 * k, 0, Math.PI * 2);
      ctx.stroke();
      if (d < 1200) ctx.fillText(`🥕 ${formatDistance(d)}`, p.x, p.y + 20 * k);
    }
    ctx.globalAlpha = 1;
    const n = feed.nearest;
    if (n && feed.energy < 0.4) {
      const p = this.project(camera, n.pos);
      const onScreen = p.front && p.x > 0 && p.x < this.w && p.y > 0 && p.y < this.h;
      if (!onScreen) {
        _v.copy(n.pos).applyMatrix4(camera.matrixWorldInverse);
        let dx = _v.x;
        let dy = -_v.y;
        if (Math.hypot(dx, dy) < 1e-3) dy = 1;
        const ang = Math.atan2(dy, dx);
        const ax = this.w / 2 + Math.cos(ang) * this.w * 0.3;
        const ay = this.h / 2 + Math.sin(ang) * this.h * 0.28;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(14 * k, 0);
        ctx.lineTo(-6 * k, -9 * k);
        ctx.lineTo(-6 * k, 9 * k);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.fillText(`🥕 ${formatDistance(n.pos.distanceTo(pos))}`, ax - Math.cos(ang) * 30 * k, ay - Math.sin(ang) * 24 * k);
      }
    }
    ctx.restore();
  }

  #reticle(cx, cy, lock, k) {
    const ctx = this.ctx;
    const r = 22 * k;
    ctx.strokeStyle = lock.locked ? WARN : HUD;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a0 = (i * Math.PI) / 2 + 0.25;
      ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
      ctx.arc(cx, cy, r, a0, a0 + Math.PI / 2 - 0.5);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 2 * k, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    ctx.lineWidth = 1.5;
  }

  #status(s, k) {
    const ctx = this.ctx;
    const { left, top, right } = this.layout;
    ctx.textAlign = 'left';
    ctx.fillStyle = GOLD;
    ctx.font = `bold ${Math.round(16 * k)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(`🎁 ${s.presents}`, left, top + 10 * k);
    ctx.fillStyle = HUD;
    ctx.fillText(`${s.score}`, left, top + 32 * k);
    ctx.font = `${Math.round(13 * k)}px ui-monospace, Menlo, Consolas, monospace`;
    if (s.feed) {
      // Reindeer energy: blinks when hungry, red and empty when tired.
      const e = s.feed.energy;
      const bw = 90 * k, bh = 8 * k, by = top + 50 * k, bx = left + 24 * k;
      const blink = s.feed.hungry && Math.floor(performance.now() / 300) % 2 === 0;
      ctx.fillStyle = e <= 0 ? WARN : FEED;
      ctx.fillText('🦌', left, by + bh / 2);
      ctx.strokeStyle = blink ? WARN : FEED;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = e < 0.25 ? WARN : FEED;
      ctx.fillRect(bx + 1, by + 1, Math.max(0, (bw - 2) * e), bh - 2);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = HUD;
    ctx.fillText(`${s.level ? `LVL ${s.level} · ` : ''}DELIVERED ${s.delivered}/${s.totalTargets}`, right, top + 10 * k);
    let row = top + 28 * k;
    if (s.timeLeft != null) {
      // Countdown to sunrise; turns red and pulses in the last 15 seconds.
      const t = Math.max(0, Math.ceil(s.timeLeft));
      const urgent = s.timeLeft < 15;
      const pulse = urgent && Math.floor(performance.now() / 250) % 2 === 0;
      ctx.font = `bold ${Math.round(20 * k)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillStyle = urgent ? (pulse ? WARN : '#ffb0a8') : GOLD;
      ctx.fillText(`☀ ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, right, row + 4 * k);
      ctx.font = `${Math.round(13 * k)}px ui-monospace, Menlo, Consolas, monospace`;
      row += 26 * k;
    }
    if (s.multiplier > 1) {
      ctx.fillStyle = GOLD;
      ctx.fillText(`STREAK ×${s.multiplier}`, right, row);
    }

    // Mode and warnings above the reticle.
    ctx.textAlign = 'center';
    const wy = this.h / 2 - 60 * k;
    ctx.fillStyle = s.sleigh.assist ? HUD_DIM : GOLD;
    ctx.fillText(s.sleigh.assist ? 'ASSIST' : 'MANUAL', this.w / 2, this.h / 2 + 50 * k);
    const blink = Math.floor(performance.now() / 300) % 2 === 0;
    if (blink) {
      ctx.fillStyle = WARN;
      if (s.sleigh.stall > 0.05) ctx.fillText('STALL', this.w / 2, wy);
      else if (s.sleigh.groundWarning) ctx.fillText('PULL UP', this.w / 2, wy);
      else if (s.outOfBounds) ctx.fillText('TURN BACK TO TOWN', this.w / 2, wy);
      else if (s.feed?.tired) ctx.fillText('REINDEER TIRED: FEED THEM 🥕', this.w / 2, wy);
    }
  }

  #messages(dt, cx, y, k) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    for (let i = this.messages.length - 1, row = 0; i >= 0; i--, row++) {
      const m = this.messages[i];
      m.time -= dt;
      if (m.time <= 0) {
        this.messages.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = clamp(m.time / 0.4, 0, 1);
      ctx.fillStyle = m.color;
      ctx.font = `bold ${Math.round(18 * k * m.size)}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillText(m.text, cx, y - row * 26 * k);
    }
    ctx.globalAlpha = 1;
  }

  // Kid mode: big friendly prompts, a guiding arrow and a soft crosshair.
  drawKid(s, dt) {
    const { ctx, w, h } = this;
    const k = this.scale;
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 6;
    const font = (px, bold = true) => `${bold ? 'bold ' : ''}${Math.round(px * k)}px system-ui, sans-serif`;
    const { left, top, right } = this.layout;

    ctx.textAlign = 'left';
    ctx.fillStyle = GOLD;
    ctx.font = font(18);
    ctx.fillText(`🏠 House ${s.house}`, left, top + 12 * k);
    if (s.total) {
      ctx.textAlign = 'right';
      ctx.font = font(22);
      ctx.fillStyle = s.hits === s.total ? '#7dffa0' : '#ffffff';
      ctx.fillText(`🧦 ${s.hits} / ${s.total}`, right, top + 12 * k);
    }

    // Message under the top edge; fades after a few seconds, the hint stays smaller.
    if (s.message) {
      const a = clamp(1.6 - s.message.t / 4, 0.55, 1);
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = font(26);
      ctx.fillText(s.message.text, w / 2, h * 0.17);
      if (s.message.sub) {
        ctx.font = font(16, false);
        ctx.fillStyle = 'rgba(255,240,200,0.95)';
        ctx.fillText(s.message.sub, w / 2, h * 0.17 + 30 * k);
      }
      ctx.globalAlpha = 1;
    }

    if (s.phase === 'fly') {
      ctx.textAlign = 'center';
      ctx.font = font(15, false);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText('Press THROW to fly faster', w / 2, h - 40 * k);
    }

    if (s.phase === 'inside' || s.phase === 'roof' || s.phase === 'back') {
      // Crosshair: turns into a gold ring when a stocking is lined up.
      ctx.lineWidth = 3;
      ctx.strokeStyle = s.aim ? GOLD : 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, (s.aim ? 26 : 14) * k, 0, Math.PI * 2);
      ctx.stroke();
      if (s.aim) {
        ctx.textAlign = 'center';
        ctx.font = font(16);
        ctx.fillStyle = GOLD;
        ctx.fillText('THROW!', w / 2, h / 2 + 62 * k);
      }
    }

    // Guiding arrow near the bottom, pointing where to walk.
    if (s.arrow != null) {
      const ax = w / 2, ay = h - 70 * k;
      const pulse = 1 + Math.sin(performance.now() / 220) * 0.08;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(s.arrow);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = GOLD;
      ctx.strokeStyle = 'rgba(60,30,0,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -34 * k);
      ctx.lineTo(26 * k, 4 * k);
      ctx.lineTo(10 * k, 4 * k);
      ctx.lineTo(10 * k, 30 * k);
      ctx.lineTo(-10 * k, 30 * k);
      ctx.lineTo(-10 * k, 4 * k);
      ctx.lineTo(-26 * k, 4 * k);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Magic sparkle fade between places.
    if (s.fade > 0) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(255, 236, 170, ${s.fade})`;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = `rgba(255, 255, 255, ${s.fade})`;
      const t = performance.now() / 1000;
      for (let i = 0; i < 40; i++) {
        const x = (Math.sin(i * 12.9898 + t * 0.7) * 0.5 + 0.5) * w;
        const y = (Math.sin(i * 78.233 + t * 1.1) * 0.5 + 0.5) * h;
        ctx.beginPath();
        ctx.arc(x, y, (2 + (i % 4)) * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  }
}
