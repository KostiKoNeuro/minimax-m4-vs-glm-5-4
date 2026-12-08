// Entry point: renderer, main loop, the guided tour, free walk (key C), HUD and input.
import * as THREE from 'three';
import { DEG, R, ENCLOSURES, TOUR_SECONDS, clamp, damp, angleOf, radiusOf, angDiff, polar } from './config.js';
import { loadModels } from './models.js';
import { buildWorld } from './world.js';
import { bus, zoo, populate, updateLife, tossFood } from './creatures.js';
import { buildVisitors, updateVisitors, playerWatcher } from './visitors.js';
import { tourPose } from './tour.js';
import { initAudio, toggleMute, sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 900);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('stage').appendChild(renderer.domElement);

const state = { mode: params.get('walk') ? 'walk' : 'tour', tourStart: 0, yaw: 0, pitch: 0, keys: {}, drag: false, fps: 60, slow: 0, lastEnc: null };
const look = new THREE.Vector3(0, 3, 17), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const WORLD = { time: 0 };
// ?cam=x,y,z,yawDeg,pitchDeg — inspection camera for debugging (not part of the normal UI)
const dbg = params.get('cam') ? params.get('cam').split(',').map(Number) : null;

function setCaption(title, sub, lines, labels, alien) {
  $('capTitle').textContent = title; $('capSub').textContent = sub || '';
  for (let i = 0; i < 3; i++) { $('capL' + i).textContent = labels[i]; $('capT' + i).textContent = lines[i] || ''; }
  $('cap').classList.toggle('alien', !!alien);
}
const WELCOME = ['A zoo that even aliens queue up to visit', 'At the gate · five other planets represented', 'Do not feed the Gulp. Do not stare at the Glimmerwing.'];
const WELCOME_LABELS = ['WELCOME', 'TICKETS', 'HOUSE RULES'], ENC_LABELS = ['HOME PLANET', 'EATS', 'DANGER'], ALIEN_LABELS = ['HOME PLANET', 'EATS', 'WHY IT IS DANGEROUS'];
function captionFor(angle) {
  let best = null, bd = 1e9;
  for (const e of ENCLOSURES) { const m = (e.a0 + e.a1) / 2; const d = Math.abs(angDiff(angle, m)); if (d < bd) { bd = d; best = e; } }
  if (best !== state.lastEnc) {
    state.lastEnc = best;
    setCaption(best.name, best.sub, [best.home, best.eats, best.danger], best.kind === 'alien' ? ALIEN_LABELS : ENC_LABELS, best.kind === 'alien');
  }
}

function walkable(x, z) {
  const r = Math.hypot(x, z);
  if (r >= 4.9 && r <= 15.8) return true;
  return Math.abs(x) < 2.4 && z > 12 && z < 40;
}

function updateWalk(dt) {
  if (dbg) { camera.position.set(dbg[0], dbg[1], dbg[2]); state.yaw = (dbg[3] || 0) * DEG; state.pitch = (dbg[4] || 0) * DEG; }
  const k = state.keys, run = k.ShiftLeft || k.ShiftRight ? 2.1 : 1;
  let f = 0, s = 0;
  if (k.KeyW || k.ArrowUp) f += 1; if (k.KeyS || k.ArrowDown) f -= 1; if (k.KeyD || k.ArrowRight) s += 1; if (k.KeyA || k.ArrowLeft) s -= 1;
  const sp = 3.1 * run, sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
  let dx = (-sy * f + cy * s) * sp * dt, dz = (-cy * f - sy * s) * sp * dt;
  if (f || s && !dbg) {
    const p = camera.position;
    if (walkable(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; }
    else if (walkable(p.x + dx, p.z)) p.x += dx;
    else if (walkable(p.x, p.z + dz)) p.z += dz;
  }
  if (!dbg) camera.position.y = damp(camera.position.y, 1.65, 10, dt);
  const cp = Math.cos(state.pitch);
  look.set(camera.position.x - sy * cp, camera.position.y + Math.sin(state.pitch), camera.position.z - cy * cp);
  // the caption card follows whatever enclosure the player is facing
  const p = camera.position;
  if (radiusOf(p) > 16.2) { if (state.lastEnc !== 'welcome') { state.lastEnc = 'welcome'; setCaption('THE ZOO OF EVERYTHING', 'Welcome', WELCOME, WELCOME_LABELS, false); } }
  else captionFor(look.x * p.x + look.z * p.z > 0 ? angleOf(look) : angleOf(p));
}

function setMode(m) {
  state.mode = m;
  document.body.classList.toggle('walk', m === 'walk');
  $('mode').textContent = m === 'walk' ? 'FREE WALK' : 'GUIDED TOUR';
  $('hint').textContent = m === 'walk' ? 'C back to the tour · WASD / arrows move · drag or click to look · Shift run · F toss food · M sound' : 'C walk around yourself · F toss food · M sound';
  if (m === 'walk') {
    const d = new THREE.Vector3(); camera.getWorldDirection(d);
    state.yaw = Math.atan2(-d.x, -d.z); state.pitch = clamp(Math.asin(clamp(d.y, -0.9, 0.9)), -0.6, 0.08);   // start level, not at the sky
  } else state.tourStart = performance.now() - (state.tourT || 0) * 1000;
}

function currentEnc() {
  const p = camera.position, a = angleOf(p); let best = null, bd = 1e9;
  for (const e of ENCLOSURES) { const d = Math.abs(angDiff(a, (e.a0 + e.a1) / 2)); if (d < bd) { bd = d; best = e; } }
  return radiusOf(p) < 18 ? best : null;
}

function bindInput() {
  addEventListener('keydown', (e) => {
    initAudio(); state.keys[e.code] = true;
    if (e.code === 'KeyC') { setMode(state.mode === 'walk' ? 'tour' : 'walk'); e.preventDefault(); }
    else if (e.code === 'KeyT') { state.tourT = 0; state.tourStart = performance.now(); setMode('tour'); }
    else if (e.code === 'KeyF') { const en = currentEnc(); if (en) { tossFood(en.id, tmp.copy(camera.position).setY(1.4)); sfx.toss(); } }
    else if (e.code === 'KeyM') { $('sound').textContent = toggleMute() ? '🔇' : '🔊'; }
    else if (e.code === 'Space') { state.keys.Space = false; }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => { state.keys[e.code] = false; });
  addEventListener('blur', () => { state.keys = {}; });
  const el = renderer.domElement; let lx = 0, ly = 0;
  el.addEventListener('pointerdown', (e) => { initAudio(); state.drag = true; lx = e.clientX; ly = e.clientY; if (state.mode === 'walk' && el.requestPointerLock) { try { const p = el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (err) { /* ignore */ } } });
  addEventListener('pointerup', () => { state.drag = false; });
  addEventListener('pointermove', (e) => {
    if (state.mode !== 'walk') return;
    let dx = 0, dy = 0;
    if (document.pointerLockElement === el) { dx = e.movementX; dy = e.movementY; }
    else if (state.drag) { dx = e.clientX - lx; dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; } else return;
    state.yaw -= dx * 0.0026; state.pitch = clamp(state.pitch - dy * 0.0022, -1.1, 1.1);
  });
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
}

async function main() {
  await loadModels((p) => { $('bar').style.width = (p * 100).toFixed(0) + '%'; });
  const world = buildWorld(scene, renderer);
  populate(scene, world);
  const visitors = buildVisitors(scene, 26);
  bindInput();
  // sounds for the animals' calls
  const map = { trumpet: 'trumpet', neigh: 'neigh', honk: 'honk', quack: 'quack', chest: 'chest', hoot: 'hoot', hiss: 'hiss', crunch: 'crunch', gulp: 'gulp', burp: 'burp', mimic: 'mimic', step: 'step', peek: 'peek', ticket: 'ticket', photo: 'shutter', toss: 'toss' };
  const heard = (ev, d) => { const fn = map[ev]; if (fn) sfx[fn](); if (d && d.by && d.by.pos && radiusOf(d.by.pos) > 45) sfx[fn] && 0; };
  for (const ev of Object.keys(map)) bus.on_(ev, (d) => { if (d && d.by && radiusOf(d.by.pos) - 0 > 999) return; heard(ev, d); });
  bus.on_('photo', () => sfx.shutter());
  // the Glimmerwings chime when the visitor comes close
  let chimeT = 0;

  $('loading').style.display = 'none';
  state.tourT = parseFloat(params.get('t')) || 0;   // ?t=<seconds> starts the tour at a given time
  setMode(state.mode);
  let last = performance.now(), frames = 0, first = true;
  const q = () => new URLSearchParams(location.search).get('q');
  if (q() === 'low') { renderer.setPixelRatio(1); renderer.shadowMap.enabled = false; }

  function frame(now) {
    requestAnimationFrame(frame);
    const real = Math.min(0.25, (now - last) / 1000); last = now;
    const dt = Math.min(0.05, real);
    state.fps = state.fps * 0.95 + (1 / Math.max(real, 0.001)) * 0.05;
    // adaptive quality: keep it smooth on slow machines
    if (state.fps < 26) { state.slow += real; if (state.slow > 2.5) { state.slow = 0; if (renderer.getPixelRatio() > 1) renderer.setPixelRatio(1); else if (renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); } } } else state.slow = 0;

    WORLD.time += dt; const t = WORLD.time;
    for (const f of world.anim) f(dt, t);

    // camera
    if (state.mode === 'tour') {
      state.tourT = (now - state.tourStart) / 1000;
      const info = tourPose(state.tourT, camera.position, look);
      if (info.phase === 'avenue') { if (state.lastEnc !== 'welcome') { state.lastEnc = 'welcome'; setCaption('THE ZOO OF EVERYTHING', 'Welcome', WELCOME, WELCOME_LABELS, false); } }
      else captionFor(info.angle);
      $('bar2').style.width = ((state.tourT % TOUR_SECONDS) / TOUR_SECONDS * 100).toFixed(1) + '%';
      // fade out at the very end and in again at the start, so the loop back to the gate is not a visible jump
      const tt = state.tourT % TOUR_SECONDS;
      if (tt > TOUR_SECONDS - 1.2 || tt < 0.5) { if (first) $('fade').classList.remove('off'); } else $('fade').classList.add('off');
    } else updateWalk(dt);
    camera.lookAt(look);
    camera.getWorldDirection(zoo.camDir); zoo.cam.copy(camera.position); zoo.visitorPos.copy(camera.position);

    // life
    updateVisitors(dt, t, visitors, camera, state.mode === 'tour' ? 3.0 : 1.6);
    zoo.watchers = visitors.filter((v) => v.state === 'watch' && v.enc).map((v) => ({ enc: v.enc.id, pos: v.pos, lookAt: v.lookAt, right: v.right, moving: v.moving, hue: v.hue, flash: v.flash }));
    const pw = playerWatcher(camera.position);
    if (pw) { const d = tmp2.copy(look).sub(camera.position); pw.right.set(-d.z, 0, d.x).normalize(); pw.moving = state.mode === 'walk' && (state.keys.KeyW || state.keys.KeyS || state.keys.KeyA || state.keys.KeyD || state.keys.ArrowUp || state.keys.ArrowDown) ? 1 : 0; zoo.watchers.push(pw); }
    updateLife(dt, t);
    chimeT -= dt;
    if (chimeT <= 0) { chimeT = 5 + Math.random() * 6; const g = zoo.creatures.find((c) => c.enc.id === 'glim'); if (g && g.dist(camera.position) < 16) sfx.chime(); }

    renderer.render(scene, camera);
    if (first) { first = false; if (state.mode !== 'tour') $('fade').classList.add('off'); }
    if (++frames === 3) window.__ready = true;
    window.__info = JSON.stringify({ mode: state.mode, tourT: +(state.tourT || 0).toFixed(1), fps: +state.fps.toFixed(1), cam: camera.position.toArray().map((v) => +v.toFixed(1)), enc: state.lastEnc && state.lastEnc.id, creatures: zoo.creatures.length, visitors: visitors.length, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
  }
  requestAnimationFrame(frame);
}

main().catch((e) => { console.error(e); const l = $('loading'); l.style.display = 'flex'; l.querySelector('p').textContent = 'Could not start: ' + e.message; });
