// ---------------------------------------------------------------------------
// Audio: Web Audio synth. Engine, siren, impacts, horn, radio (synthwave loop), stingers.
// Optional TTS voices through speechSynthesis.
// ---------------------------------------------------------------------------
const Audio2 = {
  ctx: null, master: null, sfx: null, music: null, on: true, started: false, eng: null, sirenNodes: null, heliNode: null, skidNode: null, muted: false,
  init() {
    this.on = settings.sound !== 'off';
    this.voiceOn = settings.voice !== 'off';
    if (!this.on) return;
  },
  // must be called from a user gesture
  start() {
    if (this.started) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(this.ctx.destination);
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    comp.connect(this.master);
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(comp);
    this.music = this.ctx.createGain(); this.music.gain.value = 0.32; this.music.connect(comp);
    this.started = true;
    this.buildEngine(); this.buildSiren(); this.buildHeli(); this.buildSkid();
    this.startRadio();
  },
  setOn(on) { this.on = on; settings.sound = on ? 'on' : 'off'; saveSettings(); if (this.master) this.master.gain.value = on ? 0.7 : 0; },
  toggleMute() { this.setOn(!this.on); return this.on; },

  // ---- continuous voices ---------------------------------------------------------
  buildEngine() {
    const c = this.ctx; const g = c.createGain(); g.gain.value = 0; g.connect(this.sfx);
    const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 60;
    const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = 30;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2;
    const og = c.createGain(); og.gain.value = 0.5;
    o1.connect(f); o2.connect(f); f.connect(og); og.connect(g); o1.start(); o2.start();
    this.eng = { g, o1, o2, f, og };
  },
  engineStart() { if (!this.eng) return; const t = this.ctx.currentTime; this.eng.g.gain.cancelScheduledValues(t); this.eng.g.gain.setValueAtTime(0, t); this.eng.g.gain.linearRampToValueAtTime(0.35, t + 0.4); this.eng.o1.frequency.setValueAtTime(40, t); this.eng.o1.frequency.linearRampToValueAtTime(70, t + 0.5); },
  engine(c, dt) {
    if (!this.eng) return;
    const sp = Math.hypot(c.vx, c.vz), fwd = c.vx * Math.sin(c.ry) + c.vz * Math.cos(c.ry);
    const rpm = clamp(Math.abs(fwd) / c.spec.maxSpeed, 0, 1);
    const t = this.ctx.currentTime;
    const f = 55 + rpm * 160 + c.throttle * 20;
    this.eng.o1.frequency.setTargetAtTime(f, t, 0.08);
    this.eng.o2.frequency.setTargetAtTime(f / 2, t, 0.08);
    this.eng.f.frequency.setTargetAtTime(400 + rpm * 1400, t, 0.1);
    this.eng.g.gain.setTargetAtTime(0.22 + rpm * 0.2, t, 0.1);
  },
  engineStop() { if (!this.eng) return; this.eng.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2); },
  buildSiren() {
    const c = this.ctx; const g = c.createGain(); g.gain.value = 0; g.connect(this.sfx);
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 700;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 900;
    const lfo = c.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.6; const lg = c.createGain(); lg.gain.value = 250; lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    o.connect(g); o2.connect(g); o.start(); o2.start(); lfo.start();
    this.sirenNodes = { g, o, o2 };
  },
  siren(dist, dt) {
    if (!this.sirenNodes) return;
    const t = this.ctx.currentTime; const target = dist < 400 ? 0.22 * clamp(1 - dist / 400, 0, 1) : 0;
    this.sirenNodes.g.gain.setTargetAtTime(target, t, 0.2);
  },
  buildHeli() {
    const c = this.ctx; const g = c.createGain(); g.gain.value = 0; g.connect(this.sfx);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.sin(i / c.sampleRate * 2 * PI * 18) > 0 ? 1 : 0.3);
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; src.connect(f); f.connect(g); src.start();
    this.heliNode = { g, src };
  },
  heli(h, dt) { if (!this.heliNode) return; const d = Math.hypot(h.x - Player.x, h.z - Player.z); this.heliNode.g.gain.setTargetAtTime(clamp(1 - d / 150, 0, 1) * 0.5, this.ctx.currentTime, 0.3); },
  heliStop() { if (this.heliNode) this.heliNode.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5); },
  buildSkid() {
    const c = this.ctx; const g = c.createGain(); g.gain.value = 0; g.connect(this.sfx);
    const buf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2; src.connect(f); f.connect(g); src.start();
    this.skidNode = { g, f };
  },
  skid(a) { if (!this.skidNode) return; this.skidNode.g.gain.setTargetAtTime(a * 0.25, this.ctx.currentTime, 0.05); },
  update(dt) {
    if (!this.started) return;
    if (!Player.driving) { this.eng?.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3); this.skidNode?.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
    if (!Police.heli || !Police.heli.active) this.heliStop();
    if (Police.nearestSiren() > 400) this.siren(1e9, dt);
    if (this.radioOn) this.radioTick();
  },

  // ---- one-shots --------------------------------------------------------------------
  noise(dur, filterType, freq, gain, q = 1) {
    if (!this.started) return;
    const c = this.ctx, t = c.currentTime;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start(t); src.stop(t + dur + 0.05);
  },
  tone(freq, dur, type = 'sine', gain = 0.2, slide = 0, delay = 0) {
    if (!this.started) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  },
  att(x, z) { const d = Math.hypot(x - Player.x, z - Player.z); return clamp(1 - d / 120, 0, 1); },
  impact(x, z, a = 1) { const v = this.att(x, z) * a; if (v <= 0) return; this.noise(0.35, 'lowpass', 600, 0.6 * v, 0.8); this.tone(90, 0.25, 'sine', 0.5 * v, -50); this.noise(0.12, 'highpass', 2500, 0.25 * v); },
  bump(x, z, a = 0.5) { const v = this.att(x, z) * a; if (v <= 0) return; this.noise(0.12, 'lowpass', 900, 0.3 * v); this.tone(120, 0.12, 'sine', 0.25 * v, -40); },
  thud(x, z) { const v = this.att(x, z); if (v <= 0) return; this.noise(0.2, 'lowpass', 300, 0.5 * v); this.tone(70, 0.18, 'sine', 0.4 * v, -30); },
  gunshot(x, z) { const v = this.att(x, z); if (v <= 0) return; this.noise(0.18, 'highpass', 1200, 0.5 * v, 0.5); this.tone(150, 0.15, 'square', 0.2 * v, -100); },
  door(x, z) { const v = this.att(x, z); this.noise(0.08, 'lowpass', 1200, 0.3 * v); this.tone(200, 0.08, 'square', 0.08 * v, -80); },
  jump() { this.tone(300, 0.12, 'sine', 0.08, 120); },
  horn(c, dur = 1) { if (!this.started) return; const v = this.att(c.x, c.z); if (v <= 0.02) return; const base = c.model === 'truck-flat' || c.model === 'van' ? 300 : 420; this.tone(base, dur, 'sawtooth', 0.12 * v, 0); this.tone(base * 1.26, dur, 'square', 0.06 * v, 0); },
  alarm(c) { if (!this.started) return; const v = this.att(c.x, c.z); if (v <= 0.02) return; const f = Math.sin(Game.time * 12) > 0 ? 900 : 1100; this.tone(f, 0.1, 'square', 0.05 * v); },
  explosion(x, z) { const v = this.att(x, z); this.noise(1.2, 'lowpass', 180, 1.0 * Math.max(v, 0.3), 0.5); this.tone(60, 0.9, 'sine', 0.8 * Math.max(v, 0.3), -40); this.noise(0.3, 'highpass', 1800, 0.3 * v); },
  die() { this.tone(220, 0.6, 'triangle', 0.2, -120); },
  stinger(kind) {
    if (!this.started) return;
    if (kind === 'wanted') { this.tone(440, 0.12, 'square', 0.12); this.tone(554, 0.12, 'square', 0.12, 0, 0.12); this.tone(659, 0.25, 'square', 0.12, 0, 0.24); }
    else if (kind === 'busted') { this.tone(330, 0.4, 'sawtooth', 0.12, -100); this.tone(165, 0.6, 'sawtooth', 0.12, -60, 0.1); }
    else if (kind === 'wasted') { this.tone(220, 0.8, 'triangle', 0.15, -150); }
    else { this.tone(523, 0.1, 'triangle', 0.1); this.tone(784, 0.25, 'triangle', 0.1, 0, 0.1); }
  },
  cash() { this.tone(880, 0.08, 'square', 0.08); this.tone(1320, 0.15, 'square', 0.08, 0, 0.08); },

  // ---- voices -----------------------------------------------------------------------
  voice(who, text) {
    if (!this.voiceOn || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text.replace(/\bNico\b/g, 'Niko'));
    const voices = speechSynthesis.getVoices();
    const pickBy = (langs, pref) => voices.find((v) => pref.some((p) => v.name.includes(p)) && langs.some((l) => v.lang.startsWith(l))) || voices.find((v) => langs.some((l) => v.lang.startsWith(l)));
    const V = {
      nico: { rate: 1.0, pitch: 0.75 }, duchess: { rate: 1.12, pitch: 1.45 }, mother: { rate: 0.9, pitch: 0.9 }, voss: { rate: 0.95, pitch: 0.7 }, police: { rate: 1.05, pitch: 0.8 }, radio: { rate: 1.1, pitch: 0.85 }, marina: { rate: 1.0, pitch: 0.8 }, dispatch: { rate: 1.0, pitch: 0.8 },
    }[who] || { rate: 1, pitch: 1 };
    const v = who === 'duchess' ? pickBy(['en'], ['Female', 'Samantha', 'Zira', 'Google UK English Female', 'Google US English']) : who === 'voss' || who === 'mother' ? pickBy(['en'], ['Male', 'David', 'Google UK English Male']) : pickBy(['en'], ['Male', 'David', 'Google UK English Male', 'Google US English']);
    if (v) u.voice = v; u.lang = 'en-US';
    u.rate = V.rate; u.pitch = V.pitch; u.volume = 0.9;
    speechSynthesis.speak(u);
  },
  stopVoice() { if ('speechSynthesis' in window) speechSynthesis.cancel(); },

  // ---- radio: a procedural synthwave loop ---------------------------------------------
  startRadio() {
    this.radioOn = true; this.radioStep = 0; this.radioNext = this.ctx.currentTime + 0.5; this.radioName = 'KCAL 88.1';
    this.chordIdx = 0;
    const c = this.ctx;
    // side-chain-ish pad bus
    this.padBus = c.createGain(); this.padBus.gain.value = 0.5; this.padBus.connect(this.music);
    this.drumBus = c.createGain(); this.drumBus.gain.value = 0.9; this.drumBus.connect(this.music);
    this.arpBus = c.createGain(); this.arpBus.gain.value = 0.4; this.arpBus.connect(this.music);
  },
  // 16-step sequence at 104 BPM. Chords: Am F C G (synthwave staple). Each step = 1/8 note.
  radioTick() {
    const c = this.ctx, stepDur = 60 / 104 / 2;
    while (this.radioNext < c.currentTime + 0.3) {
      const t = this.radioNext, s = this.radioStep % 32, bar = Math.floor(s / 8), beat = s % 8;
      const prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // A minor, F, C, G (midi)
      const chord = prog[(bar + this.chordIdx) % 4];
      const mf = (m) => 440 * Math.pow(2, (m - 69) / 12);
      // kick on 0,2,4,6 (four-on-the-floor), snare on 2 and 6
      if (beat % 2 === 0) this.kick(t);
      if (beat === 2 || beat === 6) this.snare(t);
      if (beat % 2 === 1) this.hat(t);
      // bass: root on every 8th, octave on beat 3 and 7
      if (beat % 2 === 0 || beat === 3 || beat === 7) this.bass(t, mf(chord[0] - 24 + (beat === 3 || beat === 7 ? 12 : 0)), stepDur * 0.9);
      // pad chord at the start of the bar
      if (beat === 0) this.pad(t, chord.map(mf), stepDur * 8);
      // arpeggio on odd steps
      if (beat % 2 === 1) this.arp(t, mf(chord[(s >> 1) % 3] + 12), stepDur * 0.8);
      this.radioStep++; this.radioNext += stepDur;
    }
  },
  kick(t) { const c = this.ctx; const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); const g = c.createGain(); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g); g.connect(this.drumBus); o.start(t); o.stop(t + 0.32); },
  snare(t) { const c = this.ctx; const n = c.createBufferSource(); const b = c.createBuffer(1, c.sampleRate * 0.15, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; n.buffer = b; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500; const g = c.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15); n.connect(f); f.connect(g); g.connect(this.drumBus); n.start(t); },
  hat(t) { const c = this.ctx; const n = c.createBufferSource(); const b = c.createBuffer(1, c.sampleRate * 0.05, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; n.buffer = b; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = c.createGain(); g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); n.connect(f); f.connect(g); g.connect(this.drumBus); n.start(t); },
  bass(t, f, dur) { const c = this.ctx; const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(200, t + dur); const g = c.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.01, t + dur); o.connect(lp); lp.connect(g); g.connect(this.music); o.start(t); o.stop(t + dur + 0.02); },
  pad(t, freqs, dur) { const c = this.ctx; for (const f of freqs) for (const det of [-6, 6]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200; const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t + 0.4); g.gain.setValueAtTime(0.08, t + dur - 0.4); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(lp); lp.connect(g); g.connect(this.padBus); o.start(t); o.stop(t + dur + 0.02); } },
  arp(t, f, dur) { const c = this.ctx; const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; const g = c.createGain(); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); const d = c.createDelay(); d.delayTime.value = 60 / 104 / 2 * 1.5; const fb = c.createGain(); fb.gain.value = 0.3; d.connect(fb); fb.connect(d); o.connect(g); g.connect(this.arpBus); g.connect(d); d.connect(this.arpBus); o.start(t); o.stop(t + dur + 0.02); },
  setRadio(on) { this.radioOn = on; if (this.music) this.music.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.2); },
};
