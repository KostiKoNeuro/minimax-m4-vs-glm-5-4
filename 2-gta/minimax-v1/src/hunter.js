// A pursuit driver shared by the police and the Syndicate's goon cars: follows the road graph towards the
// player, switches to a direct chase (and ramming) with a line of sight, goes around traffic and unsticks itself.
import { clamp, lerp, mulberry32, angDiff } from './util.js';
import { cars } from './vehicle.js';
import { steerTo, driveSpeed, scanAhead, scan } from './fleet.js';

const _t = { x: 0, z: 0, v: 0 };

export class Hunter {
  /**
   * @param {object} o  speedK: fraction of top speed used on straights;  soft: damage scale when this driver is rammed;
   *                    dealt: damage scale when this driver rams (defaults to soft);
   *                    ignoreBridge: keep using the drawbridge even when it is raised;  onHold(car): stopped next to
   *                    the suspect;  onDrop(car): the car is lost (wrecked, sunk, jacked).
   */
  constructor(game, o = {}) {
    this.g = game;
    this.cars = [];
    this.rng = mulberry32(o.seed ?? 5150);
    this.speedK = o.speedK ?? 0.93;
    this.soft = o.soft ?? 1;
    this.dealt = o.dealt ?? this.soft;
    this.ignoreBridge = !!o.ignoreBridge;
    this.onHold = o.onHold || null;
    this.onDrop = o.onDrop || null;
    this._blocked = (a, b) => this.ignoreBridge ? false : game.world.isDrawbridge(a, b) && game.world.bridge.angle > 0.01;
  }

  adopt(car) {
    car.driver = this;
    car.occupied = true;
    car.asleep = false;
    car.ramSoft = this.soft;
    car.ramDealt = this.dealt;
    car.ai = {
      kind: 'hunter', pts: null, repath: 0, direct: false, rev: 0, stuck: 0, stuckN: 0, stuckT: 0,
      pass: 0, passSide: 1, officer: null, leave: false, far: 0, held: false,
    };
    if (!this.cars.includes(car)) this.cars.push(car);
  }

  drop(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    if (car.driver === this) car.driver = null;
    car.occupied = false;
    car.ai = null;
    car.ramSoft = 1;
    car.ramDealt = 1;
    if (this.onDrop) this.onDrop(car);
  }

  clear() {
    for (const c of this.cars.slice()) this.drop(c);
  }

  update(dt) {
    for (let i = this.cars.length - 1; i >= 0; i--) this._drive(this.cars[i], dt);
  }

  _repath(car, ai, tx, tz) {
    const w = this.g.world;
    const a = w.nearestNode(car.x, car.z), b = w.nearestNode(tx, tz);
    const path = w.findPath(a.id, b.id, this._blocked) || [a.id];
    ai.pts = path.map((id) => w.byId[id]);
    ai.repath = 0.7 + this.rng() * 0.5;
  }

  /** Look-ahead point on the road polyline; also returns the speed limit imposed by the next corner. */
  _pathTarget(car, ai, out) {
    const pts = ai.pts;
    out.v = 99;
    if (pts.length === 1) { out.x = pts[0].x; out.z = pts[0].z; return out; }
    let best = Infinity, bs = 0, bt = 0;
    for (let s = 0; s < pts.length - 1; s++) {
      const a = pts[s], b = pts[s + 1];
      const ex = b.x - a.x, ez = b.z - a.z;
      const t = clamp(((car.x - a.x) * ex + (car.z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      const dx = a.x + ex * t - car.x, dz = a.z + ez * t - car.z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; bs = s; bt = t; }
    }
    let L = 15, s = bs, t = bt, run = 0;
    for (;;) {
      const a = pts[s], b = pts[s + 1];
      const ex = b.x - a.x, ez = b.z - a.z, seg = Math.hypot(ex, ez) || 1;
      const rem = seg * (1 - t);
      if (rem >= L || s === pts.length - 2) {
        const k = Math.min(1, t + L / seg);
        out.x = a.x + ex * k; out.z = a.z + ez * k;
        return out;
      }
      const c = pts[s + 2];
      const ang = Math.abs(angDiff(Math.atan2(ex, ez), Math.atan2(c.x - b.x, c.z - b.z)));
      const cv = lerp(30, 8.5, clamp(ang / 1.4, 0, 1));
      out.v = Math.min(out.v, Math.sqrt(cv * cv + 18 * (run + rem)));
      run += rem; L -= rem; s++; t = 0;
    }
  }

  _drive(car, dt) {
    const g = this.g, w = g.world, p = g.player, ai = car.ai, rng = this.rng;
    if (car.dead || car.wreck || car.inWater || car.sunk || car.isPlayer) { this.drop(car); return; }
    const dxp = p.x - car.x, dzp = p.z - car.z, dp = Math.hypot(dxp, dzp) || 1;
    const pv = Math.hypot(p.vx, p.vz);

    if (ai.rev > 0) {
      ai.rev -= dt;
      car.gas = -0.85; car.brake = 0; car.handbrake = 0;
      car.steerIn = clamp(-car.steerIn, -1, 1);
      return;
    }

    // ---- where to aim
    let tx, tz, v = car.spec.vmax * this.speedK, direct = false;
    ai.repath -= dt;
    if (ai.leave) {
      if (!ai.pts || ai.repath <= 0) {
        const far = this._farNode(car);
        this._repath(car, ai, far.x, far.z);
        ai.repath = 4;
      }
      this._pathTarget(car, ai, _t);
      tx = _t.x; tz = _t.z; v = Math.min(13, _t.v);
    } else {
      const lead = clamp(dp / 30, 0, 1.2);
      const ax = p.x + p.vx * lead, az = p.z + p.vz * lead;
      const los = dp < 115 && !w.segmentBlocked(car.x, car.z, ax, az, 2.0);
      if (los) {
        tx = ax; tz = az; direct = true;
        ai.pts = null;
      } else {
        if (!ai.pts || ai.repath <= 0) this._repath(car, ai, p.x, p.z);
        this._pathTarget(car, ai, _t);
        tx = _t.x; tz = _t.z; v = Math.min(v, _t.v);
      }
    }
    ai.direct = direct;

    // ---- traffic in the way: go around it on the left
    const look = clamp(car.speed * 1.1 + 8, 10, 34);
    if (scanAhead(car, p.car, look, ai.pass > 0 ? 1.0 : 1.5, cars, g.peds.list, p)) {
      const o = scan.obj;
      if (o === p || o === p.car) { /* the target itself: ram it */ }
      else if (scan.ped) v = Math.min(v, Math.max(0, scan.gap - 2.5) * 1.2);
      else {
        if (ai.pass <= 0 && scan.gap < 14 && !ai.leave) { ai.pass = 2.4; ai.passSide = rng() < 0.8 ? 1 : -1; }
        v = Math.min(v, Math.max(scan.v, 0) + Math.max(0, scan.gap - 2) * 1.1);
      }
    }
    if (ai.pass > 0) {
      ai.pass -= dt;
      tx += Math.cos(car.yaw) * 3.4 * ai.passSide; tz -= Math.sin(car.yaw) * 3.4 * ai.passSide;
    }

    // ---- steer and choose the speed
    const a = steerTo(car, tx, tz);
    const aa = Math.abs(a);
    if (aa > 0.3) v = Math.min(v, lerp(24, 7.5, clamp((aa - 0.3) / 0.9, 0, 1)));
    if (direct) {
      if (!p.alive) v = 0;
      else if (p.car) {
        if (dp < 9 && pv < 4) v = 0;                                   // boxed in
        else if (dp < 26) v = Math.min(v, Math.max(pv + 7, 9));         // ram / PIT
      } else {
        v = Math.min(v, Math.max(0, (dp - 6.5) * 1.4));                // pull up beside the suspect
        if (dp < 9) v = 0;
      }
      if (v === 0 && dp < 12) { if (!ai.held) { ai.held = true; if (this.onHold) this.onHold(car, dp); } } else ai.held = false;
    } else if (!ai.leave && dp < 60 && pv < 2 && aa < 0.25) {
      v = Math.min(v, Math.max(0, (dp - 6) * 1.2));                     // no line of sight but close: creep in
    }

    // ---- unstick
    if (v > 3 && Math.abs(car.speed) < 0.6) {
      ai.stuck += dt;
      if (ai.stuck > 0.8) { ai.stuck = 0; ai.rev = 1.0 + rng() * 0.5; ai.stuckN++; ai.stuckT = 9; }
    } else ai.stuck = Math.max(0, ai.stuck - dt * 2);
    if (ai.stuckT > 0) { ai.stuckT -= dt; if (ai.stuckT <= 0) ai.stuckN = 0; }
    if (ai.stuckN >= 5 && dp > 70 && !g.visible(car.x, 1, car.z)) { this.drop(car); return; }

    driveSpeed(car, v);
    if (v <= 0.2) car.steerIn *= 0.6;
  }

  /** A road node well away from the player, used when the chase is over. */
  _farNode(car) {
    const w = this.g.world, p = this.g.player;
    let best = null, bd = -1;
    for (let k = 0; k < 6; k++) {
      const n = w.nodes[(this.rng() * w.nodes.length) | 0];
      const d = Math.hypot(n.x - p.x, n.z - p.z) + Math.hypot(n.x - car.x, n.z - car.z) * 0.5;
      if (d > bd) { bd = d; best = n; }
    }
    return best || w.nearestNode(car.x, car.z);
  }
}
