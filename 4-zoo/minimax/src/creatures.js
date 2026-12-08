// Life simulation: Earth animals (procedurally animated GLB models), the five invented alien species,
// food, emotes and the event bus that lets creatures react to each other and to the visitors.
import * as THREE from 'three';
import { DEG, R, ENCLOSURES, SPECIES, clamp, lerp, smooth, rnd, pick, polar, angleOf, radiusOf, angDiff, angDamp, damp } from './config.js';
import { makeAnimal } from './models.js';
import { M, ryTan } from './world.js';

export const bus = { on: {}, emit(ev, data) { (this.on[ev] || []).forEach((f) => f(data)); }, on_(ev, f) { (this.on[ev] = this.on[ev] || []).push(f); } };
export const zoo = { creatures: [], foods: [], watchers: [], cam: new THREE.Vector3(), camDir: new THREE.Vector3(0, 0, -1), time: 0, visitorPos: new THREE.Vector3(0, 1.65, 27) };

const V = (x, z) => new THREE.Vector3(x, 0, z);
export const enc = (id) => ENCLOSURES.find((e) => e.id === id);
function clampToEnc(e, p, pad = 1.3) {
  const r = clamp(radiusOf(p), R.fence + pad, R.back - pad - 0.6); const a = clamp(angleOf(p), e.a0 + 2.2, e.a1 - 2.2);
  p.set(r * Math.cos(a * DEG), 0, r * Math.sin(a * DEG)); return p;
}
function randomIn(e, pad = 1.6, rMin = R.fence + 1.6, rMax = R.back - 2.2) {
  return polar(rnd(rMin, rMax), rnd(e.a0 + 2.6, e.a1 - 2.6));
}

// ------------------------------------------------------------------ food
const FOOD = {
  hay: { c: 0xd9b24a, s: 0.32 }, fruit: { c: 0xe04a3a, s: 0.2 }, fish: { c: 0x9fc4dd, s: 0.24 }, banana: { c: 0xf7d83a, s: 0.2 },
  rock: { c: 0x8a8478, s: 0.26 }, tyre: { c: 0x222226, s: 0.34 }, sock: { c: 0xf2f2f2, s: 0.2 }, spark: { c: 0xfff3a0, s: 0.14 }, photo: { c: 0xffffff, s: 0.2 },
};
const foodGeo = new THREE.IcosahedronGeometry(1, 0);
export function tossFood(encId, from) {
  const e = enc(encId); if (!e) return;
  if (zoo.foods.filter((f) => f.enc === encId).length >= 6) return;
  const f = FOOD[e.food] || FOOD.hay; const mesh = new THREE.Mesh(foodGeo, new THREE.MeshStandardMaterial({ color: f.c, roughness: 0.7, emissive: e.food === 'spark' ? 0xffee88 : 0, emissiveIntensity: 1.5 }));
  mesh.scale.setScalar(f.s); mesh.castShadow = true;
  const tgt = randomIn(e, 2.0, R.fence + 1.4, R.fence + 5.5); const p0 = from ? from.clone() : polar(R.fence - 0.6, angleOf(tgt), 1.5);
  scene0().add(mesh);
  zoo.foods.push({ enc: encId, mesh, t: 0, p0, p1: tgt, dur: 0.9, landed: false, life: 22 });
  bus.emit('toss', { enc: encId, pos: tgt });
}
let _scene = null; export function setScene(s) { _scene = s; } const scene0 = () => _scene;

// ------------------------------------------------------------------ emotes
const emoteTex = {};
function emoteMat(sym) {
  if (emoteTex[sym]) return emoteTex[sym];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.font = '96px "Segoe UI Emoji", "Apple Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sym, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (emoteTex[sym] = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
}
export function emote(c, sym, dur = 2.2) {
  if (c.emote && c.emote.life > dur * 0.6) return;
  if (c.emote) c.emote.sprite.material = emoteMat(c.emote.sym);
  const s = new THREE.Sprite(emoteMat(sym)); s.scale.setScalar(0.7 * (c.size || 1)); c.root.add(s);
  c.emote = { sprite: s, life: dur, sym, h: c.emoteH || 1.3 };
}
export function updateEmotes(dt) {
  for (const c of zoo.creatures) {
    const e = c.emote; if (!e) continue;
    e.life -= dt; e.sprite.position.set(0, e.h + (1 - clamp(e.life / 2.2, 0, 1)) * 0.5, 0);
    const k = clamp(e.life / 0.4, 0, 1); e.sprite.scale.setScalar(0.7 * (c.size || 1) * (0.6 + 0.4 * k));
    if (e.life <= 0) { c.root.remove(e.sprite); c.emote = null; }
  }
}

// ------------------------------------------------------------------ base creature
class Creature {
  constructor(e) {
    this.enc = e; this.root = new THREE.Group(); this.pos = this.root.position; this.heading = rnd(360); this.speed = 0;
    this.state = 'idle'; this.timer = rnd(1, 4); this.target = null; this.size = 1; this.emoteH = 1.3; this.bob = 0; this.pitch = 0; this.roll = 0;
    this.r = 0.6; this.alert = 0;
  }
  face(p, dt, rate = 3) { this.heading = angDamp(this.heading, angleOf(V(p.x - this.pos.x, p.z - this.pos.z)), rate, dt); }
  dist(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }
  steer(dt, speed, turnRate) {
    const d = this.target ? V(this.target.x - this.pos.x, this.target.z - this.pos.z) : V(Math.cos(this.heading * DEG), Math.sin(this.heading * DEG));
    const dist = d.length(); if (dist > 0.001) d.multiplyScalar(1 / dist);
    let want = Math.atan2(d.z, d.x) / DEG; let sp = speed;
    const diff = Math.abs(angDiff(want, this.heading));
    if (this.enc) { // avoid the side walls: turn away when heading into one
      const a = angleOf(this.pos), edge = Math.min(a - this.enc.a0, this.enc.a1 - a), pr = radiusOf(this.pos);
      const da = angDiff(a + (want - this.heading) * 0.25, angleOf(this.pos));
      if ((edge < 4 && Math.sign(angDiff(want, a)) !== Math.sign(da || 1) && Math.abs(angDiff(want, a)) > 30) && pr > R.fence + 1.2) { sp *= 0.3; want = a + Math.sign(da || 1) * 70; }
    }
    this.heading = angDamp(this.heading, want, turnRate, dt);
    sp *= clamp(1.15 - diff / 120, 0.15, 1);
    this.speed = damp(this.speed, dist < 0.25 ? 0 : sp, 5, dt);
    this.pos.x += Math.cos(this.heading * DEG) * this.speed * dt; this.pos.z += Math.sin(this.heading * DEG) * this.speed * dt;
    return dist;
  }
  separate(dt) {
    for (const o of zoo.creatures) {
      if (o === this || o.enc !== this.enc || o.dead) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz), min = (this.r + o.r) * 0.9;
      if (d < min && d > 0.001) { const f = (min - d) / min * 2.2 * dt; this.pos.x += dx / d * f; this.pos.z += dz / d * f; }
    }
    if (this.enc) clampToEnc(this.enc, this.pos, this.r + 0.6);
  }
  // returns the visitor (player or NPC) watching this enclosure from the nearest fence spot, or null
  nearestWatcher() {
    let best = null, bd = 1e9;
    for (const w of zoo.watchers) { if (w.enc !== this.enc.id) continue; const d = this.dist(w.pos) + (w.isPlayer ? -2 : 0); if (d < bd) { bd = d; best = w; } }
    return bd < 14 ? best : null;
  }
}

// ------------------------------------------------------------------ Earth animals
class Animal extends Creature {
  constructor(e, species, x, z, sizeMul = 1) {
    super(e); this.species = species; this.sp = SPECIES[species];
    const a = makeAnimal(species, sizeMul); this.model = a.group; this.U = a.U; this.root.add(a.group);
    this.size = this.sp.h * sizeMul; this.r = this.sp.r * sizeMul; this.emoteH = this.size + 0.5; this.scaleMul = sizeMul;
    this.pos.set(x, 0, z); this.heading = angleOf(V(-x, -z)) + rnd(-40, 40); this.phase = rnd(6); this.grazeT = 0; this.grazeGoal = 0;
    this.tame = rnd(0.4, 1); this.calf = null; this.mom = null; this.rear = 0; this.wallow = 0;
  }
  pickState() {
    const w = this.nearestWatcher(), r = Math.random();
    if (w && r < this.sp.curious * 0.55 * this.tame) { this.state = 'approach'; this.target = polar(R.fence + this.r + 0.7, angleOf(w.pos)); this.timer = rnd(5, 9); return; }
    if (r < 0.34) { this.state = 'eat'; this.target = randomIn(this.enc, this.r + 0.8, R.fence + 1.5, R.back - 2); this.timer = rnd(6, 12); return; }
    if (r < 0.55) { this.state = 'idle'; this.timer = rnd(2, 5); return; }
    this.state = 'wander'; this.target = randomIn(this.enc, this.r + 0.8); this.timer = rnd(6, 12);
  }
  update(dt, t) {
    const sp = this.sp, U = this.U;
    this.timer -= dt;
    if (this.mom) { // calf follows its mother
      this.target = V(this.mom.pos.x - Math.cos(this.mom.heading * DEG) * 1.9, this.mom.pos.z - Math.sin(this.mom.heading * DEG) * 1.9);
      this.state = 'follow'; if (this.dist(this.target) > 7) this.speed = sp.run * 0.8;
    }
    if (this.state === 'flee') { if (this.timer <= 0 || !this.target) this.pickState(); }
    else if (this.state === 'lunge') { if (this.timer <= 0) this.pickState(); else if (this.target) this.steer(dt, sp.run, sp.turn * 2); }
    else if (this.state === 'approach') {
      if (this.timer <= 0) this.pickState();
      else { const w = this.nearestWatcher(); if (w) { this.target = polar(R.fence + this.r + 0.7, angleOf(w.pos)); if (this.dist(this.target) < 0.6) this.face(w.pos, dt, 3); } else this.pickState(); }
    } else if (this.state === 'eat') {
      if (this.timer <= 0) this.pickState();
      else if (this.target && this.dist(this.target) > 0.5) { this.steer(dt, sp.walk, sp.turn); this.grazeGoal = 0; }
      else { this.grazeGoal = sp.graze; if (this.grazeT > 0.75 && Math.random() < dt * 0.5) bus.emit('munch', { by: this }); }
    } else if (this.state === 'wander' || this.state === 'follow') {
      if (this.timer <= 0) this.pickState(); else if (this.target) this.steer(dt, this.state === 'follow' ? sp.walk * 1.5 : sp.walk, sp.turn);
    } else if (this.state === 'idle') {
      this.speed = damp(this.speed, 0, 6, dt);
      if (this.timer <= 0) this.pickState();
    } else if (this.state === 'special') {
      this.speed = damp(this.speed, 0, 6, dt);
      if (this.timer <= 0) this.pickState();
    }
    if (this.state !== 'eat' && this.state !== 'idle' && this.state !== 'special') this.grazeGoal = 0;
    this.spray = Math.max(0, (this.spray || 0) - dt);
    this.separate(dt);
    // --- animation
    const moving = this.speed > 0.05;
    const stride = sp.gait === 'bird' ? sp.h * 0.55 : sp.h * 0.75;
    this.phase += dt * (3.2 + this.speed / Math.max(0.25, stride) * 2.6) * (this.speed > 0.05 ? 1 : 0);
    U.uPhase.value = this.phase;
    U.uSwing.value = damp(U.uSwing.value, moving ? clamp(0.25 + this.speed * 0.22, 0.2, 0.75) : 0, 8, dt);
    U.uTailPhase.value += dt * (2.2 + this.alert * 6);
    U.uTailAmp.value = (sp.tailAmp || 0.1) * (1 + this.alert * 1.5);
    this.grazeT = damp(this.grazeT, this.grazeGoal, 2.2, dt);
    U.uGraze.value = this.grazeT * (1 + Math.sin(t * 2.3 + this.phase) * 0.05) * (this.grazeGoal ? 1 : 0);
    this.rear = damp(this.rear, this.rearGoal || 0, 5, dt); this.rearGoal = 0;
    this.root.rotation.set(0, Math.PI / 2 - this.heading * DEG, 0);
    this.model.rotation.x = -this.rear * 0.9;
    if (sp.hop && moving) this.model.position.y = Math.abs(Math.sin(this.phase * 0.5)) * sp.hop * clamp(this.speed, 0, 1.5);
    else this.model.position.y = 0;
    this.model.rotation.z = sp.waddle ? Math.sin(this.phase) * sp.waddle * clamp(this.speed * 2, 0, 1) : 0;
    this.model.rotation.x += sp.waddle && moving ? Math.sin(this.phase * 2) * 0.04 : 0;
    this.root.position.y = this.root.position.y * 0.9;
    this.alert = damp(this.alert, 0, 1.2, dt);
  }
  startle(from, strength = 1) {
    if (this.state === 'flee' && this.timer > 1) return;
    const d = V(this.pos.x - from.x, this.pos.z - from.z); if (d.lengthSq() < 0.01) d.set(1, 0);
    this.target = V(this.pos.x + d.x * 4 * strength, this.pos.z + d.z * 4 * strength); clampToEnc(this.enc, this.target, this.r + 0.8);
    this.state = 'flee'; this.timer = rnd(2.5, 4.5); this.alert = 1; this.grazeGoal = 0;
  }
}

// ------------------------------------------------------------------ ALIEN 1: Glimmerwing
class Glimmerwing extends Creature {
  constructor(e, x, z) {
    super(e); this.size = 1.1; this.r = 0.7; this.emoteH = 2.4; this.alt = rnd(1.8, 3.4); this.phase = rnd(6); this.charge = rnd(0.5, 1);
    this.pos.set(x, 0, z); this.color = new THREE.Color().setHSL(rnd(0.45, 0.9), 0.9, 0.6);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 10, 0, 6.3, 0, 1.75), new THREE.MeshStandardMaterial({ color: this.color, emissive: this.color, emissiveIntensity: 1.1, transparent: true, opacity: 0.55, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false }));
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.body = new THREE.Group(); this.body.add(bell, core); this.bell = bell; this.core = core;
    this.tent = [];
    for (let i = 0; i < 6; i++) {
      const piv = new THREE.Group(); piv.position.set(Math.cos(i * 1.047) * 0.3, -0.02, Math.sin(i * 1.047) * 0.3);
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.02, 0.7, 5), bell.material); t1.position.y = -0.35; const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.005, 0.7, 5), bell.material); t2.position.y = -1.05;
      piv.add(t1, t2); this.body.add(piv); this.tent.push({ piv, t1, t2 });
    }
    this.wings = [];
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CircleGeometry(0.6, 3), new THREE.MeshBasicMaterial({ color: 0xbff8ff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })); w.position.set(s * 0.75, 0.15, 0); w.rotation.set(0.4, 0, s * 0.3); this.body.add(w); this.wings.push(w); }
    this.light = new THREE.PointLight(this.color, 6, 6, 1.8); this.body.add(this.light);
    this.root.add(this.body); this.timer = rnd(2, 6);
  }
  pickState() {
    const w = this.nearestWatcher();
    if (w && Math.random() < 0.7) { this.state = 'approach'; this.target = polar(R.fence + 1.6, angleOf(w.pos)); this.timer = rnd(4, 8); }
    else { this.state = 'drift'; this.target = randomIn(this.enc, 2, R.fence + 2.5, R.back - 3); this.timer = rnd(4, 8); }
  }
  update(dt, t) {
    this.timer -= dt; if (this.timer <= 0 || !this.target) this.pickState();
    const w = this.state === 'approach' ? this.nearestWatcher() : null;
    if (w) { this.target = polar(R.fence + 1.6, angleOf(w.pos)); if (this.dist(this.target) < 0.8) this.face(w.pos, dt, 2); }
    // drift with a slow current so the swarm circles like a slow carousel
    const cur = V(this.pos.x, this.pos.z); const a = angleOf(cur); this.target = V(this.target.x + Math.cos((a + 8) * DEG) * 0.6, this.target.z + Math.sin((a + 8) * DEG) * 0.6);
    this.steer(dt, 1.1, 1.6);
    clampToEnc(this.enc, this.pos, 1.4);
    const sw = this.species2 = (this.species2 || 0) + dt * (1.4 + this.charge * 1.6);
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + this.phase);
    this.body.position.y = this.alt + Math.sin(t * 0.9 + this.phase) * 0.45;
    this.body.rotation.y = t * 0.6 + this.phase;
    this.bell.scale.setScalar(1 + pulse * 0.12);
    this.bell.material.emissiveIntensity = 0.7 + pulse * 1.3 + this.charge * 0.6;
    this.core.scale.setScalar(0.8 + pulse * 0.5); this.light.intensity = 4 + pulse * 7;
    this.tent.forEach((tn, i) => { const s = Math.sin(sw * 1.7 + i) * 0.5; tn.t1.rotation.set(s, 0, Math.cos(sw * 1.3 + i) * 0.4); tn.t2.rotation.set(Math.sin(sw * 1.7 + i - 0.9) * 0.8, 0, Math.cos(sw * 1.3 + i - 0.9) * 0.7); });
    this.wings.forEach((wg, i) => { wg.rotation.z = (i ? -1 : 1) * (0.3 + Math.sin(sw * 3) * 0.5); });
  }
}

// ------------------------------------------------------------------ ALIEN 2: Cragchew
class Cragchew extends Creature {
  constructor(e, x, z) {
    super(e); this.size = 1.5; this.r = 1.25; this.emoteH = 2.5; this.pos.set(x, 0, z); this.jaw = 0; this.jawGoal = 0; this.shake = 0;
    const rockM = new THREE.MeshStandardMaterial({ color: 0x6f6a70, roughness: 0.95, flatShading: true });
    const cryM = new THREE.MeshStandardMaterial({ color: 0x201030, emissive: 0xff8a2a, emissiveIntensity: 2.4, flatShading: true });
    const g = new THREE.Group(); this.g = g;
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockM); body.scale.set(1.0, 0.82, 1.35); body.position.y = 1.15; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), rockM); head.position.set(0, 1.0, 1.35); head.castShadow = true; g.add(head); this.headM = head;
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.95), rockM); jaw.geometry.translate(0, -0.11, 0.47); jaw.position.set(0, 0.72, 1.25); jaw.castShadow = true; g.add(jaw); this.jawM = jaw;
    for (const s of [-1, 1]) { const e2 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd27a })); e2.position.set(s * 0.3, 1.2, 1.82); g.add(e2); }
    for (let i = 0; i < 7; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(rnd(0.13, 0.24), rnd(0.5, 1.1), 5), cryM);
      const a = i / 7 * 6.283; c.position.set(Math.cos(a) * rnd(0.2, 0.6), 1.85 + rnd(0.15), Math.sin(a) * rnd(0.3, 0.9) - 0.2); c.rotation.set(rnd(-0.5, 0.5), rnd(3), rnd(-0.5, 0.5)); g.add(c);
    }
    this.cry = cryM;
    this.legs = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.75, 6), rockM); l.position.set(sx * 0.72, 0.37, sz * 0.85); l.castShadow = true; g.add(l); this.legs.push({ l, sx, sz, ph: (sx * sz > 0 ? 0 : Math.PI) }); }
    this.root.add(g); this.timer = 1; this.state = 'idle';
  }
  pickState() {
    const rocks = zoo.world.rocks.filter((k) => k.s > 0.35 && !k.taken);
    const w = this.nearestWatcher();
    if (w && Math.random() < 0.4) { this.state = 'approach'; this.target = polar(R.fence + 2.2, angleOf(w.pos)); this.timer = rnd(5, 8); }
    else if (rocks.length && Math.random() < 0.75) { const k = pick(rocks); k.taken = this; this.rock = k; this.state = 'toRock'; this.target = V(k.x, k.z); this.timer = 30; }
    else { this.state = 'wander'; this.target = randomIn(this.enc, 2); this.timer = rnd(5, 9); }
  }
  update(dt, t) {
    this.timer -= dt;
    if (this.state === 'toRock') {
      if (!this.rock || this.rock.s <= 0.35) { this.rock = null; this.pickState(); }
      else { const d = this.steer(dt, 0.85, 1.6); if (d < 2.0) { this.state = 'chew'; this.timer = rnd(7, 11); } }
    } else if (this.state === 'chew') {
      this.speed = damp(this.speed, 0, 6, dt); this.face(V(this.rock.x, this.rock.z), dt, 2);
      this.jawGoal = 0.5 + 0.5 * Math.sin(t * 9);
      const bite = dt * 0.16; this.rock.s -= bite; this.rock.mesh.scale.setScalar(Math.max(0.05, this.rock.s)); this.rock.mesh.position.y = 0.3 * this.rock.s;
      if (this.rock.s <= 0.35) { this.rock.s = 0; this.rock.mesh.visible = false; this.rock.taken = null; this.rock.regrow = 14; this.rock = null; bus.emit('crunch', { by: this }); emote(this, '💥'); this.state = 'idle'; this.timer = 1.5; this.jawGoal = 0; }
    } else if (this.state === 'approach') {
      if (this.timer <= 0) this.pickState();
      else { const w = this.nearestWatcher(); if (w) { this.target = polar(R.fence + 2.2, angleOf(w.pos)); if (this.dist(this.target) < 0.7) { this.face(w.pos, dt, 2); this.jawGoal = 0.45; } } else this.pickState(); }
    } else {
      this.jawGoal = 0;
      if (this.timer <= 0) this.pickState(); else if (this.state === 'wander' && this.target) this.steer(dt, 0.8, 1.5); else this.speed = damp(this.speed, 0, 6, dt);
    }
    this.separate(dt);
    this.jaw = damp(this.jaw, this.jawGoal, 12, dt); this.jawM.rotation.x = this.jaw * 0.75;
    this.root.rotation.set(0, Math.PI / 2 - this.heading * DEG, 0);
    const st = this.speed > 0.05 ? t * (2.5 + this.speed * 3) : 0;
    this.legs.forEach((L) => { L.l.position.y = 0.37 + Math.max(0, Math.sin(st + L.ph)) * 0.22; });
    this.g.position.y = Math.abs(Math.sin(st)) * 0.08 + (this.state === 'chew' ? Math.abs(Math.sin(t * 9)) * 0.03 : 0);
    this.g.rotation.z = this.state === 'chew' ? Math.sin(t * 9) * 0.025 : 0;
    this.cry.emissiveIntensity = 1.8 + Math.sin(t * 2.6) * 0.9 + (this.state === 'chew' ? 1.2 : 0);
  }
}

// ------------------------------------------------------------------ ALIEN 3: Echomim
class Echomim extends Creature {
  constructor(e, x, z) {
    super(e); this.size = 2.4; this.r = 0.8; this.emoteH = 3.6; this.pos.set(x, 0, z); this.hue = 0.5; this.hueGoal = 0.5; this.echo = []; this.mirrorX = null;
    this.base = new THREE.Color(0x6a7cff);
    const skin = new THREE.MeshStandardMaterial({ color: this.base, metalness: 0.85, roughness: 0.22, flatShading: true }); this.skin = skin;
    const g = new THREE.Group(); this.g = g;
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.6, 8), skin); body.position.y = 1.5; body.rotation.x = Math.PI; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), skin); head.position.y = 3.05; head.castShadow = true; g.add(head); this.headM = head;
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff })); eye.position.set(0, 3.08, 0.36); g.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), new THREE.MeshBasicMaterial({ color: 0x120a30 })); pupil.position.set(0, 3.08, 0.55); g.add(pupil); this.pupil = pupil;
    this.arms = [];
    for (const s of [-1, 1]) for (let j = 0; j < 2; j++) {
      const a = new THREE.Group(); a.position.set(s * 0.36, 2.25 - j * 0.55, 0);
      const u = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.9, 6), skin); u.position.y = -0.45; a.add(u);
      const h = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshBasicMaterial({ color: 0xffffff })); h.position.y = -0.95; a.add(h);
      a.rotation.z = s * (0.5 + j * 0.35); g.add(a); this.arms.push({ a, s, j });
    }
    for (let i = 0; i < 5; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 5), skin); t.position.set(Math.cos(i * 1.257) * 0.2, 3.6, Math.sin(i * 1.257) * 0.2); t.rotation.set(Math.sin(i * 1.257) * 0.5, 0, -Math.cos(i * 1.257) * 0.5); g.add(t); }
    this.root.add(g); this.phase = rnd(6); this.timer = 1; this.state = 'idle';
  }
  pickState() {
    const w = this.nearestWatcher();
    if (w) { this.state = 'mirror'; this.target = polar(R.fence + 2.6, angleOf(w.pos)); this.timer = rnd(7, 12); }
    else { this.state = 'wander'; this.target = randomIn(this.enc, 2, R.fence + 2.5, R.back - 3); this.timer = rnd(5, 9); }
  }
  update(dt, t) {
    this.timer -= dt; if (this.timer <= 0) this.pickState();
    const w = this.nearestWatcher();
    if (w) {
      // mirror the visitor: stand opposite them and slide sideways with them
      const wa = angleOf(w.pos); this.target = polar(R.fence + 2.6, wa);
      const lat = angDiff(wa, (this.enc.a0 + this.enc.a1) / 2) * 0.42; this.mirrorGoal = lat;
      if (this.dist(this.target) > 0.5) this.steer(dt, 2.2, 3); else { this.face(w.pos, dt, 5); this.speed = damp(this.speed, 0, 8, dt); }
      if (w.isPlayer) { const rel = Math.atan2(w.right.z, w.right.x) * (w.right.x * Math.cos(wa * DEG) + w.right.z * Math.sin(wa * DEG)) >= 0 ? 1 : -1; this.hueGoal = (0.5 + (w.moving || 0) * 0.4 * rel + 1) % 1; }
      else this.hueGoal = (0.42 + (w.hue || 0) * 0.3) % 1;
      if (w.flash) { this.flashT = 0.5; bus.emit('mimic', { by: this, of: 'camera' }); }
    } else { this.mirrorGoal = null; if (this.state === 'wander' && this.target) this.steer(dt, 1.0, 1.8); else this.speed = damp(this.speed, 0, 6, dt); }
    this.separate(dt);
    this.hue = lerp(this.hue, this.hueGoal, 1 - Math.exp(-2.5 * dt));
    this.skin.color.setHSL(this.hue, 0.75, 0.6);
    this.root.rotation.set(0, Math.PI / 2 - this.heading * DEG, 0);
    this.g.position.y = 0.25 + Math.sin(t * 1.6 + this.phase) * 0.14;
    this.g.rotation.z = Math.sin(t * 1.1 + this.phase) * 0.05;
    this.flashT = Math.max(0, (this.flashT || 0) - dt);
    this.skin.emissive.setRGB(this.flashT * 1.6, this.flashT * 1.6, this.flashT * 1.6);
    this.arms.forEach((A) => { const sw = w ? Math.sin(t * 5 + A.j * 1.3) * 0.5 + (A.j ? -0.9 : -0.3) : Math.sin(t * 1.4 + A.j + this.phase) * 0.25; A.a.rotation.z = A.s * (0.5 + A.j * 0.35 + sw * 0.5); A.a.rotation.x = w ? -0.9 + Math.sin(t * 5 + A.j * 1.3) * 0.4 : 0; });
    this.pupil.position.x = clamp((w ? angDiff(angleOf(w.pos), angleOf(this.pos)) : 0) * -0.02, -0.1, 0.1);
    // echo: replay sounds heard a moment ago
    for (const e of this.echo) { e.t -= dt; if (e.t <= 0) { emote(this, '🔊', 1.6); bus.emit('echo', { by: this, src: e.src }); e.done = true; } }
    this.echo = this.echo.filter((e) => !e.done);
  }
  hear(src) { if (this.echo.length < 3) this.echo.push({ t: 1.0, src }); }
}

// ------------------------------------------------------------------ ALIEN 4: Gulp
class Gulp extends Creature {
  constructor(e, x, z) {
    super(e); this.size = 2.6; this.r = 2.0; this.emoteH = 4.6; this.pos.set(x, 0, z); this.mouth = 0.15; this.mouthGoal = 0.15; this.hopT = 0; this.squash = 1; this.swallow = 0;
    const skin = new THREE.MeshStandardMaterial({ color: 0x8d4bd0, roughness: 0.55, flatShading: true });
    const belly = new THREE.MeshStandardMaterial({ color: 0xf0b6ff, roughness: 0.7, flatShading: true });
    const g = new THREE.Group(); this.g = g;
    const up = new THREE.Group(); this.up = up; up.position.y = 1.75;
    const top = new THREE.Mesh(new THREE.SphereGeometry(2.0, 14, 8, 0, 6.3, 0, Math.PI / 2), skin); top.castShadow = true; up.add(top);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.16, 6, 20), belly); up.add(lip);
    for (const s of [-1, 1]) { const e2 = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffffff })); e2.position.set(s * 0.75, 1.2, 1.45); up.add(e2); const pu = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1a0a2a })); pu.position.set(s * 0.78, 1.25, 1.67); up.add(pu); }
    for (const s of [-1, 1]) { const a = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.9, 6), skin); a.position.set(s * 1.1, 2.0, 0); a.rotation.z = -s * 0.5; up.add(a); }
    const lo = new THREE.Group(); this.lo = lo; lo.position.y = 1.75;
    const bot = new THREE.Mesh(new THREE.SphereGeometry(2.0, 14, 8, 0, 6.3, Math.PI / 2, Math.PI / 2), belly); bot.castShadow = true; lo.add(bot);
    const lip2 = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.16, 6, 20), belly); lo.add(lip2);
    const gut = new THREE.Mesh(new THREE.CircleGeometry(1.9, 18), new THREE.MeshBasicMaterial({ color: 0x2a0a3a })); gut.rotation.x = -Math.PI / 2; gut.position.y = -0.02; lo.add(gut);
    for (let i = 0; i < 9; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 5), new THREE.MeshStandardMaterial({ color: 0xfff8e0, flatShading: true })); const a = i / 9 * 6.283; t.position.set(Math.cos(a) * 1.7, 0.1, Math.sin(a) * 1.7); up.add(t); }
    const uv = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8, 0, 6.3, 0, 1.5), new THREE.MeshStandardMaterial({ color: 0xff5a8a, roughness: 0.5 })); uv.position.y = -0.6; lo.add(uv); this.uvula = uv;
    g.add(up, lo);
    this.legs = [];
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.0, 7), skin); l.position.set(sx * 1.1, 0.5, sz * 1.0); l.castShadow = true; g.add(l); this.legs.push({ l, sx, sz, ph: sx * sz > 0 ? 0 : Math.PI }); }
    this.root.add(g); this.timer = 1; this.state = 'idle'; this.belly = belly;
  }
  pickState() {
    const w = this.nearestWatcher(), r = Math.random();
    const food = zoo.foods.find((f) => f.enc === this.enc.id && f.landed && !f.taken);
    const cone = zoo.world.cones.find((c) => !c.eaten);
    if (food) { food.taken = this; this.food = food; this.state = 'toFood'; this.target = V(food.p1.x, food.p1.z); this.timer = 12; }
    else if (cone && r < 0.5) { cone.eaten = true; this.cone = cone; this.state = 'toFood'; this.target = V(cone.x, cone.z); this.timer = 12; }
    else if (w && r < 0.85) { this.state = 'beg'; this.target = polar(R.fence + 2.9, angleOf(w.pos)); this.timer = rnd(5, 8); }
    else { this.state = 'wander'; this.target = randomIn(this.enc, 2.6, R.fence + 3, R.back - 4); this.timer = rnd(4, 7); }
  }
  update(dt, t) {
    this.timer -= dt; this.mouthGoal = 0.15;
    if (this.state === 'toFood') {
      const tgt = this.food ? this.food.p1 : this.cone; if (!tgt) { this.pickState(); }
      else { const d = this.steer(dt, 2.3, 2.4); if (d < 2.6) { this.state = 'swallow'; this.timer = 1.6; } }
    } else if (this.state === 'swallow') {
      this.speed = damp(this.speed, 0, 8, dt); this.mouthGoal = 1;
      if (this.timer < 0.8) { if (this.food) { this.food.mesh.visible = false; this.food.dead = true; this.food = null; } else if (this.cone) { this.cone.mesh.visible = false; this.cone = null; } this.state = 'gulp'; this.timer = 1.3; this.squash = 1.25; bus.emit('gulp', { by: this }); emote(this, '😋'); }
    } else if (this.state === 'gulp') {
      this.mouthGoal = 0; this.squash = damp(this.squash, 1, 6, dt);
      if (this.timer <= 0) { this.pickState(); if (Math.random() < 0.6) bus.emit('burp', { by: this }); }
    } else if (this.state === 'beg') {
      if (this.timer <= 0) this.pickState();
      else { const w = this.nearestWatcher(); if (w) { this.target = polar(R.fence + 2.9, angleOf(w.pos)); if (this.dist(this.target) < 0.8) { this.face(w.pos, dt, 3); this.mouthGoal = 0.75 + 0.2 * Math.sin(t * 4); } } else this.pickState(); }
    } else {
      if (this.timer <= 0) this.pickState(); else if (this.target) this.steer(dt, 1.5, 2.0);
    }
    this.separate(dt);
    this.mouth = damp(this.mouth, this.mouthGoal, 7, dt);
    this.up.rotation.x = -this.mouth * 1.15; this.lo.rotation.x = this.mouth * 0.25;
    this.up.position.y = 1.75 + this.mouth * 0.5; this.lo.position.y = 1.75 - this.mouth * 0.35;
    this.uvula.scale.y = 1 + this.mouth * 0.8; this.uvula.position.z = this.mouth * 0.9;
    this.root.rotation.set(0, Math.PI / 2 - this.heading * DEG, 0);
    const st = this.speed > 0.05 ? t * (4 + this.speed * 1.6) : 0;
    this.legs.forEach((L) => { L.l.position.y = 0.5 + Math.max(0, Math.sin(st + L.ph)) * 0.35; });
    const hop = this.speed > 0.05 ? Math.abs(Math.sin(st * 0.5)) * 0.4 : 0;
    this.g.position.y = hop + this.mouth * 0.1;
    this.g.scale.set(1 / Math.sqrt(this.squash), this.squash, 1 / Math.sqrt(this.squash));
    this.g.rotation.z = Math.sin(st) * 0.05;
  }
}

// ------------------------------------------------------------------ ALIEN 5: Peekaboo
class Peekaboo extends Creature {
  constructor(e, x, z) {
    super(e); this.size = 3.0; this.r = 0.6; this.emoteH = 4.2; this.pos.set(x, 0, z); this.seen = 0; this.vis = 0.12; this.steps = [];
    this.skin = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.12, roughness: 0.3, metalness: 0.1, emissive: 0x88aaff, emissiveIntensity: 0.4, depthWrite: false });
    const g = new THREE.Group(); this.g = g;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 2.2, 8), this.skin); torso.position.y = 1.9; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), this.skin); head.scale.set(1, 1.25, 1); head.position.y = 3.35; g.add(head);
    this.eyes = [];
    for (const s of [-1, 1]) { const ey = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); ey.position.set(s * 0.13, 3.42, 0.3); g.add(ey); this.eyes.push(ey); }
    this.arms = []; this.legs = [];
    for (const s of [-1, 1]) {
      const a = new THREE.Group(); a.position.set(s * 0.24, 2.85, 0); const am = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.03, 2.2, 6), this.skin); am.position.y = -1.1; a.add(am); g.add(a); this.arms.push({ a, s });
      const l = new THREE.Group(); l.position.set(s * 0.14, 0.9, 0); const lm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.9, 6), this.skin); lm.position.y = -0.45; l.add(lm); g.add(l); this.legs.push({ l, s });
    }
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 8), this.skin); hat.position.y = 3.95; g.add(hat);
    this.root.add(g);
    this.footGeo = new THREE.CircleGeometry(0.13, 10); this.footGeo.rotateX(-Math.PI / 2);
    this.footMat = new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.6, depthWrite: false });
    this.target = randomIn(this.enc, 2, R.fence + 2.2, R.back - 3); this.timer = 5; this.stride = 0; this.cover = 0; this.think = rnd(4, 8);
  }
  observed() {
    const to = V(this.pos.x - zoo.cam.x, this.pos.z - zoo.cam.z); const d = to.length(); to.multiplyScalar(1 / d);
    const facing = to.x * zoo.camDir.x + to.z * zoo.camDir.z > 0.955 && d < 60;
    if (facing) return true;
    for (const w of zoo.watchers) if (w.enc === this.enc.id && !w.isPlayer && w.lookAt && Math.hypot(w.lookAt.x - this.pos.x, w.lookAt.z - this.pos.z) < 0.5 && this.dist(w.pos) < 16) return true;
    return false;
  }
  update(dt, t) {
    const obs = this.observed();
    this.seen = damp(this.seen, obs ? 1 : 0, obs ? 9 : 3, dt);
    this.vis = lerp(0.12, 0.95, this.seen); this.skin.opacity = this.vis; this.skin.emissiveIntensity = 0.25 + this.seen * 0.9;
    this.eyes.forEach((e) => { e.scale.setScalar(0.6 + this.seen * 1.6); });
    const w = this.nearestWatcher();
    if (obs) {
      this.speed = 0;
      if (w && this.dist(w.pos) < 9 && !this.caught) { this.caught = true; emote(this, '😳', 1.8); bus.emit('peek', { by: this }); }
    } else {
      this.caught = false; this.timer -= dt; this.think -= dt;
      if (w && this.think <= 0) { // sneak up behind the visitor when they turn away
        const a = angleOf(w.pos); this.target = polar(R.fence + 1.5, clamp(a + rnd(-3, 3), this.enc.a0 + 2.5, this.enc.a1 - 2.5)); this.timer = 6; this.think = rnd(5, 9);
      } else if (this.timer <= 0 || this.dist(this.target) < 0.5) { this.target = randomIn(this.enc, 2, R.fence + 2.2, R.back - 3); this.timer = rnd(4, 8); }
      const before = this.speed; this.steer(dt, 3.4, 5);
      const st = this.speed * dt; this.stride += st; this.g.position.y = Math.abs(Math.sin(this.stride * 2.6)) * 0.08;
      this.legs.forEach((L) => { L.l.rotation.x = Math.sin(this.stride * 2.6 + (L.s > 0 ? 0 : Math.PI)) * 0.8 * clamp(this.speed, 0, 1); });
      this.arms.forEach((A) => { A.a.rotation.x = Math.sin(this.stride * 2.6 + (A.s > 0 ? Math.PI : 0)) * 0.6; A.a.rotation.z = A.s * (0.25 + this.seen * 0.9); });
      if (this.speed > 0.3 && Math.floor(this.stride / 0.55) !== Math.floor((this.stride - st) / 0.55)) {
        const side = (Math.floor(this.stride / 0.55) % 2 ? 1 : -1) * 0.16;
        const f = new THREE.Mesh(this.footGeo, this.footMat.clone()); const hx = this.heading * DEG;
        f.position.set(this.pos.x + Math.cos(hx) * 0.25 - Math.sin(hx) * side, 0.035, this.pos.z + Math.sin(hx) * 0.25 + Math.cos(hx) * side); f.rotation.y = Math.PI / 2 - hx;
        scene0().add(f); this.steps.push({ m: f, life: 5 });
      }
      if (before < 0.3 && this.speed >= 0.3) bus.emit('step', { by: this });
    }
    if (obs) { this.arms.forEach((A) => { A.a.rotation.z = A.s * 1.1; A.a.rotation.x = 0; }); this.legs.forEach((L) => { L.l.rotation.x = 0; }); this.g.position.y = 0; }
    for (const s of this.steps) { s.life -= dt; s.m.material.opacity = clamp(s.life / 5, 0, 1) * 0.6; }
    if (this.steps.length && this.steps[0].life <= 0) { scene0().remove(this.steps[0].m); this.steps.shift(); }
    this.separate(dt);
    this.root.rotation.set(0, Math.PI / 2 - this.heading * DEG, 0);
  }
}

export const ALIEN_TYPES = { glim: Glimmerwing, crag: Cragchew, mim: Echomim, gulp: Gulp, peek: Peekaboo };

// ------------------------------------------------------------------ population
export function populate(scene, world) {
  setScene(scene); zoo.world = world;
  const add = (c) => { scene.add(c.root); zoo.creatures.push(c); return c; };
  const place = (id, species, n, size = 1) => { const e = enc(id); const out = []; for (let i = 0; i < n; i++) { const p = randomIn(e, 2.2); out.push(add(new Animal(e, species, p.x, p.z, size * rnd(0.93, 1.07)))); } return out; };
  const herd = place('savanna', 'giraffe', 2); const zeb = place('savanna', 'zebra', 3); place('savanna', 'gazelle', 3);
  herd[0].state = 'eat'; herd[0].target = randomIn(enc('savanna'), 2);
  const ele = place('elephants', 'elephant', 2); const calf = place('elephants', 'elephant', 1, 0.5)[0]; calf.mom = ele[0]; calf.tame = 1.2;
  place('penguins', 'penguin', 7);
  const gor = place('primates', 'gorilla', 2); place('primates', 'chimp', 3);
  const croc = place('swamp', 'crocodile', 2); place('swamp', 'turtle', 2); const ducks = place('swamp', 'duck', 3); place('swamp', 'flamingo', 3);
  for (const d of ducks) d.tame = 1.3;
  for (const id of ['glim', 'crag', 'mim', 'gulp', 'peek']) { const e = enc(id); const n = id === 'glim' ? 5 : id === 'peek' ? 2 : 1; for (let i = 0; i < n; i++) { const p = randomIn(e, 2.6, R.fence + 3, R.back - 4); add(new ALIEN_TYPES[id](e, p.x, p.z)); } }

  const mims = zoo.creatures.filter((c) => c instanceof Echomim), glims = zoo.creatures.filter((c) => c instanceof Glimmerwing);
  const alerts = (id, src, radius = 12) => zoo.creatures.filter((c) => c.enc.id === id && c !== src && c.dist(src.pos) < radius);

  // ---- reactions between neighbours
  bus.on_('toss', ({ enc: id }) => {
    alerts(id, { pos: polar(0, 0) }, 99).forEach((c) => { if (c.startle) c.startle(polar(R.fence + 1, angleOf(c.pos)), 0.5); c.alert = 1; });
    zoo.creatures.filter((c) => c.enc.id === id && c.pickState).forEach((c) => { c.state = 'eat'; c.target = null; c.timer = 0.01; });
  });
  bus.on_('trumpet', ({ by }) => { alerts('elephants', by, 14).forEach((c) => { c.alert = 1; if (c === calf) emote(c, '❤️'); else emote(c, '🎺'); }); alerts('savanna', by, 40).forEach((c) => { c.alert = 1; }); });
  bus.on_('chest', ({ by }) => { alerts('primates', by, 14).forEach((c) => { c.alert = 1; if (c.species === 'chimp') { c.state = 'special'; c.timer = 2.5; emote(c, '🙌'); } }); mims.forEach((m) => m.hear('chest')); });
  bus.on_('neigh', ({ by }) => { alerts('savanna', by, 12).forEach((c) => { c.alert = 0.8; if (c.species === 'gazelle' && Math.random() < 0.5) { c.state = 'flee'; c.timer = 0.01; c.target = null; } }); });
  bus.on_('honk', ({ by }) => { alerts('penguins', by, 6).forEach((c) => { c.alert = 0.8; if (Math.random() < 0.3) emote(c, '🐟'); }); mims.forEach((m) => m.hear('honk')); });
  bus.on_('quack', ({ by }) => { alerts('swamp', by, 4).forEach((c) => { if (c.species === 'duck') { c.alert = 0.6; } }); croc.forEach((k) => { if (k.dist(by.pos) < 9 && k.state !== 'lunge') { k.state = 'lunge'; k.target = V(by.pos.x, by.pos.z); k.timer = 5; emote(k, '😈'); } }); });
  bus.on_('hoot', ({ by }) => { alerts('primates', by, 10).forEach((c) => { c.alert = 0.7; }); });
  bus.on_('munch', ({ by }) => { alerts(by.enc.id, by, 7).forEach((c) => { if (c.species === 'gazelle' && c.state === 'idle' && Math.random() < 0.25) { c.target = V(by.pos.x + rnd(-1.5, 1.5), by.pos.z + rnd(-1.5, 1.5)); c.state = 'eat'; c.timer = 6; } }); });
  bus.on_('crunch', ({ by }) => { alerts('crag', by, 99).forEach((c) => emote(c, '🪨')); });
  bus.on_('gulp', ({ by }) => { alerts('gulp', by, 99).forEach((c) => emote(c, '😮')); mims.forEach((m) => m.hear('gulp')); });
  bus.on_('mimic', ({ by }) => { alerts('mim', by, 99).forEach((c) => emote(c, '📸')); });
  bus.on_('peek', ({ by }) => { alerts('peek', by, 99).forEach((c) => emote(c, '👀')); });
  bus.on_('echo', () => {});
  bus.on_('burp', () => {});
  bus.on_('step', () => {});
  bus.on_('wave', ({ enc: id, pos }) => { zoo.creatures.filter((c) => c.enc.id === id && c.dist(pos) < 9).forEach((c) => { c.alert = 0.6; if (Math.random() < 0.3) emote(c, '👋'); }); });
  bus.on_('photo', ({ enc: id, pos }) => { zoo.creatures.filter((c) => c.enc.id === id && c.dist(pos) < 12).forEach((c) => { c.alert = 1; c.flashT = 0.35; }); });

  // ---- species specials
  zoo.creatures.forEach((c) => {
    if (c.species === 'elephant') c.callT = rnd(6, 14);
    if (c.species === 'penguin') c.callT = rnd(2, 7);
    if (c.species === 'gorilla') c.callT = rnd(7, 14);
    if (c.species === 'zebra') c.callT = rnd(6, 14);
    if (c.species === 'duck') c.callT = rnd(3, 8);
    if (c.species === 'chimp') c.callT = rnd(4, 9);
    if (c.species === 'crocodile') c.callT = rnd(8, 16);
  });
  zoo.specials = (dt) => {
    for (const c of zoo.creatures) {
      if (!c.callT) continue; c.callT -= dt; if (c.callT > 0) continue;
      if (c.species === 'elephant') { c.callT = rnd(12, 22); c.rearGoal = 0.35; bus.emit('trumpet', { by: c }); emote(c, '🎺'); c.spray = 2.5; }
      else if (c.species === 'penguin') { c.callT = rnd(4, 10); bus.emit('honk', { by: c }); if (Math.random() < 0.35) emote(c, '🐧'); }
      else if (c.species === 'gorilla') { c.callT = rnd(12, 22); c.rearGoal = 1; c.state = 'special'; c.timer = 2.6; bus.emit('chest', { by: c }); emote(c, '💪'); }
      else if (c.species === 'zebra') { c.callT = rnd(10, 20); bus.emit('neigh', { by: c }); emote(c, '🐎'); }
      else if (c.species === 'duck') { c.callT = rnd(4, 9); bus.emit('quack', { by: c }); emote(c, '🦆'); }
      else if (c.species === 'chimp') { c.callT = rnd(5, 11); bus.emit('hoot', { by: c }); c.state = 'special'; c.timer = 1.6; emote(c, '🍌'); }
      else if (c.species === 'crocodile') { c.callT = rnd(14, 24); bus.emit('hiss', { by: c }); }
    }
  };
}

// ------------------------------------------------------------------ main update
export function updateLife(dt, t) {
  zoo.time = t;
  for (const k of zoo.world.rocks) if (k.s <= 0) { k.regrow -= dt; if (k.regrow <= 0) { k.s = 1; k.mesh.visible = true; k.mesh.scale.setScalar(1); k.mesh.position.y = 0.3; k.taken = null; } }
  for (const f of zoo.foods) {
    if (f.dead) continue;
    f.t += dt;
    if (!f.landed) { const u = clamp(f.t / f.dur, 0, 1); f.mesh.position.lerpVectors(f.p0, f.p1, u); f.mesh.position.y = lerp(f.p0.y, 0.15, u) + Math.sin(u * Math.PI) * 2.2; if (u >= 1) { f.landed = true; f.mesh.position.y = 0.15; bus.emit('land', { enc: f.enc, pos: f.p1 }); } }
    else { f.life -= dt; f.mesh.rotation.y += dt * 2; if (f.life <= 0) f.dead = true; }
  }
  for (const f of zoo.foods) if (f.dead) scene0().remove(f.mesh);
  zoo.foods = zoo.foods.filter((f) => !f.dead);
  zoo.specials(dt);
  for (const c of zoo.creatures) c.update(dt, t);
  updateEmotes(dt);
}
