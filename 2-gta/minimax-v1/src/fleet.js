// Vehicle manager: steps every car, handles burning wrecks and explosions, plus the driving helpers shared by all AI drivers.
import * as THREE from 'three';
import { Car, cars } from './vehicle.js';
import { bus, clamp, lerp, angDiff } from './util.js';

const _l = { x: 0, z: 0 };
const _char = new Map();

/** Pure-pursuit steering towards a point.  Returns the signed angle between heading and target. */
export function steerTo(car, tx, tz, gain = 1) {
  const dx = tx - car.x, dz = tz - car.z;
  const d = Math.hypot(dx, dz) || 1;
  const a = angDiff(car.yaw, Math.atan2(dx, dz));
  const wb = Math.max(1.7, car.len * 0.6);
  const delta = Math.atan((2 * Math.sin(a) / Math.max(d, 3.5)) * wb) * gain;
  const maxSteer = lerp(0.6, 0.15, clamp(Math.abs(car.speed) / 32, 0, 1));
  car.steerIn = clamp(delta / maxSteer, -1, 1);
  return a;
}

/** Gas / brake towards a target speed. */
export function driveSpeed(car, v) {
  const err = v - car.speed;
  if (v <= 0.2 && car.speed < 0.7) { car.gas = 0; car.brake = 1; car.handbrake = 0; }
  else if (err > 0) { car.gas = clamp(err * 0.45, 0.12, 0.8); car.brake = 0; car.handbrake = 0; }
  else if (err < -0.4) { car.gas = 0; car.brake = clamp(-err * 0.3, 0, 1); car.handbrake = 0; }
  else { car.gas = 0.12; car.brake = 0; car.handbrake = 0; }
}

export const scan = { gap: 0, v: 0, obj: null, ped: false };

/**
 * Nearest thing in the corridor ahead of a car (other vehicles, pedestrians, the player on foot).
 * Result in `scan`; returns true when something was found.
 */
export function scanAhead(car, ignore, maxD, lateral, others, peds, player) {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const front = car.vis.hz;
  let best = Infinity;
  scan.obj = null; scan.ped = false;
  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    if (o === car || o === ignore || o.sunk || o.inWater) continue;
    const dx = o.x - car.x, dz = o.z - car.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 0 || ahead > maxD + 7) continue;
    const lat = Math.abs(dx * fz - dz * fx);
    if (lat > lateral + o.r) continue;
    const rel = o.yaw - car.yaw;
    const ext = Math.abs(Math.sin(rel)) * o.vis.hx + Math.abs(Math.cos(rel)) * o.vis.hz;
    const gap = ahead - front - ext;
    if (gap < best) { best = gap; scan.obj = o; scan.v = o.vx * fx + o.vz * fz; scan.ped = false; }
  }
  const test = (p) => {
    const dx = p.x - car.x, dz = p.z - car.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 0 || ahead > maxD + 3) return;
    const lat = Math.abs(dx * fz - dz * fx);
    if (lat > lateral + 0.35) return;
    const gap = ahead - front - 0.35;
    if (gap < best) { best = gap; scan.obj = p; scan.v = 0; scan.ped = true; }
  };
  if (peds) for (let i = 0; i < peds.length; i++) { const p = peds[i]; if (p.alive && !p.ghost) test(p); }
  if (player && !player.car && player.alive) test(player);
  scan.gap = best;
  return best < Infinity;
}

export class Fleet {
  constructor(game) {
    this.g = game;
    this.list = cars;
    bus.on('wrecked', (e) => {
      const c = e.car;
      if (c.inWater || c.wreck) return;
      c.burnT = 3.2 + Math.random() * 1.8;
      c.burn = 1;
      if (c.isPlayer) this.g.hud.toast('<b>ENGINE DEAD</b> · get out before it blows!');
    });
  }

  add(name, o = {}) {
    const car = new Car(name, o);
    const w = this.g.world;
    car.y = w.heightAt(car.x, car.z);
    car.onGroundY = car.y;
    if (car.y < -1.2) { car.inWater = true; car.sunk = true; }
    this.g.gfx.scene.add(car.group);
    car.syncVisual();
    return car;
  }

  remove(car) {
    if (car.parkSpot) { car.parkSpot.taken = null; car.parkSpot = null; }
    car.dispose();
  }

  /** Burnt-out look. */
  char(car) {
    const old = car.vis.body.material;
    let m = _char.get(old.map);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: old.map, vertexColors: true, color: 0x1b1b1b, roughness: 1, metalness: 0.15 });
      _char.set(old.map, m);
    }
    car.vis.body.material = m;
    for (const w of car.vis.wheels) w.mesh.material = m;
  }

  explode(car) {
    const g = this.g;
    car.wreck = true;
    car.burn = 0;
    car.dead = true;
    car.hp = 0;
    car.vy = 5.5;
    car.grounded = false;
    car.siren = false;
    this.char(car);
    g.fx.explosion(car.x, car.y, car.z);
    g.audio.explosion(car.x, car.z);
    const dp = Math.hypot(car.x - g.player.x, car.z - g.player.z);
    g.gfx.addShake(clamp(1.3 - dp / 45, 0, 1));
    if (g.gfx.camera.position.distanceTo(car.group.position) < 60) g.hud.flash('#ffb060', clamp(0.5 - dp / 120, 0, 0.5));

    // who is to blame: the last car that hit it (the player's) within the last few seconds
    const culprit = car.isPlayer || (car.lastHitBy && car.lastHitBy.isPlayer && car.age - car.lastHitT < 5) ? g.player : null;
    if (car.isPlayer) g.player.onCarExploded();
    if (car.driver) { car.driver = null; car.occupied = false; }
    car.isPlayer = false;
    car.occupied = false;

    const R = 10;
    for (const o of cars) {
      if (o === car || o.sunk || o.inWater) continue;
      const dx = o.x - car.x, dz = o.z - car.z;
      const d = Math.hypot(dx, dz);
      if (d > R) continue;
      const k = 1 - d / R;
      o.asleep = false;
      o.damage(70 * k, culprit && culprit.car ? culprit.car : null);
      o.vx += (dx / (d || 1)) * 7 * k; o.vz += (dz / (d || 1)) * 7 * k;
      o.vy = Math.max(o.vy, 3 * k); o.grounded = false;
    }
    g.peds.blast(car.x, car.z, 9, culprit);
    g.police.blast(car.x, car.z, 9, culprit);
    if (culprit && !culprit.car) {
      const d = Math.hypot(culprit.x - car.x, culprit.z - car.z);
      if (d < 9) g.player.damage(120 * (1 - d / 9), 'explosion');
    }
    if (culprit) g.police.crime('property', car.x, car.z, 12);
    g.stats.explosions++;
  }

  update(dt) {
    const g = this.g, world = g.world, props = g.P;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c) continue;
      if (!Number.isFinite(c.x + c.z + c.y + c.vx + c.vz + c.yaw + c.speed)) { if (!this._nan) { this._nan = 1; console.error('[car NaN]', c.name, c.x, c.z, c.y, c.vx, c.vz, c.yaw, c.speed, c.isPlayer, c.dead, c.wreck, c.inWater, c.grounded); } }
      c.age += dt;
      if (c.asleep) continue;
      if (c.inWater) {
        if (!c.sunk) {
          c.step(dt, world, props);
          if (c.sinkT > 7) {
            c.sunk = true;
            c.occupied = false;
            c.isPlayer = false;
            if (c.driver) { c.driver = null; }
            if (!c.noDelete) { this.remove(c); i--; }
          }
        }
        continue;
      }
      c.step(dt, world, props);
      if (c.dead && !c.wreck) {
        if (c.burn > 0) {
          c.burnT -= dt;
          if (c.burnT <= 0) this.explode(c);
        }
      }
      if (!c.occupied && !c.isPlayer && c.still > 1.2 && c.grounded && !c.dead) c.asleep = true;
    }
    Car.resolvePairs();
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.asleep && !c.sunk) c.animate(dt, world);
    }
  }

  /** Closest car to a point within maxD (optionally filtered). */
  nearest(x, z, maxD, filter = null) {
    let best = null, bd = maxD;
    for (const c of cars) {
      if (c.sunk || c.inWater) continue;
      if (filter && !filter(c)) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
}

export { _l };
