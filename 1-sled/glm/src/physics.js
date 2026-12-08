// Game physics: the tube on the slope, obstacle collisions, ramps and the ragdoll.
// Pure numbers: no three.js rendering here, only math on the records.
import { groundHeight, SLOPE } from './terrain.js';
import { TYPES, rampHeightAt } from './obstacles.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Player {
  constructor() {
    this.x = 0; this.z = 0; this.y = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;     // world velocity (downhill = -z)
    this.dist = 0;                              // metres travelled (always increases)
    this.speed = 0;                             // m/s along the slope
    this.air = false;
    this.airTime = 0;
    this.steer = 0;                             // -1..1 smoothed
    this.input = { left: false, right: false, brake: false, jump: false };
    this.state = 'ready';                       // ready | riding | crashed
    this.crashT = 0;
    this.cause = '';
    this.combo = 0;
    this.comboTimer = 0;
    this.best = 0;
    this.ragdoll = null;
    this.rampT = 0;
    this.onRamp = 0;
    this.lastJumpZ = -100;
    this.airStart = 0;
    this.tricks = [];
    this.jumpCooldown = 0;
  }

  reset() {
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.vy = 0;
    this.dist = 0; this.speed = 0; this.air = false; this.airTime = 0; this.steer = 0;
    this.state = 'riding'; this.crashT = 0; this.cause = ''; this.combo = 0; this.comboTimer = 0;
    this.ragdoll = null; this.rampT = 0; this.tricks.length = 0;
    this.jumpCooldown = 0; this.onRamp = 0;
    this.y = groundHeight(0, 0);
  }

  step(dt, world) {
    if (this.state !== 'riding') return;
    const inp = this.input;
    // Steering: the tube slides, so lateral velocity changes slowly.
    const target = (inp.left ? -1 : 0) + (inp.right ? 1 : 0);
    this.steer += (target - this.steer) * Math.min(1, dt * 7);

    // Speed along the slope: gravity minus friction, with a soft cap; braking multiplies friction.
    const braking = inp.brake && !this.air;
    const cap = 34 + Math.min(12, this.dist * 0.012); // the mountain gets faster the further you go
    const accel = 9.81 * SLOPE * 1.35;
    let fr = braking ? 9.5 : 0.9 + this.speed * 0.045;
    if (this.air) fr = 0.02;
    this.speed += (accel - fr * (this.speed / 12)) * dt * 2.2;
    if (this.speed > cap) this.speed += (cap - this.speed) * Math.min(1, dt * 1.5);
    if (this.speed < 4) this.speed = 4;

    // Direction: mostly downhill with a lateral component from steering.
    const lateral = this.steer * (this.air ? 0.35 : 1) * (6 + this.speed * 0.22);
    this.vx += (lateral - this.vx) * Math.min(1, dt * (this.air ? 1.2 : 5));
    this.vz = -this.speed * Math.sqrt(Math.max(0.2, 1 - (this.vx / Math.max(8, this.speed)) ** 2 * 0.5));
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const moved = Math.hypot(this.vx, this.vz) * dt;
    this.dist += moved;

    // Banks beyond the run: the shoulder climbs steeply, so the tube slides back toward the centre
    // and loses speed in the deep snow.
    const ax = Math.abs(this.x);
    if (ax > 15.5 && !this.air) {
      const over = ax - 15.5;
      this.vx += -Math.sign(this.x) * (6 + over * 22) * dt;
      this.speed *= 1 - Math.min(0.5, over * 0.12) * dt * 3;
    }

    // Ground / air
    const gy = groundHeight(this.x, this.z);
    if (!this.air) {
      this.y = gy;
      // Ramps: ride up the kicker's surface and launch off the lip.
      this.onRamp = 0;
      for (const o of world.obstacles) {
        if (o.type !== TYPES.RAMP || !o.live) continue;
        const dz = this.z - o.z, dx = this.x - o.x;
        if (Math.abs(dz) < o.d / 2 + 0.8 && Math.abs(dx) < o.w / 2) {
          // u runs 0 at the back edge to 1 at the lip (downhill, −z)
          const u = (o.d / 2 - dz) / o.d;
          if (u < 1) {
            this.y = gy + rampHeightAt(u);
            this.onRamp = 1 - u * 0.5;
          } else {
            // leaving the lip: vertical speed from the exit angle of the kicker
            this.launch(this.speed * 0.42 + 5, 'ramp');
            world.events.push({ kind: 'ramp', x: this.x, z: this.z });
            this.onRamp = 0;
          }
        }
      }
      if (inp.jump && this.jumpCooldown <= 0) { this.launch(7.5, 'hop'); inp.jump = false; }
    } else {
      this.vy -= 22 * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.y <= gy) { this.y = gy; this.air = false; this.vy = 0; this.land(); }
    }
    if (this.jumpCooldown > 0) this.jumpCooldown -= dt;

    // Collisions against obstacle records.
    this.checkCollisions(world);
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
  }

  launch(power, kind) {
    this.air = true; this.vy = power; this.airTime = 0; this.airStart = this.dist;
    this.jumpCooldown = 0.3;
    this.tricks.push({ kind, at: this.dist });
  }

  land() {
    const airDist = this.dist - this.airStart;
    if (airDist > 7) { this.combo += 1; this.comboTimer = 2.5; this.tricks.push({ kind: 'land', at: this.dist, len: airDist }); }
  }

  checkCollisions(world) {
    // Player body is a sphere of r 0.6 around (x, y+0.6, z); obstacles are cylinders.
    const px = this.x, pz = this.z;
    for (const o of world.obstacles) {
      if (!o.live) continue;
      const dz = pz - o.z;
      if (dz > 6 || dz < -6) continue;
      const dx = px - o.x;
      const rr = o.r + 0.6;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (o.type === TYPES.RAMP) continue; // ramps are handled in step()
      if (o.type === TYPES.FLAG) { if (!o.hit) { o.hit = true; this.combo += 1; this.comboTimer = 2; } continue; }
      if (this.air && this.y > groundHeight(o.x, o.z) + 2.2) continue; // flew over it
      this.crash(o.type, world);
      return;
    }
  }

  crash(type, world) {
    this.state = 'crashed';
    this.crashT = 0;
    this.bounces = 0;
    this.cause = ({ [TYPES.TREE]: 'Face-first into a fir', [TYPES.ROCK]: 'Kissed a rock', [TYPES.SNOWMAN]: 'Bowled over a snowman', [TYPES.SKIER]: 'Took out a skier' })[type] || 'Wiped out';
    this.ragdoll = new Ragdoll(this.x, this.y + 0.6, this.z, this.vx, this.vy, this.vz, this.speed);
    world.events.push({ kind: 'crash', type, x: this.x, z: this.z, speed: this.speed });
    if (type === TYPES.SNOWMAN) world.events.push({ kind: 'snowman', x: this.x, z: this.z });
  }

  // Ragdoll runs on its own clock: a few free bodies with angular velocity that tumble, bounce and settle.
  updateCrash(dt, world) {
    if (this.state !== 'crashed') return;
    this.crashT += dt;
    if (this.ragdoll) this.ragdoll.step(dt);
  }
}

// Ragdoll: a small Verlet particle system with distance constraints.
// Particles: head, neck, chest, hips, elbows, hands, knees, feet. Constraints keep the limbs attached
// so the body flops like a doll instead of scattering into loose parts. The tube is a separate body.
export const JOINTS = [
  'head', 'neck', 'chest', 'hips',
  'elbowL', 'handL', 'elbowR', 'handR',
  'kneeL', 'footL', 'kneeR', 'footR',
];
const J = Object.fromEntries(JOINTS.map((n, i) => [n, i]));

// [a, b, restLength]
const LINKS = [
  ['head', 'neck', 0.25], ['neck', 'chest', 0.32], ['chest', 'hips', 0.5],
  ['neck', 'elbowL', 0.42], ['elbowL', 'handL', 0.4], ['neck', 'elbowR', 0.42], ['elbowR', 'handR', 0.4],
  ['hips', 'kneeL', 0.5], ['kneeL', 'footL', 0.5], ['hips', 'kneeR', 0.5], ['kneeR', 'footR', 0.5],
  // stiffeners so the torso doesn't fold like a towel
  ['head', 'chest', 0.55], ['neck', 'hips', 0.78], ['chest', 'elbowL', 0.6], ['chest', 'elbowR', 0.6],
  ['hips', 'footL', 0.95], ['hips', 'footR', 0.95],
];
const RADIUS = { head: 0.25, neck: 0.12, chest: 0.3, hips: 0.3, elbowL: 0.1, elbowR: 0.1, handL: 0.1, handR: 0.1, kneeL: 0.12, kneeR: 0.12, footL: 0.12, footR: 0.12 };
const MASS = { head: 2.5, neck: 1, chest: 4, hips: 4, elbowL: 0.6, elbowR: 0.6, handL: 0.4, handR: 0.4, kneeL: 1, kneeR: 1, footL: 0.8, footR: 0.8 };

export class Ragdoll {
  constructor(x, y, z, vx, vy, vz, speed) {
    const rnd = mulberry(seedFrom(x, z));
    const k = 0.55 + Math.min(1.2, speed / 30);
    const fwd = -Math.max(6, Math.abs(vz) || speed);
    this.n = JOINTS.length;
    this.p = new Float32Array(this.n * 3); this.q = new Float32Array(this.n * 3); // current, previous
    this.r = new Float32Array(this.n); this.m = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) { this.r[i] = RADIUS[JOINTS[i]]; this.m[i] = MASS[JOINTS[i]]; }
    // initial layout: a seated figure at the crash point
    const layout = {
      head: [0, 1.1, 0], neck: [0, 0.85, 0], chest: [0, 0.6, 0.05], hips: [0, 0.3, 0.1],
      elbowL: [-0.35, 0.5, 0.1], handL: [-0.65, 0.35, 0.1], elbowR: [0.35, 0.5, 0.1], handR: [0.65, 0.35, 0.1],
      kneeL: [-0.2, 0.1, -0.5], footL: [-0.25, 0.0, -0.95], kneeR: [0.2, 0.1, -0.5], footR: [0.25, 0.0, -0.95],
    };
    for (let i = 0; i < this.n; i++) {
      const L = layout[JOINTS[i]];
      this.p[i * 3] = x + L[0]; this.p[i * 3 + 1] = y + L[1]; this.p[i * 3 + 2] = z + L[2];
    }
    // launch: everything forward and up, limbs get extra flailing velocity
    this.vel = new Float32Array(this.n * 3); this.launched = false;
    for (let i = 0; i < this.n; i++) {
      const n = JOINTS[i];
      const limb = /elbow|hand|knee|foot/.test(n) ? 1.6 : 1;
      const vxx = vx * 0.5 + (rnd() - 0.5) * 4 * limb;
      const vyy = (5 + rnd() * 3) * k * (limb > 1 ? 1.2 : 1);
      const vzz = fwd * (0.5 + rnd() * 0.25) * (limb > 1 ? 1.15 : 1);
      this.vel[i * 3] = vxx; this.vel[i * 3 + 1] = vyy; this.vel[i * 3 + 2] = vzz;
    }
    this.links = LINKS.map(([a, b, len]) => [J[a], J[b], len]);
    this.t = 0;
    // The tube gets flung off to one side, well clear of the body, and tumbles on its own.
    const side = rnd() < 0.5 ? -1 : 1;
    this.tube = { pos: [x + side * 0.6, y - 0.3, z], v: [vx * 0.4 + side * (5 + rnd() * 3), 7 * k, fwd * 0.6 + 4], w: [rnd() * 22 - 11, rnd() * 10 - 5, rnd() * 22 - 11], q: new Quat(1, 0, 0, 0), r: 0.35 };
    this.landEvents = 0;
  }

  // Verlet integration with constraint relaxation; substeps inside for stability.
  step(dt) {
    const sub = 2, h = dt / sub;
    if (!this.launched) {
      // first step: encode the launch velocity as a previous position (p - v*h)
      for (let i = 0; i < this.n; i++) {
        this.q[i * 3] = this.p[i * 3] - this.vel[i * 3] * h;
        this.q[i * 3 + 1] = this.p[i * 3 + 1] - this.vel[i * 3 + 1] * h;
        this.q[i * 3 + 2] = this.p[i * 3 + 2] - this.vel[i * 3 + 2] * h;
      }
      this.launched = true;
    }    for (let s = 0; s < sub; s++) {
      this.t += h;
      for (let i = 0; i < this.n; i++) {
        const px = this.p[i * 3], py = this.p[i * 3 + 1], pz = this.p[i * 3 + 2];
        const vx = px - this.q[i * 3], vy = py - this.q[i * 3 + 1], vz = pz - this.q[i * 3 + 2];
        this.q[i * 3] = px; this.q[i * 3 + 1] = py; this.q[i * 3 + 2] = pz;
        const g = 22 * h * h;              // gravity per substep in Verlet units
        let nx = px + vx * 0.995, ny = py + vy * 0.995 - g, nz = pz + vz * 0.995;
        const gy = groundHeight(nx, nz) + this.r[i];
        if (ny < gy) {
          ny = gy;
          // friction along the snow; the slope keeps pulling the body downhill
          const fr = this.t < 0.6 ? 0.8 : 0.5;
          nx = px + (nx - px) * fr;
          nz = pz + (nz - pz) * fr - 9.81 * SLOPE * h * h * 14;
          // bounce: reflect the vertical motion
          this.q[i * 3 + 1] = ny + (py - this.q[i * 3 + 1]) * -0.4;
          if (this.t < 0.8 && Math.abs(vy) > 0.03) this.landEvents++;
        }
        this.p[i * 3] = nx; this.p[i * 3 + 1] = ny; this.p[i * 3 + 2] = nz;
      }
      // constraints (several iterations for stiffness)
      for (let it = 0; it < 6; it++) {
        for (const [a, b, len] of this.links) {
          const ax = this.p[a * 3], ay = this.p[a * 3 + 1], az = this.p[a * 3 + 2];
          const bx = this.p[b * 3], by = this.p[b * 3 + 1], bz = this.p[b * 3 + 2];
          let dx = bx - ax, dy = by - ay, dz = bz - az;
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - len) / d;
          const ma = this.m[a], mb = this.m[b], wa = mb / (ma + mb), wb = ma / (ma + mb);
          dx *= diff; dy *= diff; dz *= diff;
          this.p[a * 3] += dx * wa; this.p[a * 3 + 1] += dy * wa; this.p[a * 3 + 2] += dz * wa;
          this.p[b * 3] -= dx * wb; this.p[b * 3 + 1] -= dy * wb; this.p[b * 3 + 2] -= dz * wb;
          // keep on the ground
          const ga = groundHeight(this.p[a * 3], this.p[a * 3 + 2]) + this.r[a];
          if (this.p[a * 3 + 1] < ga) this.p[a * 3 + 1] = ga;
          const gb = groundHeight(this.p[b * 3], this.p[b * 3 + 2]) + this.r[b];
          if (this.p[b * 3 + 1] < gb) this.p[b * 3 + 1] = gb;
        }
      }
    }
    // the tube: a free body
    const tb = this.tube;
    tb.v[1] -= 22 * dt;
    tb.pos[0] += tb.v[0] * dt; tb.pos[1] += tb.v[1] * dt; tb.pos[2] += tb.v[2] * dt;
    const gy = groundHeight(tb.pos[0], tb.pos[2]) + tb.r;
    if (tb.pos[1] < gy) {
      tb.pos[1] = gy; if (tb.v[1] < 0) tb.v[1] = -tb.v[1] * 0.4;
      tb.v[0] *= 0.7; tb.v[2] = tb.v[2] * 0.7 - 9.81 * SLOPE * dt * 8;
      for (let i = 0; i < 3; i++) tb.w[i] *= 0.7;
    }
    const w = Math.hypot(tb.w[0], tb.w[1], tb.w[2]);
    if (w > 0.001) {
      const ang = w * dt;
      const dq = new Quat(Math.cos(ang / 2), Math.sin(ang / 2) * tb.w[0] / w, Math.sin(ang / 2) * tb.w[1] / w, Math.sin(ang / 2) * tb.w[2] / w);
      tb.q = dq.mul(tb.q);
    }
  }
}

export class Quat {
  constructor(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; }
  mul(o) {
    return new Quat(
      this.w * o.x + this.x * o.w + this.y * o.z - this.z * o.y,
      this.w * o.y - this.x * o.z + this.y * o.w + this.z * o.x,
      this.w * o.z + this.x * o.y - this.y * o.x + this.z * o.w,
      this.w * o.w - this.x * o.x - this.y * o.y - this.z * o.z);
  }
}

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seedFrom(x, z) { return (Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663)) | 0; }
