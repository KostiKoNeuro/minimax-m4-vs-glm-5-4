// All sound is synthesized with Web Audio: wind that rises with speed, snow hiss, whoosh on jumps,
// cartoon thumps on impact, a little jingle for records. No audio files.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.8;
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05); }

  init() {
    if (this.ctx) { this.ctx.resume(); if (this.muted) this.master.gain.value = 0; return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    // shared noise buffer
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // Wind: band-passed noise, pitch and level follow speed.
    this.wind = this.ctx.createBufferSource();
    this.wind.buffer = buf; this.wind.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.8;
    this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.wind.start();

    // Snow hiss: high-passed noise when carving hard or braking.
    this.hiss = this.ctx.createBufferSource();
    this.hiss.buffer = buf; this.hiss.loop = true;
    this.hissFilter = this.ctx.createBiquadFilter();
    this.hissFilter.type = 'highpass'; this.hissFilter.frequency.value = 2500;
    this.hissGain = this.ctx.createGain(); this.hissGain.gain.value = 0;
    this.hiss.connect(this.hissFilter).connect(this.hissGain).connect(this.master);
    this.hiss.start();
    this.enabled = true;
  }

  setRide(speedNorm, steer, braking, air) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const wind = air ? 0.5 + speedNorm * 0.5 : 0.25 + speedNorm * 0.75;
    this.windGain.gain.setTargetAtTime(wind * 0.55, t, 0.1);
    this.windFilter.frequency.setTargetAtTime(300 + speedNorm * 1400 + (air ? 400 : 0), t, 0.1);
    const hiss = air ? 0 : Math.min(1, Math.abs(steer) * 0.8 + (braking ? 1 : 0) + speedNorm * 0.3) * 0.35;
    this.hissGain.gain.setTargetAtTime(hiss, t, 0.08);
    this.hissFilter.frequency.setTargetAtTime(braking ? 1800 : 3200, t, 0.1);
  }

  silence() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0, t, 0.15);
    this.hissGain.gain.setTargetAtTime(0, t, 0.1);
  }

  blip(freq, dur = 0.12, type = 'sine', gain = 0.25, slide = 0) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    const g = this.ctx.createGain(); g.gain.value = gain;
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  whoosh() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.06); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.6);
  }

  thump(strength = 1) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    // body hit
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.28);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.9 * strength, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
    // snow crunch
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.25);
    const g2 = this.ctx.createGain(); g2.gain.setValueAtTime(0.6 * strength, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    src.connect(f).connect(g2).connect(this.master); src.start(t); src.stop(t + 0.35);
    // boing
    const b = this.ctx.createOscillator(); b.type = 'triangle';
    b.frequency.setValueAtTime(260, t + 0.03); b.frequency.exponentialRampToValueAtTime(90, t + 0.45);
    const g3 = this.ctx.createGain(); g3.gain.setValueAtTime(0.0001, t); g3.gain.exponentialRampToValueAtTime(0.35, t + 0.06); g3.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    b.connect(g3).connect(this.master); b.start(t); b.stop(t + 0.55);
  }

  bounce() { this.blip(140, 0.1, 'triangle', 0.18, -60); }

  // Cartoony scream on a big jump: a vibrato voice sliding up then down.
  scream(airTime = 0.8) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime, dur = Math.min(1.4, 0.5 + airTime);
    const o = this.ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(380, t);
    o.frequency.exponentialRampToValueAtTime(720, t + dur * 0.35);
    o.frequency.exponentialRampToValueAtTime(300, t + dur);
    const v = this.ctx.createOscillator(); v.frequency.value = 7;
    const vg = this.ctx.createGain(); vg.gain.value = 24; v.connect(vg).connect(o.frequency); v.start(t); v.stop(t + dur);
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.5;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.08); g.gain.setValueAtTime(0.22, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  ding() { this.blip(1568, 0.18, 'sine', 0.2); setTimeout(() => this.blip(2093, 0.25, 'sine', 0.16), 70); }

  land() {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(150, t + 0.2);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 0.3);
    this.blip(90, 0.12, 'sine', 0.3, -30);
  }

  jingle() {
    if (!this.enabled) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => setTimeout(() => this.blip(n, 0.25, 'square', 0.12), i * 110));
  }

  record() {
    if (!this.enabled) return;
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((n, i) => setTimeout(() => { this.blip(n, 0.3, 'square', 0.12); this.blip(n / 2, 0.3, 'triangle', 0.1); }, i * 120));
  }
}
