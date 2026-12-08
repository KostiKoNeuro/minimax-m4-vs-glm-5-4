// Slope geometry, snow material and the mountain backdrop.
// World axes: x across the track, y up, z downhill is negative. Distance = -z.
import * as THREE from 'three';

export const SLOPE = 0.18;          // metres of drop per metre of run (~10.2°)
export const TRACK_HALF = 16;      // half width of the groomed run
export const SEED = 20261;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise from a hash — deterministic, cheap, used both for the mesh and for physics.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + SEED * 97;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}

// Ground height at (x, z). The centre of the run is smooth; banks rise beyond TRACK_HALF.
export function groundHeight(x, z) {
  const base = -SLOPE * z;
  const ax = Math.abs(x);
  // Gentle shoulder that rises ~9 m over 35 m and then levels off into a forested plateau.
  const over = Math.max(0, ax - TRACK_HALF);
  const bank = 9 * (1 - Math.exp(-over / 14)) + over * 0.04;
  const rolling = (vnoise(x * 0.045, z * 0.045) - 0.5) * 2.4          // long rollers across the run
    + (vnoise(x * 0.17 + 7.3, z * 0.12) - 0.5) * 0.5                   // small bumps
    + Math.sin(z * 0.09 + x * 0.03) * 0.35;
  const outer = Math.min(1, ax / (TRACK_HALF * 0.8));
  return base + bank + rolling * (0.35 + 0.65 * outer) + (vnoise(x * 0.6, z * 0.5) - 0.5) * 0.06;
}

export function groundNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.6;
  const hL = groundHeight(x - e, z), hR = groundHeight(x + e, z);
  const hD = groundHeight(x, z - e), hU = groundHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export function buildTerrain() {
  const width = 260, length = 2400, segX = 160, segZ = 900;
  const geo = new THREE.PlaneGeometry(width, length, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  // Move so that the plane runs from z = +80 (behind the start) to z = -2320.
  geo.translate(0, 0, -length / 2 + 80);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
    // Snow tint: bluer in hollows, faint track lines down the middle. Albedo stays below
    // white so the slope's shape reads through the shading instead of blowing out.
    const shade = 0.93 + 0.07 * vnoise(x * 0.3 + 11, z * 0.3);
    const lane = Math.abs(Math.abs(x) - 2.4) < 0.35 ? 0.965 : 1;
    tmp.setRGB(0.86 * shade * lane, 0.89 * shade * lane, 0.95 * shade * lane);
    colours[i * 3] = tmp.r; colours[i * 3 + 1] = tmp.g; colours[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 });
  // Snow surface: groomed corduroy lines, soft drifts, a carved centre track and sparkle glints.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    mat.userData.shader = shader;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
uniform float uTime;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
float glint(vec2 p, float t) {
  vec2 i = floor(p); vec2 f = fract(p);
  float h = hash12(i);
  vec2 c = vec2(hash12(i + 7.1), hash12(i + 3.7)) * 0.8 + 0.1;
  float d = length(f - c);
  float tw = sin(t * 6.0 + h * 60.0) * 0.5 + 0.5;
  return smoothstep(0.06, 0.0, d) * tw * step(0.7, h);
}`)
      .replace('#include <color_fragment>', `
{
  // large soft drifts
  float drift = vnoise2(vWorldPos.xz * 0.045) * 0.6 + vnoise2(vWorldPos.xz * 0.13 + 3.0) * 0.4;
  // groomed corduroy: fine lines across the slope, fading with distance
  float cord = sin(vWorldPos.x * 14.0 + drift * 6.0) * 0.5 + 0.5;
  cord = smoothstep(0.35, 0.65, cord);
  // carved track down the middle, two ruts
  float rut = smoothstep(0.55, 0.1, abs(abs(vWorldPos.x) - 1.1)) * step(abs(vWorldPos.x), 4.0);
  float dist = length(cameraPosition - vWorldPos);
  float near = 1.0 - smoothstep(12.0, 70.0, dist);
  float t = (drift - 0.5) * 0.14 + (cord - 0.5) * 0.07 * near + rut * -0.06;
  diffuseColor.rgb *= 1.0 + t;
  diffuseColor.rgb *= 0.985 + 0.03 * vnoise2(vWorldPos.xz * 0.6);
}`)
      .replace('#include <dithering_fragment>', `
{
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - max(dot(V, normalize(vWorldNormal)), 0.0), 3.0);
  float g = glint(vWorldPos.xz * 7.0, uTime) * (0.25 + fres * 1.6);
  gl_FragColor.rgb += vec3(g) * 0.9;
}
#include <dithering_fragment>`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// Distant peaks: a ring of low-poly cones with snow caps, far away, centred on the camera.
export function buildMountains() {
  const group = new THREE.Group();
  const rnd = mulberry32(99);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8ea6cc, roughness: 1, flatShading: true, fog: false });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe6edf8, roughness: 1, flatShading: true, fog: false });
  const N = 30;
  for (let i = 0; i < N; i++) {
    const ang = (i / N) * Math.PI * 2 + rnd() * 0.12;
    const R = 1100 + rnd() * 300;
    const h = 170 + rnd() * 150;
    const rad = 220 + rnd() * 160;
    const x = Math.cos(ang) * R, z = Math.sin(ang) * R;
    const baseY = -230;
    const m = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 5 + (i % 3), 1), mat);
    m.position.set(x, baseY + h / 2, z);
    m.rotation.y = rnd() * Math.PI;
    group.add(m);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.42, h * 0.38, 5 + (i % 3), 1), snowMat);
    cap.position.set(x, baseY + h * 0.81, z);
    cap.rotation.y = m.rotation.y + 0.3;
    group.add(cap);
  }
  return group;
}
