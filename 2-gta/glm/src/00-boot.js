import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Calypso City — Episode 1: Duchess
// ---------------------------------------------------------------------------
const VERSION = '1.0';
const DEBUG = /[?&]debug/.test(location.search);
const $ = (id) => document.getElementById(id);

// ---- math -----------------------------------------------------------------
const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrapAngle = (a) => { a = (a + PI) % TAU; if (a < 0) a += TAU; return a - PI; };
const angleDiff = (a, b) => wrapAngle(b - a);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); };
const dist2sq = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const fmtMoney = (n) => '$' + Math.max(0, Math.round(n)).toLocaleString('en-US');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

// ---- settings ---------------------------------------------------------------
const DEFAULTS = { quality: 'high', sound: 'on', voice: 'on', invert: 'off', completed: false, bestChase: 0 };
const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem('calypso.settings') || '{}')); } catch (e) { /* storage unavailable */ }
function saveSettings() { try { localStorage.setItem('calypso.settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }
const QUALITY = {
  high: { shadow: 2048, dpr: 2, peds: 44, traffic: 26, view: 700, shadows: true, lamps: true, heliLight: true },
  medium: { shadow: 1024, dpr: 1.25, peds: 30, traffic: 18, view: 520, shadows: true, lamps: true, heliLight: true },
  low: { shadow: 512, dpr: 1, peds: 16, traffic: 12, view: 420, shadows: false, lamps: false, heliLight: false },
};
let Q = QUALITY[settings.quality] || QUALITY.high;

// ---- input ------------------------------------------------------------------
const Input = {
  keys: new Set(), pressed: new Set(), mouseDX: 0, mouseDY: 0, mouseDown: false, wheel: 0,
  locked: false, wantLock: false, enabled: true,
  init(canvas) {
    addEventListener('keydown', (e) => {
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || this.mouseDown) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    addEventListener('mousedown', (e) => { if (e.button === 0) this.mouseDown = true; if (e.button === 2) this.rightDown = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; if (e.button === 2) this.rightDown = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && this.wantLock) { this.wantLock = false; Game.onPointerUnlock?.(); }
    });
    this.canvas = canvas;
  },
  requestLock() {
    if (document.pointerLockElement !== this.canvas) { this.wantLock = true; this.canvas.requestPointerLock?.(); }
  },
  releaseLock() { this.wantLock = false; if (document.pointerLockElement) document.exitPointerLock(); },
  down(code) { return this.enabled && this.keys.has(code); },
  hit(code) { return this.enabled && this.pressed.has(code); },
  axis(neg, pos) { return (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0); },
  consumeMouse() { const r = { x: this.mouseDX, y: this.mouseDY }; this.mouseDX = 0; this.mouseDY = 0; return r; },
  endFrame() { this.pressed.clear(); this.wheel = 0; this.mouseDX = 0; this.mouseDY = 0; },
};

// ---- tiny helpers -----------------------------------------------------------
function canvasTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = opts.wrap ?? THREE.RepeatWrapping;
  t.anisotropy = opts.aniso ?? 4;
  t.colorSpace = opts.colorSpace ?? THREE.SRGBColorSpace;
  if (opts.filter === 'nearest') { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; }
  return t;
}
function noiseFill(ctx, w, h, base, variance, cell = 2, seed = 1) {
  const rng = mulberry32(seed);
  for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
    const v = (rng() - 0.5) * variance;
    ctx.fillStyle = `rgb(${clamp(base[0] + v, 0, 255) | 0},${clamp(base[1] + v, 0, 255) | 0},${clamp(base[2] + v, 0, 255) | 0})`;
    ctx.fillRect(x, y, cell, cell);
  }
}
const StarPath = 'M12 1.8l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.1 5.9 20.4l1.4-6.8L2.2 8.9l6.9-.8z';
