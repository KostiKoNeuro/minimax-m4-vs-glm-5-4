/* TUBE RUSH — audio: everything is synthesised with WebAudio (no samples).
   Wind and sliding noise follow the speed; a little sleigh-bell tune speeds up with you. */
(function () {
  'use strict';
  const G = window.G;
  const A = G.audio = { ctx: null, muted: false };
  let ctx, master, sfx, music, noiseBuf, windG, windF, slideG, slideF;
  let musOn = false, nextT = 0, step = 0, bpm = 120;

  const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    A.ctx = ctx;
    master = ctx.createGain();
    master.gain.value = A.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 6;
    comp.attack.value = 0.003; comp.release.value = 0.2;
    master.connect(comp); comp.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master);
    music = ctx.createGain(); music.gain.value = 0; music.connect(master);
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // continuous layers
    windG = ctx.createGain(); windG.gain.value = 0;
    windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 500; windF.Q.value = 0.5;
    loopNoise(windF); windF.connect(windG); windG.connect(master);
    slideG = ctx.createGain(); slideG.gain.value = 0;
    slideF = ctx.createBiquadFilter(); slideF.type = 'bandpass'; slideF.frequency.value = 2600; slideF.Q.value = 0.8;
    loopNoise(slideF); slideF.connect(slideG); slideG.connect(master);
    if (ctx.state === 'suspended') ctx.resume();
  };
  function loopNoise(dest) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf; s.loop = true; s.connect(dest); s.start();
  }

  function tone(type, f0, f1, dur, vol, o) {
    o = o || {};
    const t = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(o.dest || sfx);
    osc.start(t); osc.stop(t + dur + 0.03);
    return osc;
  }
  function noise(dur, vol, type, f0, f1, q, o) {
    o = o || {};
    const t = ctx.currentTime + (o.delay || 0);
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q || 0.7;
    f.frequency.setValueAtTime(Math.max(10, f0), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(o.dest || sfx);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.03);
  }
  // a cartoon voice: sawtooth through a couple of vowel formants
  function voice(f0, f1, f2, dur, vol, formants, delay) {
    const t = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 9;
    const lg = ctx.createGain(); lg.gain.value = f0 * 0.04;
    lfo.connect(lg); lg.connect(osc.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const fm of formants) {
      const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fm[0]; b.Q.value = fm[1];
      const bg = ctx.createGain(); bg.gain.value = fm[2];
      osc.connect(b); b.connect(bg); bg.connect(g);
    }
    g.connect(sfx);
    osc.start(t); lfo.start(t); osc.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }
  function mnote(m, delay, dur, type, vol, dest) {
    tone(type, midi(m), midi(m), dur, vol, { delay: delay, dest: dest || music, attack: 0.008 });
  }
  function bell(delay, vol) {
    noise(0.07, vol, 'bandpass', 7200, 7200, 5, { delay: delay, dest: music });
    noise(0.05, vol * 0.6, 'bandpass', 9800, 9800, 6, { delay: delay, dest: music });
  }
  function brass(m, delay, dur) {
    const o = tone('sawtooth', midi(m), midi(m), dur, 0.22, { delay: delay, attack: 0.03 });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
    const lg = ctx.createGain(); lg.gain.value = dur > 0.5 ? 9 : 0;
    lfo.connect(lg); lg.connect(o.frequency);
    lfo.start(ctx.currentTime + delay); lfo.stop(ctx.currentTime + delay + dur + 0.05);
  }

  const SFX = {
    thud(p) { tone('sine', 130 * p, 38, 0.32, 0.9); noise(0.16, 0.55, 'lowpass', 1200, 180, 0.7); },
    bonk(p) { tone('triangle', 560 * p, 330 * p, 0.1, 0.6); tone('sine', 280 * p, 190 * p, 0.2, 0.5); },
    boing(p) { tone('sine', 170 * p, 480 * p, 0.14, 0.5); tone('sine', 480 * p, 210 * p, 0.3, 0.4, { delay: 0.13 }); },
    whoosh(p) { noise(0.5, 0.3, 'bandpass', 500 * p, 2600 * p, 1.1); },
    yelp(p) { voice(420 * p, 720 * p, 300 * p, 0.55, 0.5, [[900, 5, 1], [1500, 6, 0.6], [2700, 7, 0.3]]); },
    hey(p) { voice(520 * p, 640 * p, 430 * p, 0.3, 0.45, [[1300, 5, 1], [2100, 6, 0.6]]); },
    pop(p) { noise(0.3, 0.75, 'lowpass', 3500, 250, 0.6); tone('sine', 320 * p, 70, 0.22, 0.6); },
    boost(p) { tone('triangle', 520 * p, 1250 * p, 0.16, 0.26); noise(0.25, 0.2, 'bandpass', 900, 3200, 1.5); },
    jump(p) { tone('sine', 280 * p, 760 * p, 0.28, 0.2); noise(0.35, 0.18, 'bandpass', 600, 2200, 1); },
    land(p) { tone('sine', 95, 42, 0.2, 0.5 * p); noise(0.18, 0.3 * p, 'lowpass', 900, 200, 0.7); },
    click() { tone('square', 760, 520, 0.05, 0.1); },
    go() { tone('triangle', 660, 660, 0.09, 0.28); tone('triangle', 990, 990, 0.16, 0.28, { delay: 0.1 }); },
    fanfare() {
      [72, 76, 79, 84].forEach((m, i) => { mnote(m, i * 0.1, 0.15, 'square', 0.1); mnote(m + 12, i * 0.1, 0.15, 'triangle', 0.13); });
      [72, 76, 79, 84].forEach((m) => mnote(m, 0.46, 0.75, 'triangle', 0.12));
      mnote(96, 0.46, 0.75, 'sine', 0.09);
    },
    fail() { [[58, 0, 0.3], [57, 0.32, 0.3], [56, 0.64, 0.3], [55, 0.96, 0.85]].forEach((n) => brass(n[0], n[1], n[2])); },
    crash(p) { SFX.thud(1); SFX.bonk(0.9 * p); SFX.yelp((0.9 + Math.random() * 0.3) * p); },
  };

  A.play = function (name, o) {
    if (!ctx || A.muted || ctx.state !== 'running') return;
    const f = SFX[name];
    if (!f) return;
    try { f(o && o.pitch ? o.pitch : 1); } catch (e) { /* never let a sound break the game */ }
  };
  A.setMuted = function (m) {
    A.muted = !!m;
    if (ctx) master.gain.setTargetAtTime(A.muted ? 0 : 0.85, ctx.currentTime, 0.03);
  };
  A.music = function (on) {
    if (on && !musOn) { nextT = ctx ? ctx.currentTime + 0.06 : 0; step = 0; }
    musOn = !!on;
  };

  // 4 bars in C major, eighth notes: melody, bass and sleigh bells
  const MEL = [72, 76, 79, 76, 84, 79, 76, 79, 72, 76, 79, 76, 84, 79, 76, 72,
    77, 81, 84, 81, 89, 84, 81, 84, 79, 83, 86, 83, 91, 86, 83, 79];
  const BASS = [48, 0, 55, 0, 48, 0, 55, 60, 48, 0, 55, 0, 48, 0, 55, 60,
    53, 0, 60, 0, 53, 0, 60, 65, 55, 0, 62, 0, 55, 0, 62, 67];
  function schedule() {
    if (!ctx || !musOn) return;
    const sd = 60 / bpm / 2;
    if (nextT < ctx.currentTime) nextT = ctx.currentTime + 0.02;
    while (nextT < ctx.currentTime + 0.16) {
      const i = step % 32, t = nextT - ctx.currentTime;
      if (MEL[i]) mnote(MEL[i], t, sd * 0.85, 'triangle', 0.1);
      if (BASS[i]) mnote(BASS[i], t, sd * 1.5, 'triangle', 0.15);
      bell(t, i % 2 === 0 ? 0.045 : 0.022);
      nextT += sd; step++;
    }
  }

  // st: { speed, grounded, ride, playing }
  A.update = function (dt, st) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const k = G.clamp(st.speed / 46, 0, 1);
    windG.gain.setTargetAtTime(Math.pow(k, 1.4) * (st.ride ? 0.24 : 0.1), now, 0.1);
    windF.frequency.setTargetAtTime(350 + st.speed * 28, now, 0.1);
    slideG.gain.setTargetAtTime(st.grounded && st.ride ? k * 0.09 : 0, now, 0.05);
    slideF.frequency.setTargetAtTime(1700 + st.speed * 45, now, 0.1);
    bpm = 116 + k * 60;
    music.gain.setTargetAtTime(musOn ? 0.5 : 0, now, musOn ? 0.25 : 0.08);
    schedule();
  };
})();
