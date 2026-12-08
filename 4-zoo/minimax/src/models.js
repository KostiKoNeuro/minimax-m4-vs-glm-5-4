// Loads the embedded GLB packs, normalises each model (feet on the ground, centred, head towards +z)
// and provides the procedural gait shader used by the Earth animals.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODEL_NAMES, MODEL_OVERRIDES, SPECIES } from './config.js';

export const lib = {};

function b64ToBuffer(b64) {
  const bin = atob(b64); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

function prep(scene, name) {
  scene.updateMatrixWorld(true);
  const parts = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    parts.push({ geo: g, mat: o.material });
  });
  const ov = MODEL_OVERRIDES[name];
  const size = new THREE.Box3(); parts.forEach((p) => { p.geo.computeBoundingBox(); size.union(p.geo.boundingBox); });
  const s = size.getSize(new THREE.Vector3());
  if ((ov.axis || (s.x > s.z ? 'x' : 'z')) === 'x') parts.forEach((p) => p.geo.rotateY(-Math.PI / 2));
  if (ov.face === -1) parts.forEach((p) => p.geo.rotateY(Math.PI));
  const box = new THREE.Box3(); parts.forEach((p) => { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox); });
  const c = box.getCenter(new THREE.Vector3()); const d = box.getSize(new THREE.Vector3());
  parts.forEach((p) => p.geo.translate(-c.x, -box.min.y, -c.z));
  return { name, parts, W: d.x, H: d.y, L: d.z };
}

export async function loadModels(onProgress) {
  const loader = new GLTFLoader(); let done = 0;
  for (const name of MODEL_NAMES) {
    const b64 = (window.ZOO_MODELS || {})[name];
    if (!b64) throw new Error('model pack missing: ' + name);
    const gltf = await new Promise((res, rej) => loader.parse(b64ToBuffer(b64), '', res, rej));
    lib[name] = prep(gltf.scene, name);
    if (onProgress) onProgress(++done / MODEL_NAMES.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  return lib;
}

const DECL = `
uniform float uH, uL, uPhase, uSwing, uLegTop, uBiped, uGraze, uNeckF, uNeckLen, uNeckY, uTailF, uTailLen, uTailAmp, uTailPhase;
uniform vec4 uLegZ;
`;
const BODY = `
{
  float yN = transformed.y / uH;
  float zN = transformed.z / uL + 0.5;
  float zone = uBiped > 0.5 ? 1.0 : (smoothstep(uLegZ.x - 0.03, uLegZ.x, zN) * (1.0 - smoothstep(uLegZ.y, uLegZ.y + 0.03, zN))
                 + smoothstep(uLegZ.z - 0.03, uLegZ.z, zN) * (1.0 - smoothstep(uLegZ.w, uLegZ.w + 0.03, zN)));
  float wLeg = (1.0 - smoothstep(uLegTop * 0.72, uLegTop, yN)) * zone;
  float side = transformed.x > 0.0 ? 0.0 : 3.14159;
  float ph = uPhase + (uBiped > 0.5 ? side : side + (zN > 0.5 ? 0.0 : 3.14159));
  float a = uSwing * sin(ph) * wLeg;
  float dy = transformed.y - uLegTop;
  transformed.y = uLegTop + dy * cos(a);
  transformed.z += dy * sin(a);
  float b = uGraze * smoothstep(uNeckF, uNeckF + uNeckLen, zN);
  float fz = transformed.z - uNeckF * uL, fy = transformed.y - uNeckY;
  transformed.y = uNeckY + fy * cos(b) - fz * sin(b);
  transformed.z = uNeckF * uL + fz * cos(b) + fy * sin(b);
  float td = (0.5 - zN) - uTailF;
  float wT = smoothstep(0.0, uTailLen, td);
  transformed.x += sin(uTailPhase) * uTailAmp * wT * wT * uL * 0.2;
}
`;

// Returns { group, U, def, scale } — U holds the per-instance shader uniforms.
export function makeAnimal(name, sizeMul = 1) {
  const def = lib[name], sp = SPECIES[name];
  const group = new THREE.Group();
  const U = {
    uH: { value: def.H }, uL: { value: def.L }, uPhase: { value: 0 }, uSwing: { value: 0 },
    uLegTop: { value: sp.legTop * def.H }, uBiped: { value: sp.gait === 'bird' ? 1 : 0 },
    uLegZ: { value: new THREE.Vector4(sp.legs[0], sp.legs[0] + 0.26, sp.legs[1] - 0.26, sp.legs[1]) },
    uGraze: { value: 0 }, uNeckF: { value: sp.neckF }, uNeckLen: { value: sp.neckLen }, uNeckY: { value: sp.neckY * def.H },
    uTailF: { value: sp.tailF }, uTailLen: { value: sp.tailLen }, uTailAmp: { value: sp.tailAmp || 0.1 }, uTailPhase: { value: 0 },
  };
  for (const p of def.parts) {
    const mat = p.mat.clone(); mat.roughness = 0.95; mat.metalness = 0;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + DECL).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + BODY);
    };
    mat.customProgramCacheKey = () => 'zooAnimal';
    const m = new THREE.Mesh(p.geo, mat); m.castShadow = true; group.add(m);
  }
  const scale = sp.h * sizeMul / def.H;
  group.scale.setScalar(scale);
  return { group, U, def, scale };
}
