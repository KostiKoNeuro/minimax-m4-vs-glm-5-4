// Asset loading: packs (base64 inside plain scripts) -> textures, baked meshes, vehicles, characters.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = window.__PS_BASE || (() => {
  const s = document.currentScript && document.currentScript.src;
  return s ? s.replace(/[^/]*$/, '') : 'assets/';
})();

const raw = {};        // key -> ArrayBuffer (.glb) | HTMLImageElement (.png)
const texCache = {};
const geoCache = {};
const carCache = {};
const charCache = {};
const paintCache = new Map();

export const KIT_SCALE = {
  commercial: 12, suburban: 11, industrial: 12, roads: 13, watercraft: 6, nature: 13, furniture: 10,
  cars: 1.55, chars: 2.25,
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

function b64ToBuffer(b64) {
  const bin = atob(b64);
  const n = bin.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export async function loadAll(onProgress = () => {}) {
  const index = window.__PS_PACK_INDEX || [{ name: 'vehicles', bytes: 1 }, { name: 'city', bytes: 1 }, { name: 'nature', bytes: 1 }];
  const total = index.reduce((a, p) => a + p.bytes, 0) || 1;
  let done = 0;
  for (const p of index) {
    await loadScript(BASE + 'packs/' + p.name + '.js');
    done += p.bytes;
    onProgress(0.6 * done / total);
    await new Promise((r) => setTimeout(r, 0));
  }
  const packs = window.__PS_PACKS || {};
  const keys = [];
  for (const p of Object.values(packs)) for (const k of Object.keys(p)) keys.push(k);
  let i = 0;
  for (const pack of Object.values(packs)) {
    for (const [key, b64] of Object.entries(pack)) {
      if (key.endsWith('.png')) {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode().catch(() => {});
        raw[key] = img;
      } else {
        raw[key] = b64ToBuffer(b64);
      }
      i++;
      if (i % 24 === 0) {
        onProgress(0.6 + 0.3 * i / keys.length);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }
  window.__PS_PACKS = null;
  onProgress(0.92);
}

// ------------------------------------------------------------------ textures
function finishTexture(t, srgb = true) {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Palette texture of a kit, e.g. tex('commercial'). */
export function tex(kit) {
  if (!texCache[kit]) {
    const img = raw[kit + '/colormap.png'];
    if (!img) throw new Error('no texture for kit ' + kit);
    texCache[kit] = finishTexture(new THREE.Texture(img));
  }
  return texCache[kit];
}

export function hasTex(kit) {
  return !!raw[kit + '/colormap.png'];
}

export function colormapCanvas(kit) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  c.getContext('2d').drawImage(raw[kit + '/colormap.png'], 0, 0);
  return c;
}

/** White where the palette texel is "glass" (blue-dominant): used as night-window emissive mask. */
export function windowMask(kit) {
  const key = '__mask_' + kit;
  if (texCache[key]) return texCache[key];
  const c = colormapCanvas(kit);
  const ctx = c.getContext('2d');
  const id = ctx.getImageData(0, 0, 512, 512);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const glass = b > r + 0.07 && b > g + 0.02 && b > 0.42;
    d[i] = d[i + 1] = d[i + 2] = glass ? 255 : 0;
    d[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  texCache[key] = finishTexture(new THREE.CanvasTexture(c), false);
  return texCache[key];
}

function shade(hex, k) {
  const c = new THREE.Color(hex);
  const t = k > 0 ? new THREE.Color(0xffffff) : new THREE.Color(0x000000);
  return '#' + c.lerp(t, Math.abs(k)).getHexString();
}

/** Copy of a kit palette with one 32x128 cell repainted as a vertical gradient (vehicle paint). */
export function repaint(kit, col, row, hex) {
  const key = kit + ':' + col + ':' + row + ':' + hex;
  if (paintCache.has(key)) return paintCache.get(key);
  const c = colormapCanvas(kit);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, row * 128, 0, (row + 1) * 128);
  g.addColorStop(0, shade(hex, 0.1));
  g.addColorStop(1, shade(hex, -0.24));
  ctx.fillStyle = g;
  ctx.fillRect(col * 32, row * 128, 32, 128);
  const t = finishTexture(new THREE.CanvasTexture(c));
  paintCache.set(key, t);
  return t;
}

// ------------------------------------------------------------------ baked GLB
function parseGlb(buf) {
  const dv = new DataView(buf);
  let off = 12, json = null, bin = null;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = { buf, off: off + 8, len };
    off += 8 + len;
  }
  return { json, bin };
}

function readAttr(json, bin, idx, Type, comps, stride) {
  const a = json.accessors[idx];
  const bv = json.bufferViews[a.bufferView];
  const start = bin.off + (bv.byteOffset || 0) + (a.byteOffset || 0);
  if (stride && stride !== comps) {
    const src = new Type(bin.buf, start, a.count * stride);
    const out = new Type(a.count * comps);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < comps; k++) out[i * comps + k] = src[i * stride + k];
    return out;
  }
  return new Type(bin.buf, start, a.count * comps);
}

function parseMesh(json, bin, mi) {
  const me = json.meshes[mi];
  const pr = me.primitives[0];
  const A = pr.attributes;
  const position = readAttr(json, bin, A.POSITION, Float32Array, 3);
  const normal = readAttr(json, bin, A.NORMAL, Int16Array, 3, 4);
  const uv = readAttr(json, bin, A.TEXCOORD_0, Uint16Array, 2);
  const color = readAttr(json, bin, A.COLOR_0, Uint8Array, 4);
  const n = position.length / 3;
  const big = n > 65535;
  const index = readAttr(json, bin, pr.indices, big ? Uint32Array : Uint16Array, 1);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = position[i * 3 + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  return { position, normal, uv, color, index, bbox: { min, max }, tris: index.length / 3 };
}

function parseBaked(buf) {
  const { json, bin } = parseGlb(buf);
  const nodes = json.nodes.map((n) => ({ name: n.name, translation: n.translation || [0, 0, 0], mesh: parseMesh(json, bin, n.mesh) }));
  return { nodes };
}

export function toGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.boundingBox = new THREE.Box3(new THREE.Vector3(...m.bbox.min), new THREE.Vector3(...m.bbox.max));
  g.boundingSphere = new THREE.Sphere();
  g.boundingBox.getBoundingSphere(g.boundingSphere);
  g.userData.tris = m.tris;
  return g;
}

/** Baked static model as { geometry, bbox, tris } (unscaled, model space). */
export function model(key) {
  if (!geoCache[key]) {
    const buf = raw[key + '.glb'];
    if (!buf) throw new Error('missing model ' + key);
    const b = parseBaked(buf);
    const m = b.nodes[0].mesh;
    geoCache[key] = { geometry: toGeometry(m), bbox: m.bbox, tris: m.tris };
  }
  return geoCache[key];
}

export function hasModel(key) {
  return !!raw[key + '.glb'];
}

/** Baked vehicle: body + wheels (each in its own space) with wheel centres in model space. */
export function carModel(name) {
  if (!carCache[name]) {
    const b = parseBaked(raw['cars/' + name + '.glb']);
    const bodyNode = b.nodes.find((n) => n.name === 'body');
    const wheels = b.nodes.filter((n) => n.name !== 'body').map((n) => {
      // The packer bakes every wheel in model space (the node translation is only a hint), so the mesh has to be
      // re-centred on its own axle: the pivot then sits at the wheel centre and the spin is around that axle.
      const geometry = toGeometry(n.mesh);
      const bb = geometry.boundingBox;
      const c = bb.getCenter(new THREE.Vector3());
      geometry.translate(-c.x, -c.y, -c.z);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const radius = (bb.max.y - bb.min.y) / 2;
      const front = /front/i.test(n.name), left = /left/i.test(n.name);
      return {
        geometry, pos: [c.x, c.y, c.z], radius, front, left,
        width: bb.max.x - bb.min.x,
      };
    });
    carCache[name] = {
      body: toGeometry(bodyNode.mesh),
      wheels,
      bbox: bodyNode.mesh.bbox,
      wheelbase: Math.abs(wheels.find((w) => w.front).pos[2] - wheels.find((w) => !w.front).pos[2]),
      track: Math.abs(wheels.find((w) => w.left).pos[0] - wheels.find((w) => !w.left).pos[0]),
    };
  }
  return carCache[name];
}

// ------------------------------------------------------------------ characters
function mergeSkinned(meshes) {
  // All parts share the same joint list (same order here); merge into one draw call.
  let nv = 0, ni = 0;
  for (const m of meshes) { nv += m.geometry.attributes.position.count; ni += m.geometry.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  const idx = new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const m of meshes) {
    const a = m.geometry.attributes;
    for (let i = 0; i < a.position.count; i++) {
      const v = vo + i;
      pos[v * 3] = a.position.getX(i); pos[v * 3 + 1] = a.position.getY(i); pos[v * 3 + 2] = a.position.getZ(i);
      nor[v * 3] = a.normal.getX(i); nor[v * 3 + 1] = a.normal.getY(i); nor[v * 3 + 2] = a.normal.getZ(i);
      uv[v * 2] = a.uv.getX(i); uv[v * 2 + 1] = a.uv.getY(i);
      for (let k = 0; k < 4; k++) {
        si[v * 4 + k] = a.skinIndex.getComponent(i, k);
        sw[v * 4 + k] = a.skinWeight.getComponent(i, k);
      }
    }
    const src = m.geometry.index.array;
    for (let i = 0; i < src.length; i++) idx[io + i] = src[i] + vo;
    vo += a.position.count; io += src.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

const charMaterial = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });

/** Skinned character template: { scene, clips: {name: AnimationClip} }. */
export async function charModel(name) {
  if (!charCache[name]) {
    charCache[name] = (async () => {
      const buf = raw['chars/' + name + '.glb'];
      if (!buf) throw new Error('missing character ' + name);
      const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej));
      const skinned = [];
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
      const first = skinned[0];
      const merged = new THREE.SkinnedMesh(mergeSkinned(skinned), charMaterial);
      merged.name = 'body';
      const parent = first.parent;
      parent.add(merged);
      merged.bind(first.skeleton, first.bindMatrix);
      for (const m of skinned) m.parent.remove(m);
      merged.castShadow = true;
      merged.frustumCulled = false;
      const clips = {};
      for (const c of gltf.animations) clips[c.name] = c;
      return { scene: gltf.scene, clips };
    })();
  }
  return charCache[name];
}

export function setCharTexture(t) { charMaterial.map = t; charMaterial.needsUpdate = true; }
export function charMaterialRef() { return charMaterial; }

/** New animated instance of a character: { root, mixer, actions, bones }. */
export async function spawnCharacter(name) {
  const tpl = await charModel(name);
  const root = SkeletonUtils.clone(tpl.scene);
  const bones = {};
  root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const [k, clip] of Object.entries(tpl.clips)) actions[k] = mixer.clipAction(clip);
  return { root, mixer, actions, bones, name };
}

export { BASE };
