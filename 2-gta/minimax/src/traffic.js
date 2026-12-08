// Ambient traffic: AI drivers following the road graph (right-hand lane, traffic lights, obstacle braking)
// and parked cars that wait at the kerb until somebody touches them.
import { LANE, TRAFFIC_MIX, CAR_SPECS } from './config.js';
import { clamp, mulberry32, angDiff } from './util.js';
import { steerTo, driveSpeed, scanAhead, scan } from './fleet.js';
import { cars } from './vehicle.js';

const STOP = 10;                       // stop line distance from the intersection centre
const MIX = TRAFFIC_MIX.concat([['police', 0.9]]);
const MIX_TOTAL = MIX.reduce((a, m) => a + m[1], 0);
const JUNK_COLORS = ['#4a4f55', '#5b4a3a', '#3d4a44', '#6a6a62', '#2f3438'];

function pickModel(rng) {
  let r = rng() * MIX_TOTAL;
  for (const [name, w] of MIX) { r -= w; if (r <= 0) return name; }
  return 'sedan';
}

export class Traffic {
  constructor(game) {
    this.g = game;
    this.world = game.world;
    this.rng = mulberry32(4711);
    this.cars = [];            // cars with an AI driver
    this.parked = [];
    this.spawnT = 0;
    this.parkT = 0;
    this.maxCars = 18;
    this.maxParked = 26;
    this.enabled = true;
    this.honkT = 0;
  }

  // ------------------------------------------------------------------ route building
  _open(a, b) {
    const w = this.world;
    if (w.isDrawbridge(a, b) && w.bridge.angle > 0.01) return false;
    return true;
  }

  _stopPoint(aId, bId) {
    const a = this.world.byId[aId], b = this.world.byId[bId];
    const dx = Math.sign(b.x - a.x), dz = Math.sign(b.z - a.z);
    const len = Math.abs(b.x - a.x) + Math.abs(b.z - a.z);
    return { x: b.x - dx * (len - STOP) - dz * LANE, z: b.z - dz * (len - STOP) + dx * LANE };
  }

  _plan(car) {
    const ai = car.ai, w = this.world;
    const from = w.byId[ai.from], to = w.byId[ai.to];
    let opts = to.links.filter((id) => id !== ai.from && this._open(to.id, id));
    if (!opts.length) opts = [ai.from];
    const fx = Math.sign(to.x - from.x), fz = Math.sign(to.z - from.z);
    const straight = opts.find((id) => { const m = w.byId[id]; return Math.sign(m.x - to.x) === fx && Math.sign(m.z - to.z) === fz; });
    const nid = straight && this.rng() < 0.62 ? straight : opts[(this.rng() * opts.length) | 0];
    const m = w.byId[nid];
    const cross = fx * Math.sign(m.z - to.z) - fz * Math.sign(m.x - to.x);
    ai.next = nid;
    ai.turn = nid === ai.from ? 'U' : Math.abs(cross) < 0.1 ? 'S' : cross > 0 ? 'R' : 'L';
  }

  /** Appends the turn through the current intersection and the next stop line to the waypoint list. */
  _extend(car) {
    const ai = car.ai, w = this.world;
    if (ai.next == null) this._plan(car);
    const to = w.byId[ai.to], next = w.byId[ai.next];
    const dx = Math.sign(to.x - w.byId[ai.from].x), dz = Math.sign(to.z - w.byId[ai.from].z);
    const ex = Math.sign(next.x - to.x), ez = Math.sign(next.z - to.z);
    const S = { x: to.x - dx * STOP - dz * LANE, z: to.z - dz * STOP + dx * LANE };
    const E = { x: to.x + ex * STOP - ez * LANE, z: to.z + ez * STOP + ex * LANE };
    const pts = [];
    if (ai.turn === 'S') pts.push(E);
    else {
      let C;
      if (ai.turn === 'U') C = { x: to.x + dx * 3, z: to.z + dz * 3 };
      else C = { x: to.x - dz * LANE + (ai.turn === 'L' ? dx : -dx) * LANE, z: to.z + dx * LANE + (ai.turn === 'L' ? dz : -dz) * LANE };
      for (let k = 1; k <= 5; k++) {
        const t = k / 5, u = 1 - t;
        pts.push({ x: u * u * S.x + 2 * u * t * C.x + t * t * E.x, z: u * u * S.z + 2 * u * t * C.z + t * t * E.z });
      }
    }
    ai.from = ai.to; ai.to = ai.next; ai.next = null;
    ai.wp = pts;
    ai.wp.push(this._stopPoint(ai.from, ai.to));
    ai.stop = ai.wp.length - 1;
    ai.wi = 0;
  }

  _adopt(car, from, to) {
    car.driver = this;
    car.occupied = true;
    car.asleep = false;
    car.ai = {
      from, to, next: null, turn: 'S', wp: [this._stopPoint(from, to)], wi: 0, stop: 0,
      cruise: 9 + this.rng() * 4, panic: 0, stuck: 0, rev: 0, honk: 0, side: 0, wait: 0, far: 0,
    };
    this.cars.push(car);
  }

  _release(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    if (car.driver === this) car.driver = null;
    car.occupied = false;
    car.ai = null;
  }

  /** Called when the player takes a car: the driver is thrown out. */
  eject(car) {
    if (car.ai && car.driver === this) {
      const p = { x: 0, z: 0 };
      car.local(car.vis.hx + 0.9, 0.2, p);
      this.g.peds.spawnAt(p.x, p.z, 'flee', car.vx, car.vz);
      this._release(car);
    }
  }

  /** A police unit takes over one of our patrol cars. */
  handOver(car, to) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    car.ai = null;
    car.driver = to;
    car.occupied = true;
  }

  _clear(x, z, r) {
    for (const c of cars) {
      if (c.sunk) continue;
      const dx = c.x - x, dz = c.z - z;
      if (dx * dx + dz * dz < r * r) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ spawning
  _spawn() {
    const g = this.g, w = this.world, p = g.player, rng = this.rng;
    for (let tries = 0; tries < 14; tries++) {
      const n = w.nodes[(rng() * w.nodes.length) | 0];
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < 78 || d > 215) continue;
      const links = n.links.filter((id) => this._open(n.id, id));
      if (!links.length) continue;
      const m = w.byId[links[(rng() * links.length) | 0]];
      const dx = Math.sign(m.x - n.x), dz = Math.sign(m.z - n.z);
      const t = 14 + rng() * 40;
      const x = n.x + dx * t - dz * LANE, z = n.z + dz * t + dx * LANE;
      if (!this._clear(x, z, 13)) continue;
      if (d < 150 && g.visible(x, 1, z)) continue;
      const car = g.fleet.add(pickModel(rng), { x, z, yaw: Math.atan2(dx, dz) });
      this._adopt(car, n.id, m.id);
      if (car.name === 'police') { car.cop = true; car.siren = false; }
      return car;
    }
    return null;
  }

  _parkTick(initial = false) {
    const g = this.g, p = g.player, spots = this.world.parkSpots, rng = this.rng;
    for (let i = this.parked.length - 1; i >= 0; i--) {
      const c = this.parked[i];
      if (c.isPlayer || c.mission || c.noDelete || c.wreck) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 180 || (c.asleep && d > 110 && !g.visible(c.x, 1, c.z))) {
        g.fleet.remove(c);
        this.parked.splice(i, 1);
      }
    }
    if (this.parked.length >= this.maxParked) return;
    const tries = initial ? 60 : 8;
    for (let k = 0; k < tries && this.parked.length < this.maxParked; k++) {
      const s = spots[(rng() * spots.length) | 0];
      if (s.taken || s.used) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d > (initial ? 170 : 150) || d < 24) continue;
      if (d < 100 && g.visible(s.x, 1, s.z)) continue;
      if (!this._clear(s.x, s.z, 5.5)) continue;
      if (rng() > s.p) continue;
      s.used = true;
      const o = { x: s.x, z: s.z, yaw: s.yaw };
      if (s.model) o.model = s.model;
      if (s.junk) { o.color = JUNK_COLORS[(rng() * JUNK_COLORS.length) | 0]; o.hp = 45 + rng() * 30; }
      const name = o.model || pickModel(rng);
      if (name === 'police') o.model = 'sedan';
      const car = g.fleet.add(o.model || name, o);
      car.parkSpot = s;
      s.taken = car;
      car.asleep = true;
      this.parked.push(car);
    }
  }

  /** Fill the streets around a point right away (start of the game). */
  populate() {
    for (let i = 0; i < 40 && this.cars.length < this.maxCars; i++) this._spawn();
    this._parkTick(true);
  }

  /** Everybody within r of a point panics (shots, explosions, a speeding car). */
  scare(x, z, r = 30, dur = 6) {
    for (const c of this.cars) {
      if (Math.hypot(c.x - x, c.z - z) < r) c.ai.panic = Math.max(c.ai.panic, dur * (0.6 + this.rng() * 0.6));
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.g, w = this.world, p = g.player;
    if (!this.enabled) return;
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.35;
      if (this.cars.length < this.maxCars) this._spawn();
    }
    this.parkT -= dt;
    if (this.parkT <= 0) { this.parkT = 0.5; this._parkTick(); }
    this.honkT -= dt;

    const peds = g.peds.list;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i], ai = car.ai;
      if (car.dead || car.wreck || car.inWater) { this._release(car); continue; }
      const dp = Math.hypot(car.x - p.x, car.z - p.z);
      if (dp > 235) { g.fleet.remove(car); this.cars.splice(i, 1); continue; }
      if (dp > 135) {
        ai.far += dt;
        if (ai.far > 4 && !g.visible(car.x, 1, car.z)) { g.fleet.remove(car); this.cars.splice(i, 1); continue; }
      } else ai.far = 0;

      if (ai.panic > 0) ai.panic -= dt;
      if (ai.side > 0) ai.side = Math.max(0, ai.side - dt * 0.7);

      // waypoint bookkeeping
      let wp = ai.wp[ai.wi];
      let dx = wp.x - car.x, dz = wp.z - car.z, d = Math.hypot(dx, dz);
      const fwd = dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw);
      if (ai.wi === ai.stop) {
        if (!ai.next && d < 34) this._plan(car);
        if (d < 2.8 || (fwd < 0 && d < 8)) {
          if (this._mayEnter(car)) this._extend(car);
        }
      } else if (d < 3.4 || (fwd < 0 && d < 9)) ai.wi++;
      wp = ai.wp[ai.wi];

      // desired speed
      let v = ai.cruise * (ai.panic > 0 ? 1.75 : 1);
      const dStop = Math.hypot(ai.wp[ai.stop].x - car.x, ai.wp[ai.stop].z - car.z);
      if (ai.wi <= ai.stop) {
        if (ai.turn !== 'S' && ai.next != null) v = Math.min(v, 5.5 + dStop * 0.42);
        if (ai.panic <= 0) {
          const a = w.byId[ai.from], b = w.byId[ai.to];
          const axis = Math.abs(b.x - a.x) > Math.abs(b.z - a.z) ? 'ew' : 'ns';
          const st = w.lightState(b, axis);
          if (st === 'r' || (st === 'y' && dStop > 7)) v = Math.min(v, Math.max(0, dStop - 1.2) * 0.85);
        }
        if (ai.wi === ai.stop && dStop < 2.8 && ai.next != null && !this._mayEnter(car)) v = 0;
      }

      // obstacles
      const look = clamp(car.speed * 1.5 + 7, 9, 30);
      let blocked = false;
      if (scanAhead(car, null, look, ai.side > 0.8 ? 0.9 : 1.5, cars, peds, p)) {
        const gap = scan.gap;
        const lim = Math.max(0, scan.v) + Math.max(0, gap - (scan.ped ? 3.2 : 2.6)) * 0.8;
        if (lim < v) { v = Math.max(0, lim); blocked = gap < 6 && scan.v < 0.6; }
        if (blocked && scan.obj === p.car) {
          ai.honk += dt;
          if (ai.honk > 2.5 && this.honkT <= 0) { g.audio.horn(car.x, car.z, 0.7, 0.9 + this.rng() * 0.3); this.honkT = 1.2; }
          if (ai.honk > 7) { ai.side = 3.4; ai.honk = 3; }
        } else if (!blocked) ai.honk = Math.max(0, ai.honk - dt);
      } else ai.honk = Math.max(0, ai.honk - dt * 0.5);

      // unstick
      if (ai.rev > 0) {
        ai.rev -= dt;
        car.gas = -0.7; car.brake = 0;
        car.steerIn = clamp(-car.steerIn, -1, 1);
        continue;
      }
      if (v > 2 && Math.abs(car.speed) < 0.4) {
        ai.stuck += dt;
        if (ai.stuck > 2.2 && !blocked) { ai.rev = 1.3; ai.stuck = 0; }
      } else ai.stuck = 0;

      // steer
      let tx = wp.x, tz = wp.z;
      if (ai.side > 0.05) { tx += Math.cos(car.yaw) * ai.side; tz -= Math.sin(car.yaw) * ai.side; }
      const a = steerTo(car, tx, tz);
      if (Math.abs(a) > 0.9) v = Math.min(v, 4);
      driveSpeed(car, v);
      if (v <= 0.2) car.steerIn *= 0.5;
    }
  }

  /** May this car enter the intersection?  Left turns wait for oncoming traffic. */
  _mayEnter(car) {
    const ai = car.ai, w = this.world;
    if (ai.next == null) this._plan(car);
    if (ai.turn !== 'L') return true;
    if (ai.panic > 0 || ai.wait > 5) return true;
    const to = w.byId[ai.to];
    for (const o of this.cars) {
      if (o === car || !o.ai || o.ai.to !== ai.to || o.ai.from === ai.from) continue;
      if (Math.abs(o.speed) < 1.5) continue;
      if (Math.hypot(o.x - to.x, o.z - to.z) < 32) { ai.wait += 1 / 60; return false; }
    }
    return true;
  }
}

export { CAR_SPECS, angDiff };
