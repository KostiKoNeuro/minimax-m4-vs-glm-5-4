// Visitors: alien and human guests who queue at the ticket booth, stroll the ring, queue at popular
// enclosures, watch, wave, take photos and toss food. They are built from primitives.
import * as THREE from 'three';
import { DEG, R, ENCLOSURES, clamp, rnd, pick, polar, angleOf, radiusOf, angDiff, angDamp, damp } from './config.js';
import { M } from './world.js';
import { bus, zoo, tossFood, emote } from './creatures.js';

const POPULAR = { penguins: 3, glim: 3, elephants: 2, gulp: 2, mim: 1 };
// ticket queue: a line along the avenue, the booth window is at its head
const QX = 1.3, QZ = 27.5, QSTEP = 1.25, GATE_IN = new THREE.Vector3(0.3, 0, 15.6);
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
const mats = {};
function mm(c, glow) { const k = c + (glow ? 'g' : ''); return mats[k] || (mats[k] = glow ? new THREE.MeshBasicMaterial({ color: c }) : mat(c)); }
function part(parent, geo, material, x, y, z, sx = 1, sy = 1, sz = 1) { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m; }
const SPH = new THREE.SphereGeometry(1, 14, 10), CYL = new THREE.CylinderGeometry(1, 1, 1, 8), CONE = new THREE.ConeGeometry(1, 1, 8), BOX = new THREE.BoxGeometry(1, 1, 1);

const TYPES = {
  grey: { h: 1.55, build(g, s) { part(g, SPH, mm(0xa9b9c9), 0, 1.25, 0, 0.2, 0.3, 0.16); part(g, SPH, mm(0xb8c8d8), 0, 1.62, 0, 0.24, 0.27, 0.24); part(g, SPH, mm(0x101018), -0.1, 1.64, 0.19, 0.075, 0.1, 0.04); part(g, SPH, mm(0x101018), 0.1, 1.64, 0.19, 0.075, 0.1, 0.04); limbs(g, 0xa9b9c9, 0.045, 0.5, 1.0); }, hue: 0.58 },
  zorb: { h: 1.35, build(g) { part(g, SPH, mm(0x6fd36a), 0, 0.75, 0, 0.36, 0.45, 0.32); part(g, SPH, mm(0x7fe07a), 0, 1.32, 0, 0.3, 0.24, 0.27); for (const x of [-0.12, 0, 0.12]) part(g, SPH, mm(0xfff8d0, true), x, 1.42, 0.2, 0.055, 0.055, 0.04); part(g, CYL, mm(0x3aa84a), 0, 1.62, 0, 0.02, 0.22, 0.02); part(g, SPH, mm(0xffe14a, true), 0, 1.75, 0, 0.06, 0.06, 0.06); limbs(g, 0x6fd36a, 0.05, 0.36, 0.8); }, hue: 0.33 },
  tent: { h: 1.7, build(g) { part(g, SPH, mm(0xe07a5f), 0, 1.1, 0, 0.3, 0.4, 0.26); part(g, SPH, mm(0xea8a6f), 0, 1.62, 0, 0.26, 0.3, 0.26); part(g, SPH, mm(0xffffff), -0.1, 1.66, 0.2, 0.06, 0.07, 0.04); part(g, SPH, mm(0xffffff), 0.1, 1.66, 0.2, 0.06, 0.07, 0.04); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; const t = part(g, CYL, mm(0xd06a50), Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.18, 0.06, 0.6, 0.06); t.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); } arms(g, 0xe07a5f, 0.045, 0.5, 1.2); }, hue: 0.05 },
  robot: { h: 1.8, build(g) { part(g, BOX, mm(0xc9d2de), 0, 1.05, 0, 0.5, 0.6, 0.32); part(g, BOX, mm(0x2a3140), 0, 1.6, 0, 0.42, 0.3, 0.34); part(g, SPH, mm(0x4ff0ff, true), -0.1, 1.62, 0.17, 0.05, 0.05, 0.02); part(g, SPH, mm(0x4ff0ff, true), 0.1, 1.62, 0.17, 0.05, 0.05, 0.02); part(g, CYL, mm(0x8d97a8), 0, 1.84, 0, 0.015, 0.2, 0.015); part(g, SPH, mm(0xff4fd8, true), 0, 1.96, 0, 0.045, 0.045, 0.045); limbs(g, 0x8d97a8, 0.06, 0.55, 0.75); arms(g, 0x8d97a8, 0.05, 0.5, 1.25); }, hue: 0.52 },
  blob: { h: 1.2, build(g) { part(g, SPH, mm(0x7ad7ff), 0, 0.85, 0, 0.42, 0.36, 0.42); part(g, SPH, mm(0x101018), -0.14, 0.92, 0.36, 0.06, 0.08, 0.04); part(g, SPH, mm(0x101018), 0.14, 0.92, 0.36, 0.06, 0.08, 0.04); part(g, CYL, mm(0x5ab8e8), 0, 1.28, 0, 0.02, 0.2, 0.02); part(g, SPH, mm(0xfff3a0, true), 0, 1.4, 0, 0.07, 0.07, 0.07); }, hover: 0.25, hue: 0.55 },
  crystal: { h: 1.7, build(g) { part(g, CONE, mm(0xb58cff), 0, 0.8, 0, 0.3, 1.6, 0.3).rotation.x = Math.PI; part(g, CONE, mm(0xd0b0ff), 0, 1.55, 0, 0.26, 0.6, 0.26); part(g, SPH, mm(0xffffff, true), 0, 1.52, 0.2, 0.07, 0.07, 0.04); arms(g, 0xb58cff, 0.04, 0.45, 1.2); }, hue: 0.75 },
  cyclops: { h: 1.5, build(g) { part(g, SPH, mm(0xf2c14e), 0, 0.8, 0, 0.32, 0.42, 0.28); part(g, SPH, mm(0xf7d06a), 0, 1.35, 0, 0.3, 0.28, 0.28); part(g, SPH, mm(0xffffff), 0, 1.38, 0.22, 0.13, 0.13, 0.08); part(g, SPH, mm(0x201020), 0, 1.38, 0.29, 0.06, 0.06, 0.03); limbs(g, 0xf2c14e, 0.055, 0.4, 0.8); arms(g, 0xf2c14e, 0.045, 0.42, 1.05); }, hue: 0.13 },
  human: { h: 1.75, build(g, s) { const shirt = [0xd9463a, 0x3b7fd9, 0xf2c230, 0x2fa56a, 0xe07ab8][s % 5]; part(g, BOX, mm(shirt), 0, 1.15, 0, 0.42, 0.6, 0.24); part(g, SPH, mm(0xe8b796), 0, 1.62, 0, 0.15, 0.17, 0.15); part(g, SPH, mm([0x3a2a1c, 0x111111, 0xc98a3a][s % 3]), 0, 1.7, -0.02, 0.16, 0.11, 0.16); limbs(g, 0x34405a, 0.07, 0.55, 0.85); arms(g, 0xe8b796, 0.05, 0.5, 1.35); }, hue: 0.0 },
  kid: { h: 1.15, build(g, s) { const shirt = [0xff8a3a, 0x4fc3f7, 0xba68c8][s % 3]; part(g, BOX, mm(shirt), 0, 0.72, 0, 0.3, 0.4, 0.2); part(g, SPH, mm(0xe8b796), 0, 1.03, 0, 0.14, 0.15, 0.14); part(g, SPH, mm(0x6b3a1c), 0, 1.09, -0.01, 0.15, 0.09, 0.15); limbs(g, 0x34405a, 0.05, 0.32, 0.52); arms(g, 0xe8b796, 0.04, 0.3, 0.88); }, hue: 0.1 },
};
function limbs(g, c, r, len, y) { const m = mm(c); for (const s of [-1, 1]) part(g, CYL, m, s * r * 2.4, y - len / 2, 0, r, len, r); }
function arms(g, c, r, len, y) { const m = mm(c); const out = []; for (const s of [-1, 1]) { const p = new THREE.Group(); p.position.set(s * 0.3, y, 0); const a = part(p, CYL, m, 0, -len / 2, 0, r, len, r); a.castShadow = false; g.add(p); out.push(p); } g.userData.arms = out; return out; }

const NAMES = ['grey', 'zorb', 'tent', 'robot', 'blob', 'crystal', 'cyclops', 'human', 'human', 'kid'];

class Visitor {
  constructor(scene, type, seed) {
    this.type = type; this.def = TYPES[type]; this.root = new THREE.Group(); this.def.build(this.root, seed);
    this.seed = seed; this.visits = 0; this.maxVisits = 1 + (seed % 3); this.out = false;
    this.root.scale.setScalar(type === 'kid' ? 0.78 : type === 'human' ? rnd(0.95, 1.08) : rnd(0.92, 1.1));
    this.pos = this.root.position; this.heading = 90; this.speed = 0; this.state = 'queue'; this.timer = 0; this.phase = rnd(6);
    this.isPlayer = false; this.hue = this.def.hue; this.moving = 0; this.lookAt = null; this.right = new THREE.Vector3(1, 0, 0);
    this.wander = rnd(0.8, 1.3); this.came = rnd(8, 22); this.tossT = rnd(6, 16); this.photoT = rnd(3, 8); this.waveT = rnd(2, 7); this.dir = Math.random() < 0.5 ? 1 : -1;
    this.r = rnd(11.6, 14.6); this.target = new THREE.Vector3(); this.speedMax = type === 'kid' ? 1.25 : rnd(1.05, 1.45); this.hover = this.def.hover || 0;
    scene.add(this.root);
  }
  goTo(p) { this.target.copy(p); }
  move(dt, speed) {
    const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.25) { this.speed = damp(this.speed, 0, 8, dt); this.moving = 0; return true; }
    const want = Math.atan2(dz, dx) / DEG; this.heading = angDamp(this.heading, want, 5, dt);
    const diff = Math.abs(angDiff(want, this.heading)); this.speed = damp(this.speed, speed * clamp(1.2 - diff / 110, 0.2, 1), 5, dt);
    this.pos.x += Math.cos(this.heading * DEG) * this.speed * dt; this.pos.z += Math.sin(this.heading * DEG) * this.speed * dt;
    this.moving = clamp(this.speed, 0, 1); return false;
  }
  animate(dt, t) {
    this.root.rotation.y = Math.PI / 2 - this.heading * DEG;
    const sw = Math.sin(t * (5 + this.speed * 3) + this.phase) * 0.6 * clamp(this.speed * 1.4, 0, 1);
    this.root.position.y = this.hover + (this.hover ? Math.sin(t * 2 + this.phase) * 0.08 : Math.abs(sw) * 0.04);
    this.root.rotation.z = this.hover ? 0 : sw * 0.05;
    const arms = this.root.userData.arms; this.wave = Math.max(0, (this.wave || 0) - dt);
    if (arms) arms.forEach((a, i) => { const s = i ? 1 : -1; a.rotation.x = this.wave > 0 && i === 1 ? -2.6 + Math.sin(t * 12) * 0.4 : -sw * s; a.rotation.z = this.wave > 0 && i === 1 ? 0 : s * 0.08; });
  }
}

export function buildVisitors(scene, n = 26) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const type = NAMES[i % NAMES.length]; const v = new Visitor(scene, type, i);
    const e = ENCLOSURES[i % ENCLOSURES.length]; v.homeEnc = e;
    // half of them start already inside the zoo, the rest queue for tickets at the entrance
    const inQueue = list.filter((o) => o.state === 'queue').length;
    if (i % 2 === 0 || inQueue >= 10) { const a = rnd(0, 360), r = rnd(11.6, 14.6); v.pos.set(r * Math.cos(a * DEG), 0, r * Math.sin(a * DEG)); v.state = 'walk'; v.dir = Math.random() < 0.5 ? 1 : -1; v.nextStop(); }
    else { v.pos.set(QX, 0, QZ + inQueue * QSTEP); v.state = 'queue'; }
    list.push(v);
  }
  return list;
}

Visitor.prototype.nextStop = function () {
  // 45%: stop at the next enclosure (queue if popular), else keep walking a while
  this.state = 'walk'; this.targetR = this.r; this.walkFor = rnd(3, 9);
  if (Math.random() < 0.6) { const e = ENCLOSURES[Math.floor(Math.random() * ENCLOSURES.length)]; this.goalEnc = e; }
  else this.goalEnc = null;
};

Visitor.prototype.arriveEnc = function (e) {
  const q = POPULAR[e.id] || 0; const side = Math.random() < 0.5 ? 0 : 1;
  // watch spots: either side of the enclosure, but never in front of its sign (which stands at a0 + 3.4)
  const base = side ? e.a1 - rnd(3.2, 7) : e.a0 + rnd(8, 13);
  this.spotA = base; this.state = 'toEnc';
  this.target.copy(polar(R.fence - 1.35 - q * 0.85, base));
};

export function updateVisitors(dt, t, visitors, camera, avoidR = 1.6) {
  const queueHead = visitors.filter((v) => v.state === 'queue').sort((a, b) => a.pos.z - b.pos.z)[0];
  const queueLen = visitors.filter((o) => o.state === 'queue').length;
  const spots = {}; // taken watch spots: encId -> Set(angle)
  // the camera's heading on the ground plane
  const fwd = camera.getWorldDirection(new THREE.Vector3()), fl = Math.hypot(fwd.x, fwd.z);
  if (fl > 1e-4) { fwd.x /= fl; fwd.z /= fl; } else fwd.set(0, 0, 0);
  for (const v of visitors) if (v.state === 'watch' || v.state === 'toEnc') { const k = v.enc ? v.enc.id : ''; (spots[k] = spots[k] || new Set()).add(v.spotA); }
  for (const v of visitors) {
    v.right = new THREE.Vector3(Math.cos((v.heading - 90) * DEG), 0, Math.sin((v.heading - 90) * DEG));
    switch (v.state) {
      case 'queue': {
        // shuffle forward along the line
        const idx = visitors.filter((o) => o.state === 'queue').sort((a, b) => a.pos.z - b.pos.z).indexOf(v);
        v.goTo(new THREE.Vector3(QX + Math.sin(idx * 1.7) * 0.12, 0, QZ + idx * QSTEP)); v.move(dt, 0.9); v.heading = angDamp(v.heading, v === queueHead ? 0 : 270, 4, dt);
        if (v === queueHead) { v.timer += dt; v.lookAt = new THREE.Vector3(2.1, 1.6, QZ); if (v.timer > 2.6) { v.timer = 0; v.state = 'enter'; v.enc = null; v.goTo(new THREE.Vector3(0.2, 0, 15.2)); bus.emit('ticket', { by: v }); emote(v, '🎟️', 1.6); } }
        break;
      }
      case 'enter': { if (v.move(dt, v.speedMax)) { v.state = 'walk'; v.dir = Math.random() < 0.5 ? 1 : -1; v.r = rnd(11.6, 14.6); v.nextStop(); v.goalEnc = ENCLOSURES[Math.floor(Math.random() * ENCLOSURES.length)]; } break; }
      case 'walk': {
        // done touring and the queue is short: go back to the gate and queue for a ticket again
        if (v.visits >= v.maxVisits && queueLen < 8) { v.state = 'exit'; v.out = false; break; }
        v.walkFor -= dt;
        const a = angleOf(v.pos);
        if (v.goalEnc && Math.abs(angDiff(a, (v.goalEnc.a0 + v.goalEnc.a1) / 2)) < 12 && v.walkFor < 2) { v.arriveEnc(v.goalEnc); v.enc = v.goalEnc; v.goalEnc = null; break; }
        if (v.walkFor <= 0) v.nextStop();
        const ta = a + v.dir * 6; v.goTo(polar(v.r, ta)); v.move(dt, v.speedMax * v.wander);
        // stay out of the plaza edge
        const rr = radiusOf(v.pos); if (rr < 10.9) { v.pos.multiplyScalar(10.9 / rr); }
        break;
      }
      case 'toEnc': {
        const done = v.move(dt, v.speedMax * 1.1);
        if (done) { v.state = 'watch'; v.timer = rnd(9, 18); v.tossT = rnd(2, 7); v.photoT = rnd(1.5, 5); v.waveT = rnd(1, 5); const c = zoo.creatures.filter((k) => k.enc === v.enc).sort((p, q) => p.dist(v.pos) - q.dist(v.pos))[0]; v.watched = c || null; }
        break;
      }
      case 'watch': {
        v.timer -= dt; v.speed = damp(v.speed, 0, 8, dt); v.moving = 0;
        const c = v.watched; const look = c ? c.pos : polar(22, v.spotA, 1);
        v.heading = angDamp(v.heading, angleOf(new THREE.Vector3(look.x - v.pos.x, 0, look.z - v.pos.z)), 4, dt);
        v.lookAt = c ? c.pos : null; v.spotPos = v.pos;
        v.tossT -= dt; v.photoT -= dt; v.waveT -= dt;
        if (v.tossT <= 0) { v.tossT = rnd(9, 20); if (c) { tossFood(v.enc.id, new THREE.Vector3(v.pos.x, 1.3, v.pos.z)); emote(v, '🥜', 1.4); } }
        if (v.photoT <= 0) { v.photoT = rnd(6, 14); v.flash = 0.25; bus.emit('photo', { enc: v.enc.id, pos: v.pos }); flash(v); }
        if (v.waveT <= 0) { v.waveT = rnd(5, 11); v.wave = 1.6; bus.emit('wave', { enc: v.enc.id, pos: v.pos }); }
        if (v.timer <= 0) { v.state = 'walk'; v.visits++; v.lookAt = null; v.watched = null; v.dir = Math.random() < 0.5 ? 1 : -1; v.r = rnd(11.6, 14.6); v.nextStop(); }
        break;
      }
      case 'exit': {
        // finished touring: walk back round to the gate, out, and join the back of the ticket queue
        if (!v.out) {
          const a = angleOf(v.pos), d = angDiff(90, a);
          if (Math.abs(d) > 9 && radiusOf(v.pos) < 16.5) { v.goTo(polar(v.r, a + Math.sign(d) * 6)); v.move(dt, v.speedMax * 1.2); }
          else { v.goTo(GATE_IN); if (v.move(dt, v.speedMax * 1.2)) v.out = true; }
        } else {
          v.goTo(new THREE.Vector3(QX, 0, QZ + queueLen * QSTEP));
          if (v.move(dt, v.speedMax * 1.2)) { v.state = 'queue'; v.timer = 0; v.visits = 0; v.out = false; }
        }
        break;
      }
      default: break;
    }
    // step aside for the camera / player so nobody blocks the view
    if (v.state !== 'queue') {
      const cdx = v.pos.x - camera.position.x, cdz = v.pos.z - camera.position.z, cd = Math.hypot(cdx, cdz);
      if (cd < avoidR && cd > 0.01) { const k = (avoidR - cd) * Math.min(1, 4 * dt) / cd; v.pos.x += cdx * k; v.pos.z += cdz * k; }
      // on the guided tour, strollers also keep the middle of the picture clear: they step to the side of the camera's line of sight
      if (avoidR > 2 && v.state === 'walk') {
        const ahead = cdx * fwd.x + cdz * fwd.z, lat = cdx * fwd.z - cdz * fwd.x, clear = 1.0 + 0.3 * Math.max(0, ahead);
        if (ahead > -0.5 && ahead < 8 && Math.abs(lat) < clear) { const k = (clear - Math.abs(lat)) * Math.min(1, 5 * dt) * (lat >= 0 ? 1 : -1); v.pos.x += fwd.z * k; v.pos.z -= fwd.x * k; }
      }
      if (v.state === 'walk' || v.state === 'toEnc' || v.state === 'watch') { const rr = radiusOf(v.pos); if (rr > 15.75) v.pos.multiplyScalar(15.75 / rr); else if (rr < 10.9) v.pos.multiplyScalar(10.9 / rr); }
    }
    v.flash = Math.max(0, (v.flash || 0) - dt);
    v.animate(dt, t);
  }
}

let flashSprite = null;
function flash(v) {
  if (!flashSprite) { flashSprite = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false })); }
  const m = flashSprite.clone(); m.position.set(v.pos.x + Math.cos(v.heading * DEG) * 0.4, 1.25, v.pos.z + Math.sin(v.heading * DEG) * 0.4); v.root.parent.add(m);
  let life = 0.18; const tick = () => { life -= 0.016; m.material.opacity = Math.max(0, life / 0.18); m.scale.setScalar(1 + (0.18 - life) * 14); if (life <= 0) v.root.parent.remove(m); else requestAnimationFrame(tick); }; tick();
}

// The player counts as a watcher too: which enclosure are they standing at?
export function playerWatcher(pos) {
  const r = radiusOf(pos); if (r < 15.2 || r > 17.2) return null;
  const a = angleOf(pos); const e = ENCLOSURES.find((x) => a >= x.a0 - 1 && a <= x.a1 + 1); if (!e) return null;
  return { enc: e.id, pos: pos.clone(), isPlayer: true, moving: 0, right: new THREE.Vector3(), lookAt: null, hue: 0 };
}
