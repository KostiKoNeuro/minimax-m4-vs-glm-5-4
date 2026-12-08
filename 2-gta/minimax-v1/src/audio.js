// All sound is synthesised with WebAudio: engines, tyres, crashes, sirens, ambience and three generative radio stations.
import { clamp, damp, mulberry32 } from './util.js';

const N = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ------------------------------------------------------------------ radio stations
// Each station is a 16th-note step function: (sound, i, t) with i counting 16ths from the start of the song.
const STATIONS = [
  {
    name: 'SABLE 98.6', tag: 'Synthwave', bpm: 104,
    step(S, i, t) {
      const bar = Math.floor(i / 16), s = i % 16;
      const sect = Math.floor(bar / 8) % 4;                 // 0 intro, 1 full, 2 full + lead, 3 break
      const ch = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]][bar % 4];
      const step = 60 / this.bpm / 4;
      if (s === 0 && bar % 8 === 0) S.phrase(bar, [69, 72, 74, 76, 79, 81, 84], 0.3, 5);
      if (sect !== 0 && sect !== 3) {
        if (s % 4 === 0) S.kick(t, 0.8);
        if (s === 4 || s === 12) S.snare(t, 0.5, 0.22);
      }
      if (sect !== 0) {
        if (s % 2 === 0) S.hat(t, s % 4 === 2 ? 0.12 : 0.06, s === 14);
        if (s % 2 === 0) S.tone(t, step * 1.7, 0.2, { wave: 'sawtooth', f: N(ch[0] - 24), lp: 500, lp1: 180 });
      }
      if (s === 0) for (const n of ch) S.tone(t, step * 15.5, 0.022, { wave: 'sawtooth', f: N(n), detune: 7, lp: 1300, attack: 0.3 });
      const arp = [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 2, 1, 0, 2][s];
      if (sect !== 3 || s % 2 === 0) S.tone(t, step * 0.9, 0.035, { wave: 'square', f: N(ch[arp] + 12 + (bar % 2) * 12 * (s % 4 === 3 ? 1 : 0)), lp: 2400, send: 0.5 });
      if (sect === 2) S.melody(i, t, step, 0.085, 'triangle');
    },
  },
  {
    name: 'PIER 9 PIRATE', tag: 'Drum & Bass', bpm: 168,
    step(S, i, t) {
      const bar = Math.floor(i / 16), s = i % 16;
      const sect = Math.floor(bar / 8) % 3;
      const root = [41, 37, 44, 39][bar % 4];                // F, Db, Ab, Eb
      const step = 60 / this.bpm / 4;
      if (s === 0 && bar % 8 === 0) S.phrase(bar, [65, 68, 70, 72, 75, 77, 80], 0.16, 7);
      if (s === 0 || s === 10 || (s === 7 && bar % 4 === 3)) S.kick(t, 0.85);
      if (s === 4 || s === 12) S.snare(t, 0.55, 0.12);
      if (s % 2 === 0) S.hat(t, s % 4 === 2 ? 0.1 : 0.05, false);
      else if (s === 15 || s === 9) S.hat(t, 0.03, false);
      const sub = { 0: 5, 3: 2, 6: 2, 10: 4, 14: 2 }[s];
      if (sub) S.tone(t, step * sub * 0.95, 0.3, { wave: 'sine', f: N(root - 12), attack: 0.01 });
      if (s === 0) {
        for (const k of [0, 3, 7]) S.tone(t, step * 15, 0.016, { wave: 'sawtooth', f: N(root + 12 + k), detune: 9, lp: 700, attack: 0.2 });
      }
      if (sect >= 1 && (s === 6 || s === 13) && bar % 2 === 1) {
        for (const k of [0, 3, 7, 10]) S.tone(t, step * 1.6, 0.03, { wave: 'sawtooth', f: N(root + 24 + k), lp: 2600, lp1: 500, send: 0.4 });
      }
      if (sect >= 1) S.melody(i, t, step, 0.06, 'sine');
    },
  },
  {
    name: 'KCOMET LOUNGE', tag: 'Lo-fi', bpm: 76,
    step(S, i, t) {
      const bar = Math.floor(i / 16), s = i % 16;
      const ch = [[48, 52, 55, 59], [45, 48, 52, 55], [50, 53, 57, 60], [43, 47, 50, 53]][bar % 4];
      const step = 60 / this.bpm / 4;
      const sw = s % 2 ? step * 0.22 : 0;                      // swing
      if (s === 0 && bar % 8 === 0) S.phrase(bar, [72, 74, 76, 79, 81, 84], 0.34, 3);
      if (s === 0 || s === 7 || s === 10) S.kick(t, 0.6);
      if (s === 4 || s === 12) S.snare(t, 0.28, 0.2, 900);
      if (s % 2 === 0) S.hat(t, 0.05, false, t + sw);
      if (s === 0 || s === 10) {
        for (const n of ch) {
          S.tone(t, step * 9, 0.04, { wave: 'sine', f: N(n + 12), attack: 0.02 });
          S.tone(t, step * 5, 0.012, { wave: 'triangle', f: N(n + 24), attack: 0.02 });
        }
      }
      if (s === 0 || s === 6 || s === 10) S.tone(t, step * 3, 0.2, { wave: 'sine', f: N(ch[0] - 12), attack: 0.02 });
      S.melody(i, t, step, 0.055, 'triangle', sw);
      if (S.rng() < 0.5) S.noise(t, 0.012, 0.02, { type: 'highpass', f: 3000 + S.rng() * 3000 });
    },
  },
];

export class Sound {
  constructor(game) {
    this.g = game;
    this.ctx = null;
    this.enabled = true;
    this.vol = 0.85;
    this.rng = mulberry32(90210);
    this.lx = 0; this.lz = 0; this.lyaw = 0;
    this.rpm = 0.2;
    this.station = 0;                 // -1 = off
    this.inCar = false;
    this.stepI = 0; this.nextStep = 0; this.mel = [];
    this.lastStep = {};
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.vol : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.sfx = ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0; this.music.connect(this.master);
    this.delay = ctx.createDelay(1.5);
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.delay.connect(fb); fb.connect(this.delay); this.delay.connect(wet); wet.connect(this.music);

    // engine: three oscillators through a low-pass
    const eg = this.engGain = ctx.createGain(); eg.gain.value = 0;
    const ef = this.engFilter = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 400; ef.Q.value = 1.4;
    this.engOsc = [['sawtooth', 0, 0.5], ['square', -1200, 0.32], ['sawtooth', 11, 0.4]].map(([type, det, g]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 50; o.detune.value = det;
      const og = ctx.createGain(); og.gain.value = g;
      o.connect(og); og.connect(ef); o.start();
      return o;
    });
    ef.connect(eg); eg.connect(this.sfx);

    // tyre screech
    const sk = ctx.createBufferSource(); sk.buffer = buf; sk.loop = true;
    const skf = ctx.createBiquadFilter(); skf.type = 'bandpass'; skf.frequency.value = 1700; skf.Q.value = 3.5;
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    sk.connect(skf); skf.connect(this.skidGain); this.skidGain.connect(this.sfx); sk.start();

    // two sirens
    this.sirens = [0, 1].map((k) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 900;
      const lfo = ctx.createOscillator(); lfo.type = k ? 'square' : 'sine'; lfo.frequency.value = k ? 3.2 : 0.42;
      const lg = ctx.createGain(); lg.gain.value = k ? 260 : 420;
      lfo.connect(lg); lg.connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1150; f.Q.value = 0.9;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      o.connect(f); f.connect(g);
      if (p) { g.connect(p); p.connect(this.sfx); } else g.connect(this.sfx);
      o.start(); lfo.start();
      return { g, p };
    });

    // ambience: city hum + surf
    const hum = ctx.createBufferSource(); hum.buffer = buf; hum.loop = true;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 220;
    const hg = ctx.createGain(); hg.gain.value = 0.05;
    hum.connect(hf); hf.connect(hg); hg.connect(this.sfx); hum.start();
    const surf = ctx.createBufferSource(); surf.buffer = buf; surf.loop = true; surf.playbackRate.value = 0.7;
    const sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 650;
    this.surfGain = ctx.createGain(); this.surfGain.gain.value = 0;
    surf.connect(sf); sf.connect(this.surfGain); this.surfGain.connect(this.sfx); surf.start();
    this.nextStep = ctx.currentTime + 0.3;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? this.vol : 0, this.ctx.currentTime, 0.05);
  }

  pause(p) {
    if (!this.ctx) return;
    if (p) this.ctx.suspend(); else this.ctx.resume();
  }

  setListener(x, z, yaw) { this.lx = x; this.lz = z; this.lyaw = yaw; }

  /** Distance attenuation and stereo position of a world point. */
  at(x, z, range = 90) {
    if (!Number.isFinite(x + z + this.lx + this.lz)) { if (!this._nan) { this._nan = 1; console.error('[audio NaN]', x, z, this.lx, this.lz, new Error().stack); } return [0, 0]; }
    const dx = x - this.lx, dz = z - this.lz;
    const d = Math.hypot(dx, dz);
    const gain = d > range ? 0 : 1 / (1 + (d / 16) * (d / 16));
    const pan = d < 1 ? 0 : ((dx * -Math.cos(this.lyaw) + dz * Math.sin(this.lyaw)) / d) * 0.85;
    return [gain, pan];
  }

  // ------------------------------------------------------------------ building blocks
  _env(g, t, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01));
  }

  _out(node, o) {
    const ctx = this.ctx;
    const dest = o.dest || this.sfx;
    if (o.pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = clamp(o.pan, -1, 1);
      node.connect(p); p.connect(dest);
    } else node.connect(dest);
    if (o.send && this.delay) {
      const s = ctx.createGain(); s.gain.value = o.send;
      node.connect(s); s.connect(this.delay);
    }
  }

  tone(t, dur, peak, o = {}) {
    const ctx = this.ctx;
    if (!ctx || !(peak > 0.0005)) return;
    const osc = ctx.createOscillator();
    osc.type = o.wave || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.sweep || dur));
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    this._env(g, t, peak, o.attack ?? 0.006, dur);
    let node = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q ?? 0.9;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp1) f.frequency.exponentialRampToValueAtTime(o.lp1, t + dur);
      node.connect(f); node = f;
    }
    node.connect(g);
    this._out(g, o);
    osc.start(t); osc.stop(t + dur + 0.06);
  }

  noise(t, dur, peak, o = {}) {
    const ctx = this.ctx;
    if (!ctx || !(peak > 0.0005)) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'lowpass'; f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    const g = ctx.createGain();
    this._env(g, t, peak, o.attack ?? 0.003, dur);
    src.connect(f); f.connect(g);
    this._out(g, o);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.06);
  }

  // ---- drums (music bus)
  kick(t, g) { this.tone(t, 0.26, g * 0.85, { wave: 'sine', f: 150, f1: 42, sweep: 0.13, dest: this.music, attack: 0.002 }); }
  snare(t, g, tail = 0.16, hp = 1500) {
    this.noise(t, tail, g * 0.42, { type: 'highpass', f: hp, dest: this.music });
    this.tone(t, 0.09, g * 0.35, { wave: 'triangle', f: 210, f1: 150, dest: this.music });
  }
  hat(t, g, open = false, at = t) { this.noise(at, open ? 0.22 : 0.035, g * 0.5, { type: 'highpass', f: 7500, dest: this.music }); }

  /** New 4-bar melodic phrase for the station currently playing. */
  phrase(bar, scale, density, len) {
    const r = mulberry32(bar * 7919 + this.station * 131 + 5);
    this.mel = [];
    let idx = (r() * scale.length) | 0;
    for (let s = 0; s < 64; s++) {
      if (s % len === 0 && r() < density) {
        idx = clamp(idx + ((r() * 5) | 0) - 2, 0, scale.length - 1);
        this.mel[s] = scale[idx];
      } else this.mel[s] = 0;
    }
  }

  melody(i, t, step, gain, wave, swing = 0) {
    const n = this.mel[i % 64];
    if (!n) return;
    this.tone(t + swing, step * 2.6, gain, { wave, f: N(n), dest: this.music, send: 0.55, attack: 0.012 });
  }

  // ------------------------------------------------------------------ one-shots
  crash(x, z, power = 0.5) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 140);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    power = clamp(power, 0.1, 1);
    this.noise(t, 0.22 + power * 0.35, (0.25 + power * 0.55) * g, { f: 900 + power * 1800, f1: 250, pan });
    this.tone(t, 0.2, (0.3 + power * 0.5) * g, { f: 95, f1: 38, pan });
    for (let i = 0; i < 3; i++) this.tone(t + i * 0.03, 0.12, 0.05 * g * power, { wave: 'square', f: 900 + Math.random() * 2200, pan });
  }

  smash(x, z, kind) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 80);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    if (kind === 'post') {
      this.tone(t, 0.16, 0.3 * g, { wave: 'triangle', f: 760, f1: 260, pan });
      this.noise(t, 0.1, 0.25 * g, { f: 2200, pan });
    } else if (kind === 'bush') {
      this.noise(t, 0.18, 0.14 * g, { type: 'highpass', f: 2500, pan });
    } else {
      this.noise(t, 0.16, 0.3 * g, { type: 'bandpass', f: 1100, q: 1.2, pan });
      this.tone(t, 0.1, 0.2 * g, { f: 120, f1: 60, pan });
    }
  }

  horn(x, z, vol = 1, pitch = 1) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 110);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    this.tone(t, 0.34, 0.11 * g * vol, { wave: 'square', f: 415 * pitch, lp: 1900, pan, attack: 0.02 });
    this.tone(t, 0.34, 0.11 * g * vol, { wave: 'square', f: 523 * pitch, lp: 1900, pan, attack: 0.02 });
  }

  gun(x, z) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 150);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.1, 0.5 * g, { type: 'highpass', f: 1400, pan });
    this.tone(t, 0.08, 0.4 * g, { wave: 'square', f: 190, f1: 55, pan });
  }

  splash(x, z, power = 1) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 130);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.9, 0.5 * g * power, { f: 3200, f1: 350, pan, attack: 0.02 });
    this.noise(t + 0.05, 1.2, 0.2 * g * power, { type: 'highpass', f: 2500, pan, attack: 0.1 });
  }

  thump(power = 0.5, x = this.lx, z = this.lz) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 100);
    const t = this.ctx.currentTime;
    this.tone(t, 0.22, 0.5 * power * g, { f: 80, f1: 32, pan });
    this.noise(t, 0.12, 0.2 * power * g, { f: 350, pan });
  }

  explosion(x, z) {
    if (!this.ctx) return;
    const [g, pan] = this.at(x, z, 260);
    if (g <= 0) return;
    const t = this.ctx.currentTime;
    this.tone(t, 1.3, 0.95 * g, { f: 115, f1: 24, pan });
    this.noise(t, 1.5, 0.8 * g, { f: 1400, f1: 160, pan });
    this.noise(t + 0.02, 0.4, 0.4 * g, { type: 'highpass', f: 2000, pan });
  }

  pickup() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [660, 880, 1320].forEach((f, i) => this.tone(t + i * 0.07, 0.16, 0.16, { wave: 'triangle', f }));
  }

  cash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 0.09, 0.14, { wave: 'triangle', f: 1568 });
    this.tone(t + 0.08, 0.2, 0.14, { wave: 'triangle', f: 2093 });
  }

  blip(f = 880, g = 0.1) {
    if (!this.ctx) return;
    this.tone(this.ctx.currentTime, 0.06, g, { f });
  }

  ui() {
    if (!this.ctx) return;
    this.tone(this.ctx.currentTime, 0.1, 0.12, { wave: 'triangle', f: 520, f1: 780 });
  }

  alarm(dur = 2.4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i * 0.2 < dur; i++) this.tone(t + i * 0.2, 0.17, 0.1, { wave: 'square', f: i % 2 ? 660 : 880, lp: 2600 });
  }

  spray(dur = 2.2) {
    if (!this.ctx) return;
    this.noise(this.ctx.currentTime, dur, 0.16, { type: 'highpass', f: 3200, attack: 0.15 });
  }

  door() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.06, 0.2, { f: 600 });
    this.tone(t + 0.03, 0.07, 0.18, { f: 130, f1: 70 });
  }

  step(surface = 0) {
    if (!this.ctx) return;
    this.noise(this.ctx.currentTime, 0.045, 0.045, { type: 'bandpass', f: surface === 1 ? 500 : 1300, q: 1.5 });
  }

  /** Police radio squelch when the wanted level changes. */
  chatter() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noise(t, 0.07, 0.12, { type: 'bandpass', f: 2100, q: 2 });
    this.noise(t + 0.09, 0.05, 0.1, { type: 'bandpass', f: 1700, q: 2 });
    this.tone(t + 0.2, 0.08, 0.08, { wave: 'square', f: 1240, lp: 2500 });
  }

  phone() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(t, 0.09, 0.09, { f: 1320 });
    this.tone(t + 0.14, 0.09, 0.09, { f: 1320 });
  }

  whoosh() {
    if (!this.ctx) return;
    this.noise(this.ctx.currentTime, 0.9, 0.2, { type: 'bandpass', f: 400, f1: 2400, q: 1.2, attack: 0.2 });
  }

  wasted() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [220, 196, 165, 110].forEach((f, i) => this.tone(t + i * 0.42, 1.2, 0.2, { wave: 'sawtooth', f, lp: 600, attack: 0.05 }));
    this.noise(t, 2.2, 0.2, { f: 300, attack: 0.3 });
  }

  passed() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [262, 330, 392, 523, 659, 784].forEach((f, i) => {
      this.tone(t + i * 0.13, 0.6, 0.16, { wave: 'triangle', f });
      this.tone(t + i * 0.13, 0.6, 0.06, { wave: 'sawtooth', f: f / 2, lp: 1200 });
    });
    for (const f of [262, 330, 392, 523]) this.tone(t + 0.85, 2.4, 0.07, { wave: 'sawtooth', f, lp: 1500, attack: 0.2 });
  }

  // ------------------------------------------------------------------ radio
  nextStation() {
    if (!this.ctx) return;
    this.station = this.station >= STATIONS.length - 1 ? -1 : this.station + 1;
    this.stepI = 0;
    this.nextStep = this.ctx.currentTime + 0.35;
    this.mel = [];
    this.noise(this.ctx.currentTime, 0.22, 0.14, { type: 'bandpass', f: 3000, q: 0.8 });
    return this.station >= 0 ? STATIONS[this.station] : null;
  }

  stationInfo() { return this.station >= 0 ? STATIONS[this.station] : null; }

  // ------------------------------------------------------------------ per frame
  update(dt, car, sirens, nearSea, paused) {
    const ctx = this.ctx;
    if (!ctx || paused) return;
    const t = ctx.currentTime;

    // engine
    let target = 0, f = 50, cut = 300;
    if (car && !car.wreck) {
      const s = Math.abs(car.speed) / car.spec.vmax;
      const gears = 5, g = Math.min(gears - 1, Math.floor(s * gears)), within = s * gears - g;
      let rpm = g === gears - 1 ? 0.45 + 0.55 * within : 0.2 + 0.8 * within;
      if (car.wheelSpin || !car.grounded) rpm = Math.max(rpm, 0.88);
      this.rpm = damp(this.rpm, rpm, car.grounded ? 8 : 3, dt);
      const thr = Math.abs(car.gas);
      const heavy = clamp((car.mass - 0.9) / 2, 0, 1);
      f = 44 - heavy * 12 + this.rpm * (116 - heavy * 40);
      cut = 240 + this.rpm * 1500 + thr * 900;
      target = car.dead ? 0 : 0.05 + thr * 0.075 + this.rpm * 0.03;
    }
    for (const o of this.engOsc) o.frequency.setTargetAtTime(f, t, 0.035);
    this.engFilter.frequency.setTargetAtTime(cut, t, 0.05);
    this.engGain.gain.setTargetAtTime(target, t, 0.07);
    this.skidGain.gain.setTargetAtTime(car && car.grounded ? clamp(car.slip - 0.25, 0, 1) * 0.2 : 0, t, 0.05);

    // sirens: the two nearest active ones
    for (let k = 0; k < 2; k++) {
      const s = sirens[k], v = this.sirens[k];
      if (!s) { v.g.gain.setTargetAtTime(0, t, 0.1); continue; }
      const [g, pan] = this.at(s.x, s.z, 220);
      v.g.gain.setTargetAtTime(Math.min(0.11, g * 0.16), t, 0.08);
      if (v.p) v.p.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.1);
    }

    // surf
    const swell = 0.55 + 0.45 * Math.sin(t * 0.7);
    this.surfGain.gain.setTargetAtTime(clamp(nearSea, 0, 1) * 0.14 * swell, t, 0.3);

    // radio: only audible in a car
    const want = this.inCar && this.station >= 0 ? 0.5 : 0;
    this.music.gain.setTargetAtTime(want, t, 0.25);
    if (want > 0) {
      const st = STATIONS[this.station];
      const step = 60 / st.bpm / 4;
      if (this.nextStep < t - 0.5) this.nextStep = t + 0.05;        // tab was asleep
      let guard = 0;
      while (this.nextStep < t + 0.14 && guard++ < 8) {
        try { st.step(this, this.stepI, this.nextStep); } catch (e) { /* keep the music going */ }
        this.nextStep += step;
        this.stepI++;
      }
    }
  }
}
