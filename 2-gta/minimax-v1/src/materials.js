// All shared materials.  Kit palettes, procedurally painted ground textures, water, emissive night windows.
import * as THREE from 'three';
import * as A from './assets.js';
import { mulberry32 } from './util.js';

/** Uniforms shared by several materials (updated once per frame by the renderer). */
export const U = { uNight: { value: 0 }, uTime: { value: 0 } };

function canvasTex(size, base, paint, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  paint(ctx, size, mulberry32(size * 7 + base.length));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(ctx, s, rng, n, cols, r0 = 0.6, r1 = 1.6, a0 = 0.05, a1 = 0.16) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = a0 + rng() * (a1 - a0);
    ctx.fillStyle = cols[(rng() * cols.length) | 0];
    const r = r0 + rng() * (r1 - r0);
    ctx.fillRect(rng() * s, rng() * s, r, r);
  }
  ctx.globalAlpha = 1;
}

const GROUND = {
  asphalt: () => canvasTex(256, '#3c3f47', (ctx, s, r) => {
    speckle(ctx, s, r, 5200, ['#555962', '#2c2f36', '#4a4e57', '#25272c'], 0.6, 1.8, 0.08, 0.3);
    for (let i = 0; i < 5; i++) {
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = '#1b1d22';
      ctx.beginPath();
      ctx.ellipse(r() * s, r() * s, 20 + r() * 40, 8 + r() * 20, r() * 3, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }),
  walk: () => canvasTex(256, '#b4b7c1', (ctx, s, r) => {
    speckle(ctx, s, r, 2600, ['#c6c9d2', '#9d9fa9', '#a9acb6'], 0.6, 1.6, 0.08, 0.22);
    ctx.strokeStyle = '#8d909b';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.moveTo(i * s / 4, 0); ctx.lineTo(i * s / 4, s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s / 4); ctx.lineTo(s, i * s / 4); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }),
  grass: () => canvasTex(256, '#5c9646', (ctx, s, r) => {
    for (let i = 0; i < 260; i++) {
      ctx.globalAlpha = 0.1 + r() * 0.1;
      ctx.fillStyle = ['#6fae55', '#4b8138', '#7bb85e', '#3f7030'][(r() * 4) | 0];
      ctx.beginPath();
      ctx.arc(r() * s, r() * s, 4 + r() * 14, 0, 7);
      ctx.fill();
    }
    speckle(ctx, s, r, 6000, ['#7fc063', '#3d6d2e', '#86c468', '#2f5a25'], 0.6, 1.5, 0.12, 0.3);
    ctx.globalAlpha = 1;
  }),
  sand: () => canvasTex(256, '#e2cd98', (ctx, s, r) => {
    speckle(ctx, s, r, 6500, ['#f0deb0', '#cdb680', '#d9c38c', '#f6e8c2'], 0.6, 1.5, 0.1, 0.3);
  }),
  wood: () => canvasTex(256, '#9a7350', (ctx, s, r) => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.18 + r() * 0.2;
      ctx.fillStyle = ['#b58a62', '#7d5a3b', '#a67c55'][(r() * 3) | 0];
      ctx.fillRect(0, (i * s) / n, s, s / n);
    }
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#4d3724';
    for (let i = 0; i < n; i++) ctx.fillRect(0, (i * s) / n, s, 2);
    for (let i = 0; i < n; i++) ctx.fillRect(((i * 97 + 40) % s), (i * s) / n, 2, s / n);
    speckle(ctx, s, r, 1500, ['#c29a72', '#6d4d31'], 0.6, 1.4, 0.08, 0.2);
    ctx.globalAlpha = 1;
  }),
  concrete: () => canvasTex(256, '#8f929a', (ctx, s, r) => {
    speckle(ctx, s, r, 4200, ['#a3a6ae', '#7b7e86', '#9a9da5', '#6f727a'], 0.6, 1.8, 0.08, 0.24);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#6a6d75';
    ctx.fillRect(0, 0, s, 2);
    ctx.fillRect(0, 0, 2, s);
    ctx.globalAlpha = 1;
  }),
};

function waterNormals() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const id = ctx.createImageData(s, s);
  const waves = [];
  const r = mulberry32(99);
  for (let i = 0; i < 14; i++) {
    const kx = Math.round((r() - 0.5) * 2 * (2 + i * 0.7)), ky = Math.round((r() - 0.5) * 2 * (2 + i * 0.7));
    if (!kx && !ky) continue;
    waves.push({ kx, ky, a: 1 / (1 + Math.hypot(kx, ky)), p: r() * 6.28 });
  }
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        const ph = (2 * Math.PI * (w.kx * x + w.ky * y)) / s + w.p;
        const cs = Math.cos(ph) * w.a;
        dx += cs * w.kx;
        dy += cs * w.ky;
      }
      const nx = -dx * 0.22, ny = -dy * 0.22, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * s + x) * 4;
      id.data[o] = (nx / l * 0.5 + 0.5) * 255;
      id.data[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      id.data[o + 2] = (nz / l * 0.5 + 0.5) * 255;
      id.data[o + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Night windows: palette cells that look like glass glow in a per-window random warm/cool colour. */
function patchWindows(mat, mask) {
  mat.emissiveMap = mask;
  mat.emissive = new THREE.Color(0xffffff);
  mat.emissiveIntensity = 1;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = U.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float seed;\nvarying float vSeed;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = seed;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vSeed;\nvarying vec3 vWPos;')
      .replace('#include <emissivemap_fragment>', `
        vec4 em = texture2D( emissiveMap, vEmissiveMapUv );
        vec2 cell = floor( vec2( dot( vWPos.xz, vec2( 0.32, 0.32 ) ), vWPos.y * 0.27 ) );
        float h = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) + vSeed * 43.17 ) * 43758.5453 );
        vec3 wc = mix( vec3( 1.0, 0.74, 0.38 ), vec3( 0.72, 0.88, 1.0 ), step( 0.62, fract( h * 7.31 ) ) );
        float on = step( 0.42 - uNight * 0.12, h );
        totalEmissiveRadiance *= em.rgb * wc * on * smoothstep( 0.3, 0.8, uNight ) * 1.8;`);
  };
  mat.customProgramCacheKey = () => 'windows';
}

export function makeMaterials() {
  const m = {};
  for (const kit of ['commercial', 'suburban', 'industrial', 'roads', 'watercraft']) {
    m[kit] = new THREE.MeshStandardMaterial({ map: A.tex(kit), vertexColors: true, roughness: 0.84, metalness: 0 });
  }
  for (const kit of ['nature', 'furniture']) {
    m[kit] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  }
  patchWindows(m.commercial, A.windowMask('commercial'));
  patchWindows(m.suburban, A.windowMask('suburban'));
  patchWindows(m.industrial, A.windowMask('industrial'));

  for (const [k, rough] of [['asphalt', 0.93], ['walk', 0.9], ['grass', 0.96], ['sand', 0.97], ['wood', 0.86], ['concrete', 0.9]]) {
    m[k] = new THREE.MeshStandardMaterial({ map: GROUND[k](), vertexColors: true, roughness: rough, metalness: 0 });
  }
  m.paint = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  m.flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
  m.metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.65 });
  m.glow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.22 });
  m.water = new THREE.MeshStandardMaterial({
    color: 0x2b7fae, roughness: 0.1, metalness: 0.15, transparent: true, opacity: 0.84,
    normalMap: waterNormals(), normalScale: new THREE.Vector2(0.55, 0.55),
  });
  m.water.normalMap.repeat.set(70, 70);
  m.carWheel = new THREE.MeshStandardMaterial({ map: A.tex('cars'), vertexColors: true, roughness: 0.85, metalness: 0 });
  return m;
}

/** Shiny body paint material with one palette cell repainted. */
export function carPaint(spec, hex) {
  const map = spec.paint && hex ? A.repaint('cars', spec.paint[0], spec.paint[1], hex) : A.tex('cars');
  return new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.36, metalness: 0.28, envMapIntensity: 1.1 });
}

/** Canvas-textured sign (emissive so it reads at night). */
export function signMaterial(draw, w = 512, h = 128, glow = 0.9) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.6 });
}
