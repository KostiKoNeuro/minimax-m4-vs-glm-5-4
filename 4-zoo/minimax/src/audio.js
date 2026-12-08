// Tiny synthesised sound effects (no audio files). Starts on the first key press or click.
let ctx = null, master = null, muted = false;
export function initAudio() {
  if (ctx) return;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = 0.22; master.connect(ctx.destination); } catch (e) { ctx = null; }
}
export function toggleMute() { muted = !muted; return muted; }
function tone(freq, dur, type = 'sine', vol = 0.5, slide = 0, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(dur, vol = 0.4, freq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start(ctx.currentTime + delay);
}
export const sfx = {
  trumpet() { tone(420, 0.8, 'sawtooth', 0.3, 420); tone(840, 0.7, 'sawtooth', 0.12, 500, 0.05); },
  neigh() { tone(900, 0.5, 'sawtooth', 0.2, -600); },
  honk() { tone(380, 0.16, 'square', 0.14, -80); tone(300, 0.2, 'square', 0.12, -60, 0.18); },
  quack() { tone(520, 0.12, 'sawtooth', 0.16, -160); tone(520, 0.12, 'sawtooth', 0.14, -160, 0.16); },
  chest() { for (let i = 0; i < 6; i++) noise(0.09, 0.5, 500, i * 0.16); },
  hoot() { tone(700, 0.14, 'triangle', 0.2, 300); tone(900, 0.2, 'triangle', 0.2, 300, 0.18); },
  hiss() { noise(0.8, 0.22, 5000); },
  crunch() { noise(0.3, 0.6, 900); noise(0.25, 0.5, 700, 0.2); },
  gulp() { tone(220, 0.35, 'sine', 0.5, -150); tone(90, 0.4, 'sine', 0.5, 60, 0.3); },
  burp() { tone(110, 0.5, 'sawtooth', 0.3, -40); },
  chime() { [880, 1108, 1320, 1760].forEach((f, i) => tone(f, 0.6, 'sine', 0.12, 0, i * 0.09)); },
  mimic() { tone(1200, 0.2, 'sine', 0.15, 600); tone(1800, 0.25, 'sine', 0.12, -600, 0.2); },
  step() { tone(1400, 0.05, 'sine', 0.05, -400); },
  toss() { tone(300, 0.25, 'sine', 0.12, 300); },
  ticket() { tone(1320, 0.08, 'square', 0.08); tone(1760, 0.12, 'square', 0.08, 0, 0.09); },
  shutter() { noise(0.06, 0.3, 6000); },
  peek() { tone(1500, 0.3, 'sine', 0.1, -900); },
};
