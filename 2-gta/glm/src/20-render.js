// ---------------------------------------------------------------------------
// Renderer, scene, sky, time of day
// ---------------------------------------------------------------------------
const Render = {
  renderer: null, scene: null, camera: null, sun: null, hemi: null, sky: null, clouds: [],
  dayTime: 0, night: 0, lampGlow: 0, sunDir: new THREE.Vector3(), lightDir: new THREE.Vector3(-1, 0.3, 0).normalize(), exposure: 1.0, focus: new THREE.Vector3(),
};

Render.init = function () {
  const canvas = $('gl');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, Q.dpr));
  r.setSize(innerWidth, innerHeight);
  r.shadowMap.enabled = Q.shadows;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.0;
  r.outputColorSpace = THREE.SRGBColorSpace;
  Render.renderer = r;
  const scene = new THREE.Scene();
  Render.scene = scene;
  scene.fog = new THREE.Fog(0xffb070, 180, 900);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 2200);
  Render.camera = camera;

  const hemi = new THREE.HemisphereLight(0x9fb6ff, 0x7a5a40, 0.75);
  scene.add(hemi); Render.hemi = hemi;
  const sun = new THREE.DirectionalLight(0xffd9a0, 2.4);
  sun.castShadow = Q.shadows;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  const sc = sun.shadow.camera; sc.near = 10; sc.far = 520; sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target); Render.sun = sun;

  // sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3d5aa8) }, horizonColor: { value: new THREE.Color(0xffb070) }, sunColor: { value: new THREE.Color(0xffd9a0) },
      sunDir: { value: new THREE.Vector3(-1, 0.2, 0) }, moonDir: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() }, night: { value: 0 }, time: { value: 0 },
    },
    vertexShader: `varying vec3 vWorldPos; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vWorldPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `
      uniform vec3 topColor, horizonColor, sunColor, sunDir, moonDir; uniform float night, time; varying vec3 vWorldPos;
      void main(){
        vec3 d = normalize(vWorldPos - cameraPosition);
        float t = pow(clamp(d.y, 0.0, 1.0), 0.5);
        vec3 col = mix(horizonColor, topColor, t);
        col = mix(col, horizonColor * 0.55, smoothstep(0.0, -0.06, d.y));
        float sd = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(sd, 900.0) * 3.0 + pow(sd, 16.0) * 0.45 + pow(sd, 4.0) * 0.14) * (1.0 - night * 0.85);
        float md = max(dot(d, moonDir), 0.0);
        col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9993, 0.9996, md) * 1.4 + pow(md, 200.0) * 0.18) * night;
        if (night > 0.02 && d.y > 0.01) {
          vec3 p = floor(d * 700.0);
          float s = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float tw = 0.65 + 0.35 * sin(time * 2.5 + s * 90.0);
          col += vec3(smoothstep(0.9965, 0.999, s)) * night * tw * 0.9;
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1900, 32, 16), skyMat);
  sky.frustumCulled = false;
  scene.add(sky); Render.sky = sky;

  // clouds
  const cloudMat = new THREE.SpriteMaterial({ map: Assets.tex.cloud, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
  for (let i = 0; i < 14; i++) {
    const s = new THREE.Sprite(cloudMat.clone());
    const ang = rand(0, TAU), rad = rand(300, 1100);
    s.position.set(Math.cos(ang) * rad, rand(110, 230), Math.sin(ang) * rad - 200);
    s.scale.set(rand(160, 320), rand(60, 120), 1);
    scene.add(s); Render.clouds.push(s);
  }

  addEventListener('resize', () => Render.resize());
};

Render.resize = function () {
  const r = Render.renderer, c = Render.camera;
  r.setPixelRatio(Math.min(devicePixelRatio || 1, Q.dpr));
  r.setSize(innerWidth, innerHeight);
  c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix();
};

const TOD = [
  { t: 0.00, top: 0x3a58a8, hor: 0xffb36e, sun: 0xffd9a0, sunI: 2.6, elev: 13, az: 262, hemiSky: 0x9fb6ff, hemiGnd: 0x7a5a40, hemiI: 1.15, fog: 0xffc08a, exp: 1.05, night: 0, lamp: 0.3, fogNear: 220, fogFar: 1100 },
  { t: 0.22, top: 0x1e2a6a, hor: 0xff7f42, sun: 0xffb080, sunI: 1.7, elev: 4, az: 258, hemiSky: 0x7f8fdf, hemiGnd: 0x6a4a3a, hemiI: 1.0, fog: 0xff9c6c, exp: 1.0, night: 0.12, lamp: 0.55, fogNear: 200, fogFar: 950 },
  { t: 0.45, top: 0x0b0f2e, hor: 0xb8504c, sun: 0xff8060, sunI: 0.55, elev: 0.5, az: 255, hemiSky: 0x50589a, hemiGnd: 0x3a2a2a, hemiI: 0.8, fog: 0x5a3048, exp: 0.98, night: 0.55, lamp: 0.9, fogNear: 170, fogFar: 760 },
  { t: 0.65, top: 0x040614, hor: 0x171c3a, sun: 0x000000, sunI: 0.0, elev: -6, az: 250, hemiSky: 0x3a4478, hemiGnd: 0x2a2430, hemiI: 0.7, fog: 0x1a2140, exp: 0.95, night: 1.0, lamp: 1.0, fogNear: 140, fogFar: 640 },
  { t: 1.00, top: 0x03050f, hor: 0x121632, sun: 0x000000, sunI: 0.0, elev: -10, az: 250, hemiSky: 0x34407a, hemiGnd: 0x2a2430, hemiI: 0.68, fog: 0x161c36, exp: 0.95, night: 1.0, lamp: 1.0, fogNear: 130, fogFar: 600 },
];
const _cA = new THREE.Color(), _cB = new THREE.Color(), _cC = new THREE.Color();
const lerpHex = (out, a, b, t) => { _cA.setHex(a); _cB.setHex(b); out.copy(_cA).lerp(_cB, t); return out; };

Render.setDayTime = function (t) {
  Render.dayTime = clamp(t, 0, 1);
  const T = Render.dayTime;
  let i = 0; while (i < TOD.length - 2 && T > TOD[i + 1].t) i++;
  const a = TOD[i], b = TOD[i + 1];
  const f = smoothstep(a.t, b.t, T);
  const u = Render.sky.material.uniforms;
  lerpHex(u.topColor.value, a.top, b.top, f);
  lerpHex(u.horizonColor.value, a.hor, b.hor, f);
  lerpHex(u.sunColor.value, a.sun, b.sun, f);
  const elev = lerp(a.elev, b.elev, f) * PI / 180, az = lerp(a.az, b.az, f) * PI / 180;
  Render.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), -Math.cos(elev) * Math.cos(az)).normalize();
  u.sunDir.value.copy(Render.sunDir);
  const night = lerp(a.night, b.night, f); Render.night = night; u.night.value = night;
  Render.lampGlow = lerp(a.lamp, b.lamp, f);
  const sun = Render.sun;
  const moonDir = u.moonDir.value;
  const lightDir = Render.lightDir.copy(Render.sunDir).multiplyScalar(1 - night).addScaledVector(moonDir, night).normalize();
  lerpHex(sun.color, a.sun, 0x8fa8ff, night);
  sun.intensity = lerp(a.sunI, b.sunI, f) * (1 - night) + 0.45 * night;
  lerpHex(Render.hemi.color, a.hemiSky, b.hemiSky, f); lerpHex(Render.hemi.groundColor, a.hemiGnd, b.hemiGnd, f);
  Render.hemi.intensity = lerp(a.hemiI, b.hemiI, f);
  lerpHex(Render.scene.fog.color, a.fog, b.fog, f);
  Render.scene.fog.near = lerp(a.fogNear, b.fogNear, f); Render.scene.fog.far = lerp(a.fogFar, b.fogFar, f);
  Render.exposure = lerp(a.exp, b.exp, f);
  Render.renderer.toneMappingExposure = Render.exposure;
  for (const c of Render.clouds) { c.material.color.copy(Render.scene.fog.color).lerp(new THREE.Color(0xffffff), 0.35); c.material.opacity = 0.85 * (1 - night * 0.7); }
  // window lights / lamp pools / headlights react to night
  if (World.windowMats) for (const m of World.windowMats) m.emissiveIntensity = Render.lampGlow * 1.1;
  if (World.lampPool) World.lampPool.material.opacity = Render.lampGlow * 0.9;
  if (World.lampBulbs) for (const m of World.lampBulbs) m.emissiveIntensity = 0.2 + Render.lampGlow * 2.2;
};

Render.update = function (dt, time) {
  Render.sky.position.copy(Render.camera.position);
  Render.sky.material.uniforms.time.value = time;
  for (const c of Render.clouds) c.position.x += dt * 1.2;
  // shadow frustum follows the focus point, snapped to texels
  const f = Render.focus;
  const snap = 180 / Q.shadow;
  const tx = Math.round(f.x / snap) * snap, tz = Math.round(f.z / snap) * snap;
  Render.sun.target.position.set(tx, 0, tz);
  Render.sun.position.copy(Render.sun.target.position).addScaledVector(Render.lightDir, 260);
};
