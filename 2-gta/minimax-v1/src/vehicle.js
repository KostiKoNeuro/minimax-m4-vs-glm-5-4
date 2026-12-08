// Arcade vehicle physics shared by every car in the city (player, traffic, police, mission cars).
//
// The model is deliberately simple and stable:
//   * the car is a rigid body with planar position (x, z), heading `yaw`, velocity (vx, vz), height y and vertical
//     speed vy, so it can drive off ramps, bridges and piers;
//   * a "bicycle" model: yaw rate follows steering, limited by tyre grip, so the car slides when asked to turn
//     harder than the tyres allow;
//   * collision: three circles along the body against static boxes/circles (walls, buildings, props) and against
//     other cars, resolved with impulses that also spin the car.
//
// Conventions: forward = (sin yaw, cos yaw), left = (cos yaw, -sin yaw); +yaw rate = left turn; car model: front +Z, left +X.
import * as THREE from 'three';
import * as A from './assets.js';
import { CAR_SPECS, CAR_COLORS, WATER_Y } from './config.js';
import { clamp, damp, wrapPi, mulberry32, bus, lerp } from './util.js';
import { carPaint } from './materials.js';
import { SURF } from './world.js';

const SCALE = A.KIT_SCALE.cars;
const _tmp = [];
const rnd = mulberry32(977);
let uid = 0;

export const cars = [];           // every live vehicle

function makeVisual(name, spec, hex) {
  const m = A.carModel(name);
  const g = new THREE.Group();
  const mat = carPaint(spec, hex);
  const body = new THREE.Mesh(m.body, mat);
  body.castShadow = true;
  g.add(body);
  const wheels = m.wheels.map((w) => {
    const pivot = new THREE.Group();
    pivot.position.set(w.pos[0] * SCALE, w.pos[1] * SCALE, w.pos[2] * SCALE);
    const mesh = new THREE.Mesh(w.geometry, mat);
    pivot.add(mesh);
    g.add(pivot);
    return { pivot, mesh, front: w.front, radius: w.radius * SCALE };
  });
  g.scale.setScalar(SCALE);
  const hx = ((m.bbox.max[0] - m.bbox.min[0]) / 2) * SCALE, hz = ((m.bbox.max[2] - m.bbox.min[2]) / 2) * SCALE;
  const zc = ((m.bbox.max[2] + m.bbox.min[2]) / 2) * SCALE;
  return { group: g, body, wheels, hx, hz, zc, height: m.bbox.max[1] * SCALE };
}

export class Car {
  /**
   * @param {string} name key of CAR_SPECS
   * @param {object} o { x, z, yaw, color, hp, locked, noDelete, mission }
   */
  constructor(name, o = {}) {
    const spec = CAR_SPECS[name];
    if (!spec) throw new Error('unknown car ' + name);
    this.id = ++uid;
    this.name = name;
    this.spec = spec;
    this.color = o.color || (spec.paint ? CAR_COLORS[(rnd() * CAR_COLORS.length) | 0] : null);
    this.vis = makeVisual(spec.model, spec, this.color);
    this.group = this.vis.group;
    this.group.name = 'car:' + name;
    this.x = o.x ?? 0; this.z = o.z ?? 0; this.yaw = o.yaw ?? 0;
    this.y = 0; this.vy = 0;
    this.vx = 0; this.vz = 0;
    this.yawRate = 0;
    this.steer = 0;               // smoothed steering angle (radians)
    this.gas = 0;                 // -1..1
    this.brake = 0;               // 0..1
    this.handbrake = 0;           // 0..1
    this.steerIn = 0;             // -1..1 (+ = left)
    this.grounded = true;
    this.airTime = 0;
    this.speed = 0;               // signed forward speed
    this.hp = o.hp ?? spec.hp;
    this.maxHp = this.hp;
    this.dead = false;            // engine dead
    this.wreck = false;           // burnt-out husk
    this.inWater = false;
    this.sunk = false;
    this.sinkT = 0;
    this.slip = 0;                // 0..1 tyre slide amount (skid marks / sound)
    this.wheelSpin = 0;
    this.roll = 0; this.pitch = 0;
    this.asleep = true;           // parked and untouched: no physics
    this.locked = !!o.locked;     // doors locked
    this.noDelete = !!o.noDelete;
    this.mission = !!o.mission;
    this.isPlayer = false;
    this.driver = null;           // controller object (traffic / police / null)
    this.occupied = false;
    this.lastHitBy = null;
    this.lastHitT = -99;
    this.onGroundY = 0;
    this.r = this.vis.hx + 0.04;
    this.L = Math.max(0, this.vis.hz - this.r * 0.78);
    this.len = this.vis.hz * 2;
    this.wid = this.vis.hx * 2;
    this.mass = spec.mass;
    this.grip = 1;
    this.siren = false;
    this.sirenPhase = rnd() * 6;
    this.burn = 0;                // seconds on fire before exploding
    this.age = 0;
    this.damageAcc = 0;
    this.horn = 0;
    this.honkT = 0;
    this.syncVisual();
    cars.push(this);
  }

  setColor(hex) {
    this.color = hex;
    const mat = carPaint(this.spec, hex);
    this.vis.body.material = mat;
    for (const w of this.vis.wheels) w.mesh.material = mat;
  }

  get fwdX() { return Math.sin(this.yaw); }
  get fwdZ() { return Math.cos(this.yaw); }

  /** World position of a point given in car space (lx: left+, lz: forward+). */
  local(lx, lz, out = {}) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.x = this.x + lx * c + lz * s;
    out.z = this.z - lx * s + lz * c;
    return out;
  }

  /** World -> car space. */
  toLocal(x, z, out = {}) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const dx = x - this.x, dz = z - this.z;
    out.x = dx * c - dz * s;
    out.z = dx * s + dz * c;
    return out;
  }

  // ------------------------------------------------------------------ physics
  step(dt, world, props) {
    if (this.sunk) return;
    this.age += dt;
    const spec = this.spec;
    let sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let vf = this.vx * sy + this.vz * cy;         // forward speed
    let vl = this.vx * cy - this.vz * sy;         // leftward speed

    if (this.inWater) {
      // sinking: strong drag, slow descent
      const f = Math.exp(-2.2 * dt);
      this.vx *= f; this.vz *= f;
      this.x += this.vx * dt; this.z += this.vz * dt;
      this.y = Math.max(world.heightAt(this.x, this.z) - 0.4, this.y - 1.4 * dt);
      this.pitch = damp(this.pitch, 0.25, 1, dt);
      this.roll = damp(this.roll, 0.2, 1, dt);
      this.sinkT += dt;
      this.speed = 0;
      return;
    }

    const maxSteer = lerp(0.6, 0.15, clamp(Math.abs(vf) / 32, 0, 1));
    this.steer = damp(this.steer, this.steerIn * maxSteer, 8, dt);

    if (this.grounded) {
      const surf = world.surfaceAt(this.x, this.z);
      const loose = surf === SURF.grass || surf === SURF.sand;
      this.grip = damp(this.grip, loose ? 0.72 : 1, 6, dt);
      const vmax = spec.vmax * (this.dead ? 0.22 : 1);
      let acc = 0;
      if (!this.dead) {
        if (this.gas > 0) acc += spec.accel * this.gas * (1 - clamp(vf / vmax, 0, 1) ** 2);
        if (this.gas < 0) {
          if (vf > 1.2) acc += spec.accel * this.gas * 2.2;          // braking while rolling forward
          else acc += spec.accel * 0.6 * this.gas * (1 - clamp(-vf / (vmax * 0.32), 0, 1) ** 2);   // reverse
        }
      }
      if (this.brake > 0) acc -= Math.sign(vf) * 24 * this.brake * clamp(Math.abs(vf) / 1.5, 0, 1);
      if (this.handbrake > 0) acc -= Math.sign(vf) * 7 * this.handbrake * clamp(Math.abs(vf) / 1.5, 0, 1);
      acc -= vf * 0.045 + Math.sign(vf) * 0.4 * clamp(Math.abs(vf), 0, 1);
      vf += acc * dt;
      if (this.brake > 0.5 && Math.abs(vf) < 0.25) vf = 0;

      // steering: yaw rate from the bicycle model, limited by grip
      const hb = this.handbrake > 0;
      const gripLat = 14 * this.grip * (hb ? 0.45 : 1);
      const wheelbase = Math.max(1.7, this.len * 0.6);
      let want = (vf / wheelbase) * Math.tan(this.steer);
      const maxYaw = gripLat / Math.max(Math.abs(vf), 3);
      const over = Math.abs(want) - maxYaw;
      if (over > 0) want = Math.sign(want) * maxYaw;
      this.yawRate = damp(this.yawRate, want, hb ? 5 : 9, dt);
      // lateral grip: bleed off sideways velocity, but not faster than the tyres can
      const grip = gripLat * dt;
      const before = Math.abs(vl);
      vl -= clamp(vl, -grip, grip);
      const lost = (before - Math.abs(vl)) / (grip + 1e-3);
      let s = lost * 0.6;
      if (hb && Math.abs(vf) > 4) s = Math.max(s, 0.75);
      if (over > 0 && Math.abs(vf) > 10) s = Math.max(s, 0.3 + clamp(over / maxYaw, 0, 1) * 0.5);
      this.slip = damp(this.slip, clamp(s, 0, 1), 10, dt);
      this.wheelSpin = this.gas > 0.6 && Math.abs(vf) < 6 && !this.dead ? 1 : 0;
      if (hb && Math.abs(vf) > 4) this.yawRate += this.steerIn * 0.9 * dt * clamp(Math.abs(vf) / 10, 0, 1);
    } else {
      this.yawRate = damp(this.yawRate, this.steerIn * 0.6, 1.2, dt);
      this.slip = damp(this.slip, 0, 6, dt);
      this.wheelSpin = 0;
    }

    this.yaw = wrapPi(this.yaw + this.yawRate * dt);
    sy = Math.sin(this.yaw); cy = Math.cos(this.yaw);
    this.vx = vf * sy + vl * cy;
    this.vz = vf * cy - vl * sy;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.speed = vf;

    // ground following / flight
    const g = world.heightAt(this.x, this.z);
    if (this.grounded) {
      if (g - this.y > 0.62) {
        // too tall a step: act like a wall
        this.x -= this.vx * dt; this.z -= this.vz * dt;
        const sp = Math.hypot(this.vx, this.vz);
        this.vx *= -0.25; this.vz *= -0.25;
        if (sp > 3) { this.damage(sp * 0.9, null); bus.emit('crash', { car: this, speed: sp, x: this.x, z: this.z, hard: sp > 10 }); }
        this.y = world.heightAt(this.x, this.z);
        this.onGroundY = this.y;
      } else if (g < this.y - 0.3) {
        this.grounded = false;
        this.airTime = 0;
        // keep the upward speed the ground gave us (ram launch), drop the rest
        this.vy = this.vy > 0 ? Math.min(this.vy, 12) : Math.min(this.vy, 0);
      } else {
        this.vy = clamp((g - this.y) / Math.max(dt, 1e-3), -30, 30);
        this.y = g;
        this.onGroundY = g;
      }
    }
    if (!this.grounded) {
      this.airTime += dt;
      this.vy -= 22 * dt;
      this.y += this.vy * dt;
      if (this.y <= g) {
        if (g - this.y > 0.9) {
          // flew into a ledge (the far leaf of a raised bridge, a quay wall): bounce off it and drop
          this.x -= this.vx * dt; this.z -= this.vz * dt;
          const sp = Math.hypot(this.vx, this.vz);
          this.vx *= -0.2; this.vz *= -0.2;
          this.vy = Math.min(this.vy, 0);
          if (sp > 4) { this.damage(sp * 0.5, null); bus.emit('crash', { car: this, speed: sp, x: this.x, z: this.z, hard: sp > 10 }); }
          const g2 = world.heightAt(this.x, this.z);
          if (this.y <= g2) { this.y = g2; this.vy = 0; this.grounded = true; this.onGroundY = g2; this.airTime = 0; }
        } else {
          const impact = -this.vy;
          this.y = g;
          this.vy = 0;
          this.grounded = true;
          this.onGroundY = g;
          if (this.airTime > 0.4) {
            bus.emit('land', { car: this, air: this.airTime, impact, x: this.x, z: this.z });
            if (impact > 17) this.damage((impact - 17) * 3, null);
          }
          this.airTime = 0;
        }
      }
    }
    if (this.y < WATER_Y - 0.5 && g < WATER_Y - 0.5) {
      this.inWater = true;
      this.dead = true;
      this.grounded = false;
      bus.emit('splash', { car: this, x: this.x, z: this.z, speed: Math.hypot(this.vx, this.vz) });
    }

    this.collideStatic(world, props);
    this.speed = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    if (Math.abs(this.speed) < 0.05 && Math.abs(vl) < 0.05 && !this.occupied && !this.grounded === false) this.still = (this.still || 0) + dt; else this.still = 0;
  }

  /** Impact damage; `by` is the other car if any. */
  damage(amount, by) {
    if (amount <= 0 || this.dead || this.wreck) return;
    this.hp -= amount;
    this.damageAcc += amount;
    this.asleep = false;
    if (by) { this.lastHitBy = by; this.lastHitT = this.age; }
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      bus.emit('wrecked', { car: this, by });
    } else if (this.damageAcc > 16) {
      bus.emit('damage', { car: this, by });
      this.damageAcc = 0;
    }
  }

  collideStatic(world, props) {
    const r = this.r, L = this.L;
    const span = r + L + 0.5;
    world.query(this.x - span, this.z - span, this.x + span, this.z + span, _tmp);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const y = this.y;
    for (let i = 0; i < _tmp.length; i++) {
      const col = _tmp[i];
      if (col.dead || col.h < y + 0.3) continue;
      for (let k = -1; k <= 1; k++) {
        const ox = k * L * s, oz = k * L * c;
        const px = this.x + ox, pz = this.z + oz;
        let nx = 0, nz = 0, pen = 0;
        if (col.kind === 0) {
          const qx = clamp(px, col.x0, col.x1), qz = clamp(pz, col.z0, col.z1);
          const dx = px - qx, dz = pz - qz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            nx = dx / d; nz = dz / d; pen = r - d;
          } else {
            const l = px - col.x0, rr = col.x1 - px, t = pz - col.z0, b = col.z1 - pz;
            const m = Math.min(l, rr, t, b);
            if (m === l) { nx = -1; pen = l + r; } else if (m === rr) { nx = 1; pen = rr + r; } else if (m === t) { nz = -1; pen = t + r; } else { nz = 1; pen = b + r; }
          }
        } else {
          const dx = px - col.x, dz = pz - col.z;
          const rr = r + col.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          nx = dx / d; nz = dz / d; pen = rr - d;
        }
        if (col.prop) {
          const it = col.prop;
          const sp = Math.hypot(this.vx, this.vz);
          if (sp >= it.t.breakSpeed && y < it.y + it.t.hgt * it.k + 0.3) {
            props.smash(it, this.vx, this.vz, y + 0.5);
            const drag = it.t.drag;
            this.vx *= 1 - drag; this.vz *= 1 - drag;
            this.damage(drag * 20 * (this.mass > 1.8 ? 0.4 : 1), null);
            this.yawRate += (rnd() - 0.5) * drag * 2.5;
            if (it.t.breakSpeed >= 3) bus.emit('crash', { car: this, speed: sp, x: this.x, z: this.z, hard: false });
            continue;
          }
        }
        this.x += nx * pen; this.z += nz * pen;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          const j = -(1 + 0.2) * vn;
          this.vx += nx * j; this.vz += nz * j;
          const tx = -nz, tz = nx;
          const vt = this.vx * tx + this.vz * tz;
          const f = clamp(vt, -0.3 * j, 0.3 * j);
          this.vx -= tx * f; this.vz -= tz * f;
          // torque = (r x F).y with F = n * j
          const torque = oz * nx - ox * nz;
          this.yawRate += clamp(torque * j * 0.045, -2.4, 2.4);
          const hit = -vn;
          if (hit > 2.2) {
            this.damage((hit - 1.5) * 1.2 * (this.mass > 2 ? 0.55 : 1), null);
            bus.emit('crash', { car: this, speed: hit, x: this.x, z: this.z, hard: hit > 9 });
          }
        }
      }
    }
  }

  /** Called once per frame after every car moved: resolves car-vs-car contacts. */
  static resolvePairs() {
    const n = cars.length;
    for (let i = 0; i < n; i++) {
      const a = cars[i];
      if (a.sunk || a.inWater) continue;
      for (let j = i + 1; j < n; j++) {
        const b = cars[j];
        if (b.sunk || b.inWater) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const reach = (a.len + b.len) * 0.5 + a.r + b.r;
        if (dx * dx + dz * dz > reach * reach) continue;
        if (Math.abs(a.y - b.y) > 1.7) continue;
        if (a.asleep && b.asleep) continue;
        const sa = Math.sin(a.yaw), ca = Math.cos(a.yaw), sb = Math.sin(b.yaw), cb = Math.cos(b.yaw);
        const La = a.L, Lb = b.L, rr = a.r + b.r;
        let best = null;
        for (let ka = -1; ka <= 1; ka++) {
          const ax = ka * La * sa, az = ka * La * ca;
          for (let kb = -1; kb <= 1; kb++) {
            const bx = kb * Lb * sb, bz = kb * Lb * cb;
            const ddx = dx + bx - ax, ddz = dz + bz - az;
            const d2 = ddx * ddx + ddz * ddz;
            if (d2 >= rr * rr) continue;
            const d = Math.sqrt(d2) || 1e-4;
            const pen = rr - d;
            if (!best || pen > best.pen) best = { pen, nx: ddx / d, nz: ddz / d, ax, az, bx, bz };
          }
        }
        if (!best) continue;
        a.asleep = b.asleep = false;
        const ma = a.mass, mb = b.mass, inv = 1 / (ma + mb);
        const { nx, nz, pen } = best;
        a.x -= nx * pen * mb * inv; a.z -= nz * pen * mb * inv;
        b.x += nx * pen * ma * inv; b.z += nz * pen * ma * inv;
        const rvn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (rvn < 0) {
          const jn = -(1 + 0.22) * rvn / (1 / ma + 1 / mb);
          a.vx -= nx * jn / ma; a.vz -= nz * jn / ma;
          b.vx += nx * jn / mb; b.vz += nz * jn / mb;
          const ta = best.az * nx - best.ax * nz, tb = best.bz * nx - best.bx * nz;
          a.yawRate += clamp(-ta * jn / ma * 0.04, -2.6, 2.6);
          b.yawRate += clamp(-tb * jn / mb * 0.04, -2.6, 2.6);
          const hit = -rvn;
          if (hit > 1.6) {
            const dmg = (hit - 1) * 1.15;
            a.damage(dmg * mb * inv * 2 * (b.ramDealt ?? b.ramSoft ?? 1), b);
            b.damage(dmg * ma * inv * 2 * (a.ramDealt ?? a.ramSoft ?? 1), a);
            bus.emit('carhit', { a, b, speed: hit, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
          }
        }
      }
    }
  }

  /** Teleport: zero all motion. */
  place(x, z, yaw = this.yaw, world = null) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = this.vz = this.vy = 0; this.yawRate = 0; this.steer = 0;
    this.grounded = true; this.airTime = 0;
    if (world) { this.y = world.heightAt(x, z); this.onGroundY = this.y; }
    this.syncVisual();
  }

  // ------------------------------------------------------------------ visuals
  syncVisual() {
    const g = this.group;
    g.position.set(this.x, this.y, this.z);
    g.rotation.order = 'YXZ';
    g.rotation.set(-this.pitch, this.yaw, this.roll);
  }

  /** Wheel spin, body roll, pitch on slopes. */
  animate(dt, world) {
    const g = this.group;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), L = this.vis.hz * 0.8, W = this.vis.hx;
    let targetPitch, targetRoll = 0;
    if (this.grounded && !this.inWater) {
      const hf = world.heightAt(this.x + s * L, this.z + c * L), hb = world.heightAt(this.x - s * L, this.z - c * L);
      targetPitch = clamp(Math.atan2(hf - hb, L * 2), -0.6, 0.6);
      const hl = world.heightAt(this.x + c * W, this.z - s * W), hr = world.heightAt(this.x - c * W, this.z + s * W);
      targetRoll = clamp(Math.atan2(hl - hr, W * 2), -0.5, 0.5) + clamp(this.yawRate * this.speed * 0.0065, -0.1, 0.1);
      this.roll = damp(this.roll, targetRoll, 10, dt);
      this.pitch = damp(this.pitch, targetPitch, 14, dt);
    } else if (!this.inWater) {
      this.pitch = damp(this.pitch, clamp(-this.vy * 0.03, -0.45, 0.45), 4, dt);
      this.roll = damp(this.roll, 0, 3, dt);
    }
    const acc = (this.speed - (this._ls || 0)) / Math.max(dt, 1e-3);
    this._ls = this.speed;
    const squat = this.grounded ? clamp(acc * 0.002, -0.05, 0.05) : 0;
    this._squat = damp(this._squat || 0, squat, 8, dt);
    g.position.set(this.x, this.y, this.z);
    g.rotation.order = 'YXZ';
    g.rotation.set(-this.pitch - this._squat, this.yaw, this.roll);
    const spin = (this.speed / 0.46) * dt;
    for (const w of this.vis.wheels) {
      w.mesh.rotation.x += spin;
      w.pivot.rotation.y = w.front ? this.steer : 0;
    }
  }

  dispose() {
    const i = cars.indexOf(this);
    if (i >= 0) cars.splice(i, 1);
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
