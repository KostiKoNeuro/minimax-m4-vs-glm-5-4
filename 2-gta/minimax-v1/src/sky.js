// Day/night cycle: sky dome with clouds, sun / moon light with shadows, hemisphere fill, fog, stars, environment map.
import * as THREE from 'three';
import { U } from './materials.js';
import { clamp, lerp, smoothstep, mulberry32 } from './util.js';

const C = (h) => new THREE.Color(h);
// Key frames by sun elevation (sine of the angle above the horizon).
const KEYS = [
  { e: -0.35, top: C(0x04060e), hor: C(0x161d38), sun: C(0x8ea4ff), sunI: 0.75, hs: C(0x3c4c80), hg: C(0x17141c), hemiI: 0.5, fog: C(0x0c1022), env: 0.5 },
  { e: -0.08, top: C(0x11173c), hor: C(0x5d3a5c), sun: C(0x93a2ff), sunI: 0.5, hs: C(0x4b508c), hg: C(0x1e1b24), hemiI: 0.55, fog: C(0x27243f), env: 0.55 },
  { e: 0.015, top: C(0x2a3c7a), hor: C(0xff8448), sun: C(0xff9550), sunI: 1.5, hs: C(0x9090c4), hg: C(0x3a2f2c), hemiI: 0.7, fog: C(0xb46f58), env: 0.7 },
  { e: 0.15, top: C(0x3a6cc0), hor: C(0xffc388), sun: C(0xffc48a), sunI: 2.6, hs: C(0xb4c2ea), hg: C(0x54483c), hemiI: 0.85, fog: C(0xd8ae8c), env: 0.85 },
  { e: 0.42, top: C(0x2d70d4), hor: C(0xa8d2f4), sun: C(0xfff0d8), sunI: 3.1, hs: C(0xcfe2ff), hg: C(0x5a554c), hemiI: 1.0, fog: C(0xa6cbe8), env: 1.0 },
  { e: 1.0, top: C(0x2266ce), hor: C(0x9ecaf2), sun: C(0xfff6e8), sunI: 3.3, hs: C(0xd4e6ff), hg: C(0x5c574e), hemiI: 1.05, fog: C(0xa2c8e8), env: 1.0 },
];

const DOME_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const DOME_FRAG = /* glsl */`
uniform vec3 uTop, uHor, uSunDir, uMoonDir, uSunCol, uCloudCol;
uniform float uNight, uTime, uCloud;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHor, uTop, pow(h, 0.42));
  if (d.y < 0.0) col = mix(uHor, uHor * 0.35, clamp(-d.y * 4.0, 0.0, 1.0));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 9.0 + pow(sd, 28.0) * 0.35 + pow(sd, 4.0) * 0.1) * (1.0 - uNight * 0.9);
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.9996, md) * 1.6 + pow(md, 60.0) * 0.08) * uNight;
  // clouds
  if (d.y > 0.02) {
    vec2 uv = d.xz / (d.y + 0.18) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
    float c = fbm(uv);
    float m = smoothstep(0.52 - uCloud * 0.2, 0.82, c) * smoothstep(0.02, 0.22, d.y);
    vec3 cc = mix(uCloudCol, uCloudCol * 1.5 + uSunCol * 0.35, smoothstep(0.5, 0.9, c));
    col = mix(col, cc, m * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.night = 0;
    this.elev = 0;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.moonDir = new THREE.Vector3(0, -1, 0);
    this.lightDir = new THREE.Vector3(0, 1, 0);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -85; sc.right = 85; sc.top = 85; sc.bottom = -85; sc.near = 10; sc.far = 420;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.5;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.hemi);
    scene.fog = new THREE.Fog(0xa8cdea, 140, 950);

    this.uniforms = {
      uTop: { value: C(0x2d70d4) }, uHor: { value: C(0xa8d2f4) }, uSunDir: { value: new THREE.Vector3() },
      uMoonDir: { value: new THREE.Vector3() }, uSunCol: { value: C(0xffffff) }, uCloudCol: { value: C(0xffffff) },
      uNight: { value: 0 }, uTime: U.uTime, uCloud: { value: 0.5 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.dome.name = 'sky';
    scene.add(this.dome);

    // stars
    const rng = mulberry32(31337), n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = rng() * 0.98 + 0.02, a = rng() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      pos[i * 3] = Math.cos(a) * r * 90; pos[i * 3 + 1] = y * 90; pos[i * 3 + 2] = Math.sin(a) * r * 90;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    scene.add(this.stars);

    // environment for reflections (re-rendered when the sky changes)
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(this.dome.geometry, mat);
    this.envScene.add(this.envDome);
    this.envRT = null;
    this._envKey = -99;
    this._envT = 0;
    this._c = { top: C(0), hor: C(0), sun: C(0), hs: C(0), hg: C(0), fog: C(0) };
    this.exposure = 1;
  }

  /** hour: 0..24, focus: point the shadows are centred on. */
  update(hour, focus, dt, camPos = focus) {
    const h = ((hour % 24) + 24) % 24;
    // sunrise 6:00, sunset 19:40
    const day = (h - 6) / 13.67;
    const a = day * Math.PI;
    const el = Math.sin(a) * 0.92;                       // elevation sine
    const az = Math.cos(a);
    this.sunDir.set(az, el, 0.38 * Math.sin(a) + 0.18).normalize();
    this.moonDir.set(-az * 0.8, -el * 0.9 + 0.25, -0.45).normalize();
    this.elev = this.sunDir.y;
    const e = this.elev;

    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const k0 = KEYS[i], k1 = KEYS[i + 1];
    const t = clamp((e - k0.e) / (k1.e - k0.e), 0, 1);
    const c = this._c;
    c.top.copy(k0.top).lerp(k1.top, t); c.hor.copy(k0.hor).lerp(k1.hor, t);
    c.sun.copy(k0.sun).lerp(k1.sun, t); c.hs.copy(k0.hs).lerp(k1.hs, t);
    c.hg.copy(k0.hg).lerp(k1.hg, t); c.fog.copy(k0.fog).lerp(k1.fog, t);
    const sunI = lerp(k0.sunI, k1.sunI, t), hemiI = lerp(k0.hemiI, k1.hemiI, t), env = lerp(k0.env, k1.env, t);
    const night = smoothstep(0.1, -0.14, e);
    this.night = night;
    U.uNight.value = night;

    const u = this.uniforms;
    u.uTop.value.copy(c.top); u.uHor.value.copy(c.hor);
    u.uSunDir.value.copy(this.sunDir); u.uMoonDir.value.copy(this.moonDir);
    u.uSunCol.value.copy(c.sun);
    u.uCloudCol.value.copy(c.hor).lerp(C(0xffffff), 0.55 * (1 - night)).lerp(c.top, night * 0.5);
    u.uNight.value = night;
    this.scene.fog.color.copy(c.fog);
    this.hemi.color.copy(c.hs); this.hemi.groundColor.copy(c.hg); this.hemi.intensity = hemiI;

    // one shadow-casting light: the sun by day, the moon by night
    const useMoon = e < -0.02;
    this.lightDir.copy(useMoon ? this.moonDir : this.sunDir);
    if (this.lightDir.y < 0.12) { this.lightDir.y = 0.12; this.lightDir.normalize(); }
    this.sun.color.copy(c.sun);
    this.sun.intensity = sunI;
    // snap the shadow frustum to texels so the shadows do not crawl
    const texel = 170 / 2048;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.lightDir.x * 180, this.lightDir.y * 180, fz + this.lightDir.z * 180);
    this.sun.target.updateMatrixWorld();

    this.dome.position.copy(camPos);
    this.stars.position.copy(camPos);
    this.stars.material.opacity = night * 0.9;
    this.stars.visible = night > 0.02;
    this.stars.rotation.y = h * 0.26;

    this.exposure = lerp(0.92, 1.12, night);
    this.scene.environmentIntensity = env;

    this._envT -= dt;
    const key = Math.round(e * 22) + Math.round(hour * 2);
    if (this._envT <= 0 && key !== this._envKey) {
      this._envKey = key;
      this._envT = 1.2;
      const rt = this.pmrem.fromScene(this.envScene, 0, 1, 200);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }
}
