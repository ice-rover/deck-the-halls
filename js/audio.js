// Sound effects, made with Web Audio (no audio files, so they work offline).
//   jingle()  : sleigh bells when a present is thrown or fired
//   hoHoHo()  : Santa's laugh when a present lands
// Browsers only allow sound after the player touches or presses something,
// so unlock() runs on the first pointer or key press.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.played = { jingle: 0, ho: 0 }; // counts, for tests
    this.lastHo = -10;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master = ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(comp).connect(ctx.destination);
      // One second of white noise, reused for bell rattle and breath.
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  get ready() {
    return this.enabled && this.ctx && this.ctx.state !== 'closed';
  }

  #noise(t, dur, { type = 'bandpass', freq = 6000, q = 1, gain = 0.2, attack = 0.002 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    return g;
  }

  // One small bell: a few inharmonic partials that ring and fade.
  #bell(t, freq, vol) {
    const ctx = this.ctx;
    for (const [ratio, amp, decay] of [[1, 1, 0.32], [2.32, 0.55, 0.22], [4.25, 0.3, 0.14], [6.63, 0.16, 0.09]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * amp, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + decay + 0.02);
    }
    this.#noise(t, 0.04, { freq: 7500, q: 2, gain: vol * 0.5 }).connect(this.master);
  }

  // A quick shake of sleigh bells.
  jingle() {
    if (!this.ready) return;
    this.played.jingle++;
    const t0 = this.ctx.currentTime + 0.01;
    const base = 2300 * (0.92 + Math.random() * 0.2);
    const hits = [0, 0.045, 0.085, 0.14, 0.19, 0.26];
    hits.forEach((dt, i) => {
      const f = base * (0.94 + Math.random() * 0.14) * (i % 2 ? 1.19 : 1);
      this.#bell(t0 + dt + Math.random() * 0.01, f, 0.3 * (1 - i * 0.1));
    });
  }

  // "Ho ho ho": a deep buzzy voice shaped into an "o" by formant filters,
  // with a breathy "h" at the start of each syllable and the pitch falling.
  hoHoHo() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Hits in a row: one laugh at a time, a single bell in between.
    if (now - this.lastHo < 1.3) {
      this.#bell(now + 0.01, 1760, 0.12);
      return;
    }
    this.lastHo = now;
    this.played.ho++;

    // Formant bank for the vowel (F1, F2 glide from "o" toward "oo", F3).
    const out = ctx.createGain();
    out.gain.value = 1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    out.connect(lp).connect(this.master);
    const formants = [
      [470, 7, 1.0],
      [820, 9, 0.55],
      [2600, 12, 0.12],
    ].map(([freq, q, gain]) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      f.connect(g).connect(out);
      return f;
    });
    const into = (node) => formants.forEach((f) => node.connect(f));

    const syllables = [
      { at: 0.0, dur: 0.24, f0: 128 },
      { at: 0.34, dur: 0.24, f0: 118 },
      { at: 0.68, dur: 0.42, f0: 104 },
    ];
    for (const s of syllables) {
      const t = now + 0.02 + s.at;
      // "h": a puff of breath through the same mouth shape.
      into(this.#noise(t, 0.09, { type: 'highpass', freq: 400, q: 0.5, gain: 0.5, attack: 0.015 }));
      // "o": a buzzy voice, pitch dropping like a laugh.
      const v = ctx.createOscillator();
      v.type = 'sawtooth';
      const vt = t + 0.05;
      v.frequency.setValueAtTime(s.f0 * 1.15, vt);
      v.frequency.exponentialRampToValueAtTime(s.f0 * 0.85, vt + s.dur);
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.5;
      const vibAmt = ctx.createGain();
      vibAmt.gain.value = 2.5;
      vib.connect(vibAmt).connect(v.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, vt);
      g.gain.linearRampToValueAtTime(2.6, vt + 0.03);
      g.gain.setValueAtTime(2.6, vt + s.dur - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, vt + s.dur + 0.04);
      v.connect(g);
      into(g);
      for (const o of [v, vib]) {
        o.start(vt);
        o.stop(vt + s.dur + 0.06);
      }
      // The vowel closes a little toward "oo" at the end of each syllable.
      formants[1].frequency.setValueAtTime(880, vt);
      formants[1].frequency.linearRampToValueAtTime(720, vt + s.dur);
    }
  }
}
