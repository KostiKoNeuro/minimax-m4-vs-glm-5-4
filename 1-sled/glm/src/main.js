// TUBE RUSH — main: renderer, camera, game loop, input, UI.
import * as THREE from 'three';
import { groundHeight, buildTerrain, buildMountains, TRACK_HALF, SLOPE } from './terrain.js';
import { createWorld, updateDynamic, resetWorld, TYPES } from './obstacles.js';
import { buildRider, buildRagdoll } from './rider.js';
import { Player, JOINTS } from './physics.js';
import { Effects } from './effects.js';
import { GameAudio } from './audio.js';

const LENGTH = 2200; // metres of slope

// ---------- renderer
const canvas = document.createElement('canvas');
document.body.prepend(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const skyTop = new THREE.Color(0x5aa4ea), skyBottom = new THREE.Color(0xe4eefb);
scene.background = new THREE.Color(0xdceaf8);
scene.fog = new THREE.Fog(0xd6e6f7, 70, 520);

const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.3, 4000);

// Lights: a low warm winter sun for long shadows, blue fill from the sky.
const SUN_DIR = new THREE.Vector3(-0.55, 0.46, -0.42); // direction from the slope toward the sun (ahead-left, low)
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.copy(SUN_DIR).multiplyScalar(180);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 10; sun.shadow.camera.far = 420;
sun.shadow.camera.left = -38; sun.shadow.camera.right = 38; sun.shadow.camera.top = 38; sun.shadow.camera.bottom = -38;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.02;
scene.add(sun); scene.add(sun.target);
const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x8a9bb8, 0.9);
scene.add(hemi);
const fill = new THREE.DirectionalLight(0xaac8ff, 0.5);
fill.position.set(60, 40, 80);
scene.add(fill);

// Sky dome with a gradient
const skyGeo = new THREE.SphereGeometry(1400, 32, 16);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: skyTop }, bottom: { value: skyBottom }, sunDir: { value: SUN_DIR.clone().normalize() }, sunCol: { value: new THREE.Color(0xfff2d0) } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vDir;
    void main(){ float h = clamp(vDir.y*1.4+0.25, 0.0, 1.0); vec3 c = mix(bottom, top, pow(h, 0.7));
      float s = pow(max(dot(normalize(vDir), sunDir), 0.0), 120.0); float glow = pow(max(dot(normalize(vDir), sunDir), 0.0), 8.0);
      c += sunCol * (s*1.2 + glow*0.25); gl_FragColor = vec4(c, 1.0); }`
});
const sky = new THREE.Mesh(skyGeo, skyMat);
scene.add(sky);

// ---------- world
const terrain = buildTerrain();
scene.add(terrain);
const mountains = buildMountains();
scene.add(mountains);
const world = createWorld(scene, LENGTH);
world.events = [];
window.__ground = groundHeight;

const riderRig = buildRider();
scene.add(riderRig.parts.root);
const effects = new Effects(scene, camera);
const audio = new GameAudio();
const player = new Player();
const BEST_KEY = 'tuberush.best';
player.best = +(localStorage.getItem(BEST_KEY) || 0);

// ---------- camera rig
const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), shakeT: 0, side: 1, lift: 0 };
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();

function placeCamera(immediate) {
  const p = player;
  const back = 6.2 + p.speed * 0.045, up = 2.35 + (p.air ? 0.7 : 0);
  // behind the tube, low, looking ahead and down the slope so the hero sits in the lower third
  tmpV.set(p.x * 0.6, p.y + up, p.z + back).add(tmpV2.set(p.vx * 0.08, 0, 0));
  tmpV.y = Math.max(tmpV.y, groundHeight(tmpV.x, tmpV.z) + 1.3);
  const lookAhead = 11 + p.speed * 0.22;
  cam.look.set(p.x * 0.85, p.y + 1.0 - lookAhead * SLOPE * 0.55, p.z - lookAhead);
  if (immediate) cam.pos.copy(tmpV); else cam.pos.lerp(tmpV, 1 - Math.pow(0.001, dt));
  camera.position.copy(cam.pos);
  camera.lookAt(cam.look);
  camera.rotation.z += -p.steer * 0.06;
}
// ---------- input
const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  audio.init();
  if (e.code === 'Space' || e.code === 'Enter') {
    if (player.state === 'ready') startRide();
    else if (player.state === 'crashed' && player.crashT > 0.9) startRide();
    else if (player.state === 'riding') player.input.jump = true;
  }
  if (e.code === 'KeyR') startRide();
  if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
// touch
for (const el of document.querySelectorAll('#touch [data-k]')) {
  const k = el.dataset.k;
  const on = (e) => { e.preventDefault(); audio.init(); touch[k] = true; if (k === 'jump') { if (player.state !== 'riding') startRide(); else player.input.jump = true; } };
  const off = (e) => { e.preventDefault(); touch[k] = false; };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
const touch = {};
let muted = false;
function toggleMute() { muted = !muted; audio.setMuted(muted); document.getElementById('mute').textContent = muted ? '✕' : '♪'; }
document.getElementById('mute').addEventListener('click', (e) => { e.stopPropagation(); audio.init(); toggleMute(); });

function readInput() {
  const p = player;
  p.input.left = !!(keys.ArrowLeft || keys.KeyA || touch.left);
  p.input.right = !!(keys.ArrowRight || keys.KeyD || touch.right);
  p.input.brake = !!(keys.ArrowDown || keys.KeyS || touch.brake);
}

// ---------- UI
const ui = {
  dist: document.getElementById('dist'), record: document.getElementById('record'), speed: document.getElementById('speed'),
  combo: document.getElementById('combo'), hint: document.getElementById('hint'), title: document.getElementById('title'),
  crash: document.getElementById('crash'), cause: document.getElementById('cause'), resdist: document.getElementById('resdist'),
  resbest: document.getElementById('resbest'), newrec: document.getElementById('newrec'),
  hud: document.getElementById('hud'),
};
ui.record.textContent = Math.round(player.best);
let hintT = 0, lastComboShown = 0;
function hideCombo() { clearTimeout(showCombo.t); ui.combo.classList.remove('show'); }
function showCombo(text) {
  ui.combo.textContent = text; ui.combo.classList.add('show');
  clearTimeout(showCombo.t); showCombo.t = setTimeout(() => ui.combo.classList.remove('show'), 1400);
}

// ---------- game flow
function startRide() {
  player.reset();
  resetWorld(world);
  ui.title.classList.add('hidden');
  ui.crash.classList.add('hidden');
  ui.hud.classList.remove('dim');
  hideRagdoll();
  riderRig.parts.root.visible = true;
  lastComboShown = 0;
  placeCamera(true);
  ui.hint.innerHTML = '<b>A</b>/<b>D</b> steer &nbsp; <b>S</b> brake &nbsp; <b>SPACE</b> hop';
  ui.hint.style.opacity = '1';
  hintT = 5;
}

function endRide() {
  const d = Math.round(player.dist);
  ui.cause.textContent = player.cause;
  ui.resdist.textContent = d;
  const isRecord = d > player.best;
  if (isRecord) { player.best = d; localStorage.setItem(BEST_KEY, String(d)); audio.record(); }
  ui.record.textContent = Math.round(player.best);
  ui.resbest.textContent = Math.round(player.best);
  ui.newrec.style.display = isRecord && d > 20 ? 'block' : 'none';
  ui.crash.classList.remove('hidden');
  ui.hint.style.opacity = '0';
  ui.hud.classList.add('dim');
}

const jointIndex = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
const ragdoll = buildRagdoll(scene, jointIndex);
function hideRagdoll() { ragdoll.root.visible = false; }
function showRagdoll() { ragdoll.root.visible = true; riderRig.parts.root.visible = false; }
// ---------- loop
// Which side of the crash to film from: count trees and rocks around the camera spot on each side
// and pick the clearer one, preferring the side toward the centre of the run.
function pickSide(rag) {
  const hips = jointIndex.hips, p = rag.p;
  const hx = p[hips * 3], hz = p[hips * 3 + 2];
  let best = Math.sign(hx) || 1, bestScore = -Infinity;
  for (const s of [-1, 1]) {
    let score = -Math.abs(hx + s * 6.5) * 0.15; // stay toward the middle of the run
    for (const o of world.obstacles) {
      if (o.type === TYPES.RAMP || o.type === TYPES.FLAG || !o.live) continue;
      const dx = o.x - (hx + s * 5), dz = o.z - (hz + 2);
      if (Math.abs(dx) < 3.2 && Math.abs(dz) < 4.5) score -= 3;
      // anything in the corridor between the camera spot and the body
      const t = (o.x - hx) * s; // distance along the camera direction
      if (t > 0.8 && t < 6.5 && Math.abs(o.z - hz - 2 * (t / 6.5)) < 1.6) score -= 4;
    }
    if (score > bestScore) { bestScore = score; best = s; }
  }
  cam.lift = Math.min(4, Math.max(0, -bestScore) * 0.8); // blocked on both sides: film from above
  return best;
}
let last = performance.now(), dt = 0, elapsed = 0, titleT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (window.__game && window.__game.freeze) { renderer.render(scene, camera); return; }
  elapsed += dt;
  readInput();
  const p = player;

  if (p.state === 'ready') {
    // Title: the hero waits at the top, the camera drifts slowly.
    titleT += dt;
    p.y = groundHeight(0, 0);
    riderRig.parts.root.position.set(0, p.y, 0);
    riderRig.parts.root.rotation.y = Math.PI;
    riderRig.pose({ t: elapsed });
    camera.position.set(Math.sin(titleT * 0.25) * 0.9, p.y + 1.75, 4.8);
    camera.lookAt(0, p.y + 0.55, -14);
    riderRig.parts.root.visible = true;
  } else if (p.state === 'riding') {
    p.step(dt, world);
    // slalom gates: passing between the two poles scores a combo and a ding
    for (const g of world.gatePairs) {
      if (!g.passed && p.z < g.z && p.z > g.z - 3) {
        g.passed = !p.air && Math.abs(p.x - g.x) < g.gap;
        if (g.passed) { p.combo += 1; p.comboTimer = 2.5; audio.ding(); }
      }
    }
    const gy = groundHeight(p.x, p.z);
    // visual position: the tube's bottom on the snow
    riderRig.parts.root.position.set(p.x, p.y + 0.02, p.z);
    riderRig.parts.root.rotation.set(0, Math.PI, 0);
    const lean = p.steer * 0.15 + (p.air ? 0.1 : 0);
    riderRig.pose({ t: elapsed, steer: p.steer, crouch: p.input.brake ? 0.7 : 0, air: p.air ? 1 : 0, brake: p.input.brake, lean });
    // tube tilt: roll with steering, pitch with the slope, the kicker and the jump
    riderRig.parts.root.rotation.z = -p.steer * 0.22;
    riderRig.parts.root.rotation.x = -Math.atan(SLOPE) + p.onRamp * 0.42 + (p.air ? Math.max(-0.5, Math.min(0.45, p.vy * 0.045)) : 0);
    // spray
    if (!p.air) {
      const rate = Math.min(1, p.speed / 20) * 3 + Math.abs(p.steer) * 3 + (p.input.brake ? 4 : 0);
      effects.emitSpray(p.x, p.y + 0.15, p.z + 0.9, p.vx, 0, p.vz, Math.ceil(rate * dt * 60 * 0.5), 2.5);
      if (p.input.brake) effects.emitSpray(p.x, p.y + 0.2, p.z + 0.5, p.vx, 0, p.vz, 2, 3.5);
    }
    audio.setRide(p.speed / 34, p.steer, p.input.brake, p.air);
    if (p.speed > 25 && Math.random() < dt * 2) effects.emitSpray(p.x, p.y + 0.3, p.z + 1, 0, 1, 0, 2, 4);
    // combos
    if (p.combo !== lastComboShown) {
      lastComboShown = p.combo;
      if (p.combo > 0) showCombo(['NICE!', 'SWEET!', 'RADICAL!', 'INSANE!', 'LEGENDARY!'][Math.min(4, p.combo - 1)]);
    }
    if (p.air && p.airTime > 0.08 && !p.jumpedSound) { audio.whoosh(); p.jumpedSound = true; }
    if (!p.air && p.jumpedSound) { p.jumpedSound = false; if (p.airTime > 0.25) audio.land(); }
    placeCamera(false);
  } else if (p.state === 'crashed') {
    // Slow motion for the first beat, then normal speed: the tumble reads better.
    const slow = p.crashT < 0.4 ? 0.35 : 1;
    p.updateCrash(dt * slow, world);
    if (riderRig.parts.root.visible) { showRagdoll(); hideCombo(); }
    ragdoll.update(p.ragdoll);
    // each time a body part slaps the snow: a soft cartoon bounce
    while (p.ragdoll.landEvents > 0) { p.ragdoll.landEvents--; if (p.bounces < 6) { audio.bounce(); p.bounces++; } }
    if (p.crashT > 1.3 && ui.crash.classList.contains('hidden')) endRide();
    // camera: cut to a side view of the tumble, follow it downhill, then close in on the body as the
    // result card appears so the fallen hero sits on the right, clear of the text.
    const c = p.crashT;
    if (c < 0.05) cam.side = pickSide(p.ragdoll);
    const side = cam.side;
    const tb = p.ragdoll.p, hips = jointIndex.hips;
    const tb0 = tmpV2.set(tb[hips * 3], tb[hips * 3 + 1], tb[hips * 3 + 2]); // where the body is now
    const zoom = Math.min(1, Math.max(0, (c - 0.7) / 0.7)); // 0 during the tumble, 1 once the card is up
    tmpV.set(tb0.x + side * (6.5 - zoom * 2.4), tb0.y + 2.4 - zoom * 0.9 + cam.lift, tb0.z + 4.5 - zoom * 1.6);
    if (c < 0.05) cam.pos.copy(tmpV);
    cam.pos.lerp(tmpV, Math.min(1, dt * (c < 0.6 ? 12 : zoom > 0 ? 4 : 2.5)));
    camera.position.copy(cam.pos);
    // shifting the look target uphill (+z / −z by side) moves the body to the right of the frame
    const shift = Math.min(1, Math.max(0, (c - 0.9) / 0.5)) * side * 2.2;
    cam.look.set(tb0.x, tb0.y + 0.9 - zoom * 0.45, tb0.z + shift);
    camera.lookAt(cam.look);
    audio.silence();
  }

  // world updates
  updateDynamic(world.dynamic, dt, elapsed);
  for (const e of world.events) handleEvent(e);
  world.events.length = 0;
  if (terrain.material.userData.shader) terrain.material.userData.shader.uniforms.uTime.value = elapsed;
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) ui.hint.style.opacity = '0'; }
  // HUD
  ui.dist.textContent = Math.round(p.dist);
  ui.speed.textContent = Math.round(p.speed * 3.6);
  if (p.state === 'riding' && p.best > 20 && p.dist > p.best && !ui.__bestFlash) { ui.__bestFlash = true; showCombo('NEW RECORD!'); audio.jingle(); }
  if (p.state !== 'riding') ui.__bestFlash = false;
  // sun follows the player so the shadow map stays centred
  sun.position.set(p.x, p.y, p.z).add(tmpV.copy(SUN_DIR).multiplyScalar(180));
  sun.target.position.set(p.x, p.y, p.z);
  sky.position.copy(camera.position);
  mountains.position.x = camera.position.x; mountains.position.z = camera.position.z; mountains.position.y = 0;
  // effects
  effects.update(dt, camera, p, p.state === 'riding' ? p.speed / 34 : 0);
  // shake
  camera.position.x += (Math.random() - 0.5) * effects.shake * 0.5;
  camera.position.y += (Math.random() - 0.5) * effects.shake * 0.5;
  renderer.render(scene, camera);
}

function handleEvent(e) {
  if (e.kind === 'crash') {
    effects.impactFlash();
    effects.burst(e.x, groundHeight(e.x, e.z) + 0.6, e.z, 70);
    // a fir dumps its snow from the branches: a second, softer puff high up
    if (e.type === TYPES.TREE) effects.burst(e.x, groundHeight(e.x, e.z) + 3.2, e.z, 45, 0.6, 70);
    audio.thump(Math.min(1, 0.6 + e.speed / 40));
    // knock the obstacle
    const o = world.obstacles.find((o) => Math.abs(o.x - e.x) < 1.4 && Math.abs(o.z - e.z) < 1.4 && o.type === e.type);
    if (o && o.type === TYPES.SNOWMAN) {
      o.live = false;
      world.snowmanMesh.setMatrixAt(o.instance, world.mZero); world.snowmanMesh.instanceMatrix.needsUpdate = true;
      effects.popSnowman({ position: new THREE.Vector3(o.x, groundHeight(o.x, o.z), o.z) }, e.speed);
    }
    if (o && o.type === TYPES.SKIER) { o.fall = 0.01; o.live = false; }
  } else if (e.kind === 'ramp') {
    audio.whoosh();
    audio.scream(0.5 + player.speed * 0.02);
    showCombo('BIG AIR!');
  } else if (e.kind === 'snowman') {
    audio.blip(500, 0.15, 'square', 0.2, 300);
  }
}

// resize
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
});

// debug/test hooks
window.__game = {
  get state() { return player.state; }, player, world, camera, renderer, scene, effects, audio,
  start: startRide,
  crashNow: () => player.crash(TYPES.TREE, world),
  setCam: (x, y, z, lx, ly, lz) => { camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); },
  // move the hero to a spot on the slope (z in metres travelled) and place the sun there too
  teleport: (x, z) => {
    player.x = x; player.z = -z; player.y = groundHeight(x, -z);
    riderRig.parts.root.position.set(player.x, player.y, player.z);
    sun.position.set(player.x, player.y, player.z).add(new THREE.Vector3().copy(SUN_DIR).multiplyScalar(180));
    sun.target.position.set(player.x, player.y, player.z);
    sun.target.updateMatrixWorld();
  },
  // start a ride partway down the slope at a given speed (test hook)
  startAt: (x, z, speed) => {
    startRide();
    player.x = x; player.z = -z; player.speed = speed; player.dist = z;
    player.y = groundHeight(x, -z);
    placeCamera(true);
  },
};

// boot
placeCamera(true);
requestAnimationFrame(frame);
