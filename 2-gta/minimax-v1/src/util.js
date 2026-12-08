// Small math / helper toolbox shared by every module.
/** Tiny global event bus: bus.on('smash', fn) / bus.emit('smash', data). */
export const bus = {
  _h: {},
  on(evt, fn) { (this._h[evt] || (this._h[evt] = [])).push(fn); },
  emit(evt, data) { const a = this._h[evt]; if (a) for (let i = 0; i < a.length; i++) a[i](data); },
};

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
/** Frame-rate independent exponential approach of a towards b. */
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const angDiff = (from, to) => wrapPi(to - from);
export const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
export const smoothstep = (a, b, x) => smooth((x - a) / (b - a));
export const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3;
export const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2; };
export const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const dist2 = (ax, az, bx, bz) => (ax - bx) * (ax - bx) + (az - bz) * (az - bz);
export const sign = (v) => (v < 0 ? -1 : 1);

/** Deterministic PRNG. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Deterministic hash of two integers -> [0,1). */
export function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
export const rand = (rng, a, b) => a + (b - a) * rng();
export const chance = (rng, p) => rng() < p;

export function fmtMoney(n) {
  return '$' + Math.round(n).toLocaleString('en-US');
}
/** hours (float) -> "HH:MM" */
export function fmtClock(h) {
  h = ((h % 24) + 24) % 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}
export function fmtTime(sec) {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

/** Minimal coroutine helpers for scripted sequences. */
export function* wait(sec) {
  let t = 0;
  while (t < sec) { t += yield; }
}
export function* waitUntil(fn) {
  while (!fn()) yield;
}
/** Runs a generator to completion, feeding it dt every frame. `yield` pauses one frame, `yield seconds` sleeps. */
export class Coroutine {
  constructor(gen) { this.gen = gen; this.done = false; this.sleep = 0; this.first = true; }
  update(dt) {
    if (this.done) return;
    if (!this.first && this.sleep > 0) { this.sleep -= dt; if (this.sleep > 0) return; }
    this.first = false;
    const r = this.gen.next(dt);
    if (r.done) { this.done = true; return; }
    if (typeof r.value === 'number' && r.value > 0) this.sleep = r.value;
  }
}
