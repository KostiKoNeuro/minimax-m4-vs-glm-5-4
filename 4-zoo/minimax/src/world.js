// Static world: sky, ground, plaza, entrance, the ten enclosures with fences, walls, props and signs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEG, R, ENCLOSURES, polar, rnd, canvasTex, noiseTex, wrapText } from './config.js';

export const ryTan = (a) => Math.atan2(-Math.cos(a * DEG), -Math.sin(a * DEG));
export const ryRad = (a) => Math.PI / 2 - a * DEG;

export const M = {};
function initMats() {
  if (M.ready) return; M.ready = true;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, ...o });
  const tex = (base, vary, rep = 1) => std(0xffffff, { map: noiseTex(base, vary, 256, rep, 2600) });
  M.grass = tex('#4f7f3a', 0.14, 30); M.path = tex('#d6c096', 0.08, 6); M.plaza = tex('#c7b596', 0.07, 5);
  M.wood = std(0x7a5230); M.trunk = std(0x6b4a2e); M.hillA = std(0x3d6a5c, { flatShading: true }); M.hillB = std(0x54508a, { flatShading: true });
  M.leaf = std(0x4f9a3c, { flatShading: true }); M.leafDark = std(0x2f6e3a, { flatShading: true }); M.leafDry = std(0x9aa544, { flatShading: true });
  M.rock = std(0x8a8478, { flatShading: true }); M.rockRed = std(0x9a5a44, { flatShading: true }); M.stone = tex('#b7a988', 0.1, 3);
  M.wallAlien = std(0x3a4170, { metalness: 0.3, roughness: 0.6, emissive: 0x0c1030, emissiveIntensity: 0.6 });
  M.metal = std(0x8d97a8, { metalness: 0.8, roughness: 0.35 });
  M.glass = std(0x9fe8ff, { transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false });
  M.neonC = std(0x000000, { emissive: 0x4ff0ff, emissiveIntensity: 2.2 });
  M.neonM = std(0x000000, { emissive: 0xff4fd8, emissiveIntensity: 2.2 });
  M.neonG = std(0x000000, { emissive: 0x7dff6a, emissiveIntensity: 2.0 });
  M.neonO = std(0x000000, { emissive: 0xffa040, emissiveIntensity: 2.2 });
  M.water = std(0x2f7fbf, { transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0.3 });
  M.swampWater = std(0x3d6b52, { transparent: true, opacity: 0.85, roughness: 0.2, metalness: 0.2 });
  M.ice = std(0xdff4ff, { roughness: 0.25, flatShading: true });
  M.mirror = std(0xdfe8f5, { metalness: 1, roughness: 0.05 });
  M.mud = tex('#6b4e36', 0.15, 2);
  M.savanna = tex('#c9b25c', 0.12, 3); M.meadow = tex('#6fa548', 0.12, 3); M.jungle = tex('#3f7f3a', 0.14, 3);
  M.void = std(0x1b2150, { emissive: 0x0a1250, emissiveIntensity: 0.7, roughness: 0.4 });
  M.cragGround = tex('#a8684a', 0.16, 3); M.gulpGround = tex('#8a4fa0', 0.14, 3); M.darkGround = tex('#2c3040', 0.14, 3);
  M.snow = tex('#eef6ff', 0.05, 3);
  M.white = std(0xf4f4f4); M.red = std(0xd9463a); M.yellow = std(0xf2c230); M.blue = std(0x3b7fd9); M.black = std(0x1c1c22);
  M.bulb = std(0x000000, { emissive: 0xffe2a0, emissiveIntensity: 3 });
  M.pink = std(0xff9ec4);
}

export class Batch {
  constructor() { this.map = new Map(); this.e = new THREE.Euler(); this.q = new THREE.Quaternion(); }
  add(mat, geo, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    this.e.set(rx, ry, rz, 'YXZ'); this.q.setFromEuler(this.e);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz)));
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
    return this;
  }
  box(mat, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) { return this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, ry, rx, rz); }
  cyl(mat, rt, rb, h, x, y, z, seg = 8, rx = 0, rz = 0) { return this.add(mat, new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, 0, rx, rz); }
  cone(mat, r, h, x, y, z, seg = 6, ry = 0) { return this.add(mat, new THREE.ConeGeometry(r, h, seg), x, y, z, ry); }
  ball(mat, r, x, y, z, sx = 1, sy = 1, sz = 1) { return this.add(mat, new THREE.IcosahedronGeometry(r, 1), x, y, z, 0, 0, 0, sx, sy, sz); }
  rock(mat, r, x, y, z, sy = 0.7) {
    const g = new THREE.DodecahedronGeometry(r, 0); g.rotateY(rnd(6.28)); g.rotateX(rnd(0.6));
    return this.add(mat, g, x, y, z, 0, 0, 0, 1, sy, rnd(0.8, 1.2));
  }
  build(parent) {
    for (const [mat, list] of this.map) {
      const m = new THREE.Mesh(mergeGeometries(list, false), mat);
      m.castShadow = !mat.transparent; m.receiveShadow = true; parent.add(m);
    }
    this.map.clear();
  }
}

function sectorGeo(r0, r1, a0, a1, segs, y = 0) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const a = (a0 + (a1 - a0) * i / segs) * DEG;
    for (const r of [r0, r1]) { const x = r * Math.cos(a), z = r * Math.sin(a); pos.push(x, y, z); uv.push(x / 7, z / 7); }
  }
  for (let i = 0; i < segs; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function tree(B, x, z, kind = 'round', s = 1) {
  if (kind === 'acacia') {
    B.cyl(M.trunk, 0.16 * s, 0.26 * s, 3.4 * s, x, 1.7 * s, z, 6);
    B.ball(M.leafDry, 2.3 * s, x, 3.6 * s, z, 1, 0.2, 1); B.ball(M.leafDry, 1.5 * s, x + 1.0 * s, 3.2 * s, z + 0.5 * s, 1, 0.2, 1);
  } else if (kind === 'pine') {
    B.cyl(M.trunk, 0.14 * s, 0.2 * s, 1.2 * s, x, 0.6 * s, z, 6);
    B.cone(M.leafDark, 1.3 * s, 2.4 * s, x, 2.0 * s, z, 7); B.cone(M.leafDark, 1.0 * s, 2.0 * s, x, 3.3 * s, z, 7);
  } else {
    B.cyl(M.trunk, 0.18 * s, 0.26 * s, 2.2 * s, x, 1.1 * s, z, 6);
    B.ball(M.leaf, 1.5 * s, x, 3.0 * s, z, 1, 0.9, 1); B.ball(M.leaf, 1.0 * s, x + 0.8 * s, 2.5 * s, z - 0.4 * s, 1, 0.9, 1);
  }
}

function signTexture(e) {
  const alien = e.kind === 'alien';
  const acc = alien ? '#62f4ff' : '#ffd76a', dcol = alien ? '#ff7ab8' : '#ffb07a';
  return canvasTex(1024, 760, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    if (alien) { gr.addColorStop(0, '#0a1030'); gr.addColorStop(1, '#22104a'); } else { gr.addColorStop(0, '#27452a'); gr.addColorStop(1, '#182c1c'); }
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = acc; g.lineWidth = 8; g.strokeRect(16, 16, w - 32, h - 32);
    g.textBaseline = 'top';
    g.fillStyle = acc; g.font = '900 84px "Trebuchet MS", Verdana, sans-serif';
    g.fillText(e.name, 46, 38, w - 260);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = i < e.level ? dcol : 'rgba(255,255,255,0.15)';
      g.beginPath(); g.arc(w - 70 - (4 - i) * 34, 80, 13, 0, 7); g.fill();
    }
    g.fillStyle = '#dfe8ff'; g.font = 'italic 36px Georgia, serif'; g.fillText(e.sub, 50, 132, w - 100);
    const row = (label, text, col, y0, size = 37) => {
      g.fillStyle = acc; g.font = '700 24px "Trebuchet MS", Verdana, sans-serif'; g.fillText(label, 50, y0);
      g.fillStyle = col; g.font = `600 ${size}px "Trebuchet MS", Verdana, sans-serif`;
      return wrapText(g, text, 50, y0 + 32, w - 100, size + 8, 3);
    };
    let y = 196; y = row('HOME PLANET', e.home, '#ffffff', y);
    y += 14; y = row('EATS', e.eats, '#ffffff', y);
    y += 14; row('WHY IT IS DANGEROUS', e.danger, dcol, y, 35);
  });
}

function textPlane(text, sub, w, h, bg, fg) {
  const t = canvasTex(1024, Math.round(1024 * h / w), (g, cw, ch) => {
    g.fillStyle = bg; g.fillRect(0, 0, cw, ch);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, cw - 16, ch - 16);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${Math.round(ch * (sub ? 0.42 : 0.6))}px "Trebuchet MS", Verdana, sans-serif`;
    g.fillText(text, cw / 2, ch * (sub ? 0.38 : 0.52), cw - 60);
    if (sub) { g.font = `600 ${Math.round(ch * 0.2)}px Georgia, serif`; g.fillText(sub, cw / 2, ch * 0.76, cw - 60); }
  });
  return new THREE.MeshBasicMaterial({ map: t });
}

const POSTERS = [
  { name: 'VELORA-9', sub: 'home of the Glimmerwing', tag: 'Four light-years away. Bring sunglasses.', planet: 'ring', bg0: '#0b1240', bg1: '#3a1466', acc: '#62f4ff', c0: '#d8fbff', c1: '#2aa8d8' },
  { name: 'BOULDRA-7', sub: 'home of the Cragchew', tag: 'A planet with a bite taken out of it.', planet: 'craters', bg0: '#3a1a10', bg1: '#7a3a1a', acc: '#ffa040', c0: '#e0a070', c1: '#8a4a2a' },
  { name: 'MIRRORA', sub: 'home of the Echomim', tag: 'Say something. It will say it back.', planet: 'mirror', bg0: '#2a1040', bg1: '#6a2a7a', acc: '#ff7ab8', c0: '#f0d8ff', c1: '#a060d0' },
  { name: 'HOLLOWBELLY', sub: 'home of the Gulp', tag: 'Now 40% smaller. It ate the rest.', planet: 'gulp', bg0: '#10301a', bg1: '#2a5a2a', acc: '#7dff6a', c0: '#c8ffb0', c1: '#3a9a4a' },
  { name: 'NULL-4', sub: 'home of the Peekaboo', tag: 'You have not seen this poster.', planet: 'null', bg0: '#101018', bg1: '#202030', acc: '#9aa0c0', c0: '#404050', c1: '#202030' },
];
function posterTexture(p) {
  return canvasTex(512, 720, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, p.bg0); gr.addColorStop(1, p.bg1);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = 'rgba(255,255,255,' + rnd(0.15, 0.8).toFixed(2) + ')'; g.fillRect(rnd(w), rnd(h * 0.66), 2, 2); }
    g.strokeStyle = p.acc; g.lineWidth = 8; g.strokeRect(14, 14, w - 28, h - 28);
    const cx = w / 2, cy = 215, r = 118;
    if (p.planet === 'null') { g.setLineDash([14, 12]); g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); g.setLineDash([]); }
    else {
      const pg = g.createRadialGradient(cx - 40, cy - 45, 10, cx, cy, r); pg.addColorStop(0, p.c0); pg.addColorStop(1, p.c1);
      g.fillStyle = pg; g.beginPath();
      if (p.planet === 'gulp') { g.moveTo(cx, cy); g.arc(cx, cy, r, 0.55, 6.283 - 0.55); g.closePath(); } else g.arc(cx, cy, r, 0, 7);
      g.fill();
      if (p.planet === 'ring') { g.strokeStyle = p.c1; g.lineWidth = 12; g.beginPath(); g.ellipse(cx, cy, r * 1.55, r * 0.34, -0.35, 0, 7); g.stroke(); }
      if (p.planet === 'craters') { g.fillStyle = 'rgba(0,0,0,0.22)'; for (const [dx, dy, rr] of [[-40, -30, 26], [35, 20, 34], [-15, 55, 18], [50, -50, 14]]) { g.beginPath(); g.arc(cx + dx, cy + dy, rr, 0, 7); g.fill(); } }
      if (p.planet === 'mirror') { g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(cx, cy, r, -1.57, 1.57); g.closePath(); g.fill(); }
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = p.acc; g.font = '900 64px "Trebuchet MS", Verdana, sans-serif'; g.fillText(p.name, cx, 425, w - 70);
    g.fillStyle = '#ffffff'; g.font = 'italic 600 31px Georgia, serif'; g.fillText(p.sub, cx, 482, w - 70);
    g.fillStyle = '#dfe8ff'; g.font = '600 30px "Trebuchet MS", Verdana, sans-serif';
    wrapText(g, p.tag, cx, 560, w - 90, 38, 3);
  });
}

function skyDome() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x141a4a) }, mid: { value: new THREE.Color(0x7a4f96) }, low: { value: new THREE.Color(0xf59a62) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, mid, low; varying vec3 vD;
      void main(){ float h = normalize(vD).y; vec3 c = mix(mid, top, smoothstep(0.02, 0.65, h)); c = mix(c, low, smoothstep(0.16, -0.04, h));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), mat));
  const sp = [];
  for (let i = 0; i < 700; i++) {
    const a = rnd(6.283), y = rnd(0.12, 1), r = Math.sqrt(1 - y * y);
    sp.push(r * Math.cos(a) * 400, y * 400, r * Math.sin(a) * 400);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  g.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false })));
  const planet = new THREE.Mesh(new THREE.SphereGeometry(26, 24, 16), new THREE.MeshBasicMaterial({ color: 0xe0a070, fog: false }));
  planet.position.set(-190, 150, -300); g.add(planet);
  const ring = new THREE.Mesh(new THREE.RingGeometry(34, 52, 48), new THREE.MeshBasicMaterial({ color: 0xf4d9b0, fog: false, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
  ring.position.copy(planet.position); ring.rotation.set(1.25, 0.3, 0.2); g.add(ring);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(8, 16, 12), new THREE.MeshBasicMaterial({ color: 0xbfd0ff, fog: false }));
  moon.position.set(160, 210, -250); g.add(moon);
  return g;
}

export function buildWorld(scene, renderer) {
  initMats();
  const B = new Batch();
  const api = { anim: [], rocks: [], cones: [], signs: [], holo: null, fountain: null };
  const flat = (geo, mat, y, parent = scene) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true; parent.add(m); return m; };
  const P = (r, a) => polar(r, a);

  // ---- ground
  flat(new THREE.CircleGeometry(330, 64), M.grass, -0.03);
  flat(new THREE.RingGeometry(R.pathIn, R.pathOut, 96, 1), M.path, 0.0);
  flat(new THREE.CircleGeometry(R.pathIn, 64), M.plaza, 0.01);
  const ave = flat(new THREE.PlaneGeometry(6, 30), M.path, 0.012); ave.position.z = 30;
  // distant hills hide the edge of the world
  for (let i = 0; i < 44; i++) { const a = i / 44 * 360 + rnd(-4, 4), r = rnd(150, 215), h = rnd(14, 46), p = P(r, a); B.cone(i % 2 ? M.hillA : M.hillB, rnd(28, 60), h, p.x, h / 2 - 1, p.z, 7, rnd(3)); }
  const disc = (mat, r, x, z, y = 0.04, sx = 1, sz = 1) => { const m = flat(new THREE.CircleGeometry(r, 28), mat, y); m.position.x = x; m.position.z = z; m.scale.set(sx, sz, 1); return m; };

  // ---- sky + light
  const sky = skyDome(); scene.add(sky); api.sky = sky;
  // image-based lighting from the dusk sky: gives the mirrors, glass, water and metal something to reflect
  if (renderer) {
    const pm = new THREE.PMREMGenerator(renderer), env = new THREE.Scene(); env.add(skyDome());
    scene.environment = pm.fromScene(env, 0, 1, 1000).texture; scene.environmentIntensity = 0.75; pm.dispose();
  }
  scene.fog = new THREE.Fog(0xd98a6a, 60, 300);
  scene.add(new THREE.HemisphereLight(0xc4ccff, 0x6a5a50, 1.7));
  const sun = new THREE.DirectionalLight(0xffd9ae, 2.6); sun.position.set(-42, 40, 26); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 150;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8fa8ff, 0.55); fill.position.set(40, 22, -34); scene.add(fill);   // cool fill light for the shaded sides

  // ---- plaza
  B.cyl(M.stone, 4.2, 4.4, 0.55, 0, 0.275, 0, 28); disc(M.water, 3.9, 0, 0, 0.5);
  B.cyl(M.stone, 0.5, 0.7, 2.2, 0, 1.1, 0, 10);
  const holo = new THREE.Group(); holo.position.set(0, 4.3, 0); scene.add(holo); api.holo = holo;
  holo.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), new THREE.MeshBasicMaterial({ color: 0x66f0ff, wireframe: true, transparent: true, opacity: 0.8 })));
  const hr = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.05, 6, 48), M.neonM); hr.rotation.x = 1.2; holo.add(hr);
  const pl = new THREE.PointLight(0x66ccff, 40, 22, 1.6); pl.position.set(0, 4.3, 0); scene.add(pl);
  api.anim.push((dt, t) => { holo.rotation.y = t * 0.5; hr.rotation.z = t * 0.8; holo.position.y = 4.3 + Math.sin(t * 1.3) * 0.15; });
  for (let i = 0; i < 10; i++) { const p = P(10.0, i * 36 + 18); B.cyl(M.metal, 0.06, 0.09, 3.4, p.x, 1.7, p.z, 6); B.ball(M.bulb, 0.24, p.x, 3.55, p.z); }
  for (let i = 0; i < 6; i++) { const a = i * 60 + 30; const p = P(8.0, a); tree(B, p.x, p.z, i % 2 ? 'round' : 'pine', 1.0); }
  for (let i = 0; i < 4; i++) {
    const a = i * 90 + 45, p = P(6.4, a), ry = ryTan(a) + Math.PI;
    B.box(M.wood, 1.8, 0.1, 0.5, p.x, 0.5, p.z, ry); B.box(M.wood, 1.8, 0.5, 0.08, p.x - Math.cos(a * DEG) * 0.24, 0.8, p.z - Math.sin(a * DEG) * 0.24, ry);
    B.box(M.metal, 0.08, 0.5, 0.45, p.x + Math.sin(a * DEG) * 0.8, 0.25, p.z - Math.cos(a * DEG) * 0.8, ry); B.box(M.metal, 0.08, 0.5, 0.45, p.x - Math.sin(a * DEG) * 0.8, 0.25, p.z + Math.cos(a * DEG) * 0.8, ry);
  }
  const k = P(7.6, 240); B.box(M.white, 2.0, 1.1, 1.4, k.x, 0.55, k.z, ryTan(240)); B.box(M.pink, 2.4, 0.14, 1.8, k.x, 2.3, k.z, ryTan(240));
  B.cyl(M.white, 0.08, 0.08, 1.1, k.x, 1.7, k.z, 6); B.cone(M.yellow, 0.45, 1.0, k.x, 3.1, k.z, 10); B.ball(M.pink, 0.42, k.x, 3.55, k.z); B.ball(M.white, 0.32, k.x, 3.95, k.z);

  // ---- entrance: gate, booth, queue rails, saucers
  for (const sx of [-1, 1]) {
    B.box(M.stone, 0.8, 5.2, 0.8, sx * 3.75, 2.6, 17.2); B.ball(M.bulb, 0.34, sx * 3.75, 5.5, 17.2);
    B.box(M.wood, 1.8, 1.2, 0.12, sx * 2.5, 0.6, 16.8, 0, 0, 0); B.box(M.wood, 1.8, 0.12, 0.12, sx * 2.5, 1.1, 16.8);
  }
  B.box(M.stone, 8.4, 1.2, 0.9, 0, 5.3, 17.2);
  const gs = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 1.05), textPlane('THE ZOO OF EVERYTHING', 'Earth & five other planets · open daily', 7.0, 1.05, '#1b2a4a', '#ffe08a'));
  gs.position.set(0, 5.3, 17.67); scene.add(gs);
  const gs2 = gs.clone(); gs2.position.z = 16.73; gs2.rotation.y = Math.PI; scene.add(gs2);
  const BX = 3.2, BZ = 27.5;   // ticket booth (its window faces the queue on the -x side)
  B.box(M.white, 2.2, 1.1, 2.2, BX, 0.55, BZ); B.box(M.red, 2.7, 0.2, 2.7, BX, 2.75, BZ); B.cone(M.red, 2.0, 1.2, BX, 3.45, BZ, 4, Math.PI / 4);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.cyl(M.metal, 0.06, 0.06, 1.6, BX + dx * 1.0, 1.9, BZ + dz * 1.0, 6);
  B.box(M.bulb, 0.06, 0.7, 1.2, BX - 1.12, 1.75, BZ);
  const ts = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.55), textPlane('TICKETS', null, 2.0, 0.55, '#b3261e', '#fff3c4'));
  ts.position.set(BX - 1.14, 2.45, BZ); ts.rotation.y = -Math.PI / 2; scene.add(ts);
  // queue rails on both sides of the line
  for (let i = 0; i < 8; i++) { B.cyl(M.metal, 0.04, 0.04, 1.0, 0.45, 0.5, 27.6 + i * 1.25, 6); B.cyl(M.metal, 0.04, 0.04, 1.0, 2.15, 0.5, 29.4 + i * 1.25, 6); }
  B.box(M.red, 0.05, 0.05, 8.9, 0.45, 0.95, 32.0); B.box(M.red, 0.05, 0.05, 8.9, 2.15, 0.95, 33.8);
  for (const [sx, sz] of [[-13, 41], [-3, 44], [9, 42]]) {
    const s = new THREE.Group(); s.position.set(sx, 1.4, sz); scene.add(s);
    const b = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 12), M.metal); b.scale.y = 0.2; b.castShadow = true; s.add(b);
    const d = new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 10, 0, 6.3, 0, 1.6), M.glass); d.position.y = 0.3; s.add(d);
    for (let i = 0; i < 8; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), i % 2 ? M.neonC : M.neonM); l.position.set(Math.cos(i * 0.785) * 2.8, -0.05, Math.sin(i * 0.785) * 2.8); s.add(l); }
    api.anim.push((dt, t) => { s.position.y = 1.4 + Math.sin(t * 0.9 + sx) * 0.25; s.rotation.y = t * 0.2 + sx; });
  }
  for (let i = 0; i < 18; i++) { const p = P(rnd(31.5, 48), rnd(44, 136)); if (Math.abs(p.x) < 7.5) continue; tree(B, p.x, p.z, i % 3 ? 'round' : 'pine', rnd(0.9, 1.5)); }
  // travel posters for the alien home planets on the avenue walls (left: 100 deg, right: 80 deg)
  POSTERS.forEach((po, i) => {
    const left = i < 3, a = left ? 100 : 80, r = left ? 19.4 + i * 3.4 : 20.2 + (i - 3) * 3.4, sgn = left ? 1 : -1, p = P(r, a);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.4), new THREE.MeshBasicMaterial({ map: posterTexture(po) }));
    m.position.set(p.x + sgn * Math.sin(a * DEG) * 0.33, 1.62, p.z - sgn * Math.cos(a * DEG) * 0.33);
    m.rotation.y = left ? Math.PI - a * DEG : -a * DEG; scene.add(m);
  });

  // ---- enclosures
  const groundMat = { savanna: M.savanna, glim: M.void, elephants: M.meadow, crag: M.cragGround, penguins: M.snow, mim: M.mirror, primates: M.jungle, gulp: M.gulpGround, swamp: M.meadow, peek: M.darkGround };
  for (const e of ENCLOSURES) {
    const alien = e.kind === 'alien';
    // sectorGeo is already built in the XZ plane (y up), so it is added without the flat() rotation
    const terr = new THREE.Mesh(sectorGeo(R.fence, R.back, e.a0, e.a1, 14, 0.02), groundMat[e.id]); terr.receiveShadow = true; scene.add(terr);
    const wallM = alien ? M.wallAlien : M.stone, glow = { glim: M.neonC, crag: M.neonO, mim: M.neonM, gulp: M.neonG, peek: M.neonC }[e.id];
    // back wall + side walls
    const n = Math.round((e.a1 - e.a0) * DEG * R.back / 2.6);
    for (let i = 0; i < n; i++) {
      const a = e.a0 + (e.a1 - e.a0) * (i + 0.5) / n, p = P(R.back + 0.3, a), seg = (e.a1 - e.a0) * DEG * (R.back + 0.3) / n + 0.1;
      B.box(wallM, seg, 3.6, 0.7, p.x, 1.8, p.z, ryTan(a)); if (alien) B.box(glow, seg, 0.1, 0.74, p.x, 3.0, p.z, ryTan(a));
    }
    for (const a of [e.a0, e.a1]) { const p = P((R.fence + R.back) / 2 + 0.2, a); B.box(wallM, 0.6, 3.0, R.back - R.fence + 0.6, p.x, 1.5, p.z, ryRad(a)); }
    // front fence
    const fn = Math.round((e.a1 - e.a0) * DEG * R.fence / 2.1);
    for (let i = 0; i <= fn; i++) {
      const a = e.a0 + (e.a1 - e.a0) * i / fn, p = P(R.fence, a);
      if (e.fence === 'wood') B.box(M.wood, 0.16, 1.3, 0.16, p.x, 0.65, p.z, ryTan(a)); else B.box(M.metal, 0.12, 1.7, 0.12, p.x, 0.85, p.z, ryTan(a));
    }
    for (let i = 0; i < fn; i++) {
      const a = e.a0 + (e.a1 - e.a0) * (i + 0.5) / fn, p = P(R.fence, a), seg = (e.a1 - e.a0) * DEG * R.fence / fn;
      if (e.fence === 'wood') { B.box(M.wood, seg, 0.13, 0.08, p.x, 1.1, p.z, ryTan(a)); B.box(M.wood, seg, 0.13, 0.08, p.x, 0.55, p.z, ryTan(a)); }
      else { B.box(M.glass, seg - 0.1, 1.4, 0.05, p.x, 0.85, p.z, ryTan(a)); B.box(glow, seg, 0.07, 0.12, p.x, 1.62, p.z, ryTan(a)); }
    }
    // sign
    const sa = e.a0 + 3.4, sp = P(R.fence - 0.35, sa), sry = ryTan(sa);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.63), new THREE.MeshBasicMaterial({ map: signTexture(e) }));
    sign.position.set(sp.x, 1.52, sp.z); sign.rotation.y = sry; scene.add(sign); api.signs.push(sign);
    B.box(M.wood, 2.34, 1.77, 0.08, sp.x + Math.cos(sa * DEG) * 0.05, 1.52, sp.z + Math.sin(sa * DEG) * 0.05, sry);
    for (const o of [-0.95, 0.95]) B.box(M.wood, 0.12, 0.75, 0.12, sp.x - Math.sin(sa * DEG) * o, 0.375, sp.z + Math.cos(sa * DEG) * o, sry);
    // gap planting between enclosures
    if (e.id !== 'peek') { const gp = P(21, e.a1 + 2); tree(B, gp.x, gp.z, alien ? 'pine' : 'round', 1.2); const gp2 = P(26, e.a1 + 2); tree(B, gp2.x, gp2.z, alien ? 'pine' : 'round', 1.5); }   // (the gap after the Peekaboo is the avenue)
  }

  // ---- enclosure props
  const at = (id, r, a) => { const e = ENCLOSURES.find((x) => x.id === id); return P(r, e.a0 + (e.a1 - e.a0) * a); };
  let p;
  for (const [r, a] of [[25, 0.2], [27, 0.55], [24, 0.85]]) { p = at('savanna', r, a); tree(B, p.x, p.z, 'acacia', rnd(1, 1.3)); }
  for (const [r, a] of [[27.5, 0.35], [26, 0.75], [22, 0.15]]) { p = at('savanna', r, a); B.rock(M.rock, rnd(0.4, 0.8), p.x, 0.3, p.z); }
  p = at('savanna', 21.5, 0.55); disc(M.water, 2.2, p.x, p.z, 0.05, 1.3, 0.8);
  for (const [r, a] of [[26, 0.25], [27, 0.7], [23.5, 0.5], [25, 0.92]]) { p = at('elephants', r, a); tree(B, p.x, p.z, 'round', 1.3); }
  p = at('elephants', 21, 0.6); disc(M.mud, 2.6, p.x, p.z, 0.045, 1.2, 0.8);
  for (const [r, a] of [[26.5, 0.3], [25, 0.8], [22.5, 0.2]]) { p = at('primates', r, a); tree(B, p.x, p.z, 'round', 1.4); }
  p = at('primates', 23.5, 0.55);
  for (const [dx, dz] of [[-1.6, -1.2], [1.6, -1.2], [-1.6, 1.2], [1.6, 1.2]]) B.cyl(M.wood, 0.1, 0.1, 3.4, p.x + dx, 1.7, p.z + dz, 6);
  B.box(M.wood, 3.6, 0.14, 2.8, p.x, 1.7, p.z); B.box(M.wood, 2.2, 0.14, 1.6, p.x, 3.2, p.z);
  for (const [r, a] of [[22, 0.55], [26, 0.3], [27.5, 0.7]]) { p = at('swamp', r, a); tree(B, p.x, p.z, 'round', 1.2); }
  p = at('swamp', 22.8, 0.5); disc(M.swampWater, 5.2, p.x, p.z, 0.05, 1.25, 0.85);
  for (let i = 0; i < 26; i++) { p = at('swamp', rnd(19.5, 27), rnd(0.15, 0.85)); B.cyl(M.leafDark, 0.03, 0.05, rnd(0.8, 1.6), p.x, 0.6, p.z, 4); }
  p = at('penguins', 22.6, 0.5); disc(M.water, 4.2, p.x, p.z, 0.05, 1.2, 0.85);
  for (const [r, a, s] of [[27.5, 0.25, 2.2], [27.8, 0.6, 1.6], [26.5, 0.85, 1.3], [19.5, 0.9, 0.9]]) { p = at('penguins', r, a); B.box(M.ice, s, s * 0.8, s, p.x, s * 0.4, p.z, rnd(3), 0, 0); }
  for (const [r, a] of [[27, 0.2], [26.5, 0.8], [22, 0.9]]) { p = at('crag', r, a); B.rock(M.rockRed, rnd(1.0, 1.7), p.x, 0.6, p.z, 0.9); }
  for (let i = 0; i < 8; i++) {
    p = at('crag', rnd(19.5, 27), rnd(0.15, 0.85));
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rnd(0.45, 0.8), 0), M.rock); m.position.set(p.x, 0.3, p.z); m.rotation.set(rnd(3), rnd(3), 0); m.castShadow = true; scene.add(m);
    api.rocks.push({ mesh: m, s: 1, x: p.x, z: p.z });
  }
  let crystalN = 0;
  for (const [r, a, h] of [[26, 0.2, 3.5], [27, 0.5, 4.5], [25.5, 0.8, 3], [22, 0.88, 2.2], [20, 0.12, 1.8], [24, 0.45, 2.6]]) { p = at('glim', r, a); B.cone(crystalN++ % 2 ? M.neonC : M.neonM, 0.45, h, p.x, h / 2, p.z, 5, rnd(3)); }
  for (const [r, a] of [[27.6, 0.3], [27.6, 0.7]]) {
    p = at('glim', r, a); const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.06, 6, 40), M.neonC); ring.position.set(p.x, 3.6, p.z); scene.add(ring);
    api.anim.push((dt, t) => { ring.rotation.set(t * 0.6, t * 0.4, 0); });
  }
  for (const [r, a] of [[27.5, 0.2], [27.5, 0.5], [27.5, 0.8], [24, 0.9]]) { p = at('mim', r, a); B.box(M.mirror, 2.4, 3.6, 0.12, p.x, 1.8, p.z, ryTan(a) + rnd(-0.5, 0.5)); }
  for (const [r, a, h] of [[26, 0.2, 3.2], [27, 0.55, 4.2], [25, 0.85, 2.8], [21, 0.9, 2.0]]) { p = at('peek', r, a); B.box(M.black, 0.9, h, 0.5, p.x, h / 2, p.z, rnd(3), 0, rnd(-0.06, 0.06)); }
  for (const [r, a] of [[26.5, 0.25], [27, 0.75]]) { p = at('gulp', r, a); B.ball(M.neonM, 0.5, p.x, 0.9, p.z, 1, 1.6, 1); }
  p = at('gulp', 26.5, 0.5); const jr = ryTan(ENCLOSURES.find((x) => x.id === 'gulp').a0 + 14);
  B.box(M.yellow, 2.6, 0.7, 1.4, p.x, 0.75, p.z, jr); B.box(M.yellow, 1.3, 0.6, 1.3, p.x - Math.sin(jr) * 0.3, 1.4, p.z - Math.cos(jr) * 0.3, jr);
  for (const [dx, dz] of [[-0.9, -0.75], [0.9, -0.75], [-0.9, 0.75], [0.9, 0.75]]) B.cyl(M.black, 0.36, 0.36, 0.3, p.x + Math.cos(jr) * dx + Math.sin(jr) * dz, 0.36, p.z - Math.sin(jr) * dx + Math.cos(jr) * dz, 10, 0, Math.PI / 2);
  for (const [r, a] of [[22, 0.3], [23.5, 0.72]]) {
    p = at('gulp', r, a); const c = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 8), M.red); c.position.set(p.x, 0.35, p.z); c.castShadow = true; scene.add(c);
    api.cones.push({ mesh: c, x: p.x, z: p.z, eaten: false });
  }
  B.build(scene);
  return api;
}
