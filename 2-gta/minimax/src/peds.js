// Pedestrians: walk the sidewalk rings, wait for the lights at zebra crossings, run from danger, get hit by cars.
import { PED_MODELS } from './people.js';
import { clamp, mulberry32, angDiff, damp } from './util.js';
import { WATER_Y, NI, NJ, CANAL_X0, CANAL_X1, roadZ } from './config.js';
import { cars } from './vehicle.js';

const INSET = 2.2;                  // walking line, metres in from the kerb
const MAX = 26;
const _o = { x: 0, z: 0 };
const IDLE_CLIPS = ['idle', 'emote-yes', 'emote-no', 'interact-right', 'holding-right', 'static'];

export class Peds {
  constructor(game) {
    this.g = game;
    this.world = game.world;
    this.rng = mulberry32(31337);
    this.list = [];
    this.spawnT = 0;
    this._buildCorners();
  }

  // ------------------------------------------------------------------ sidewalk graph
  _buildCorners() {
    const w = this.world;
    const key = (c, r, k) => c + r * 16 + k * 256;
    this.corners = new Map();
    for (let r = 0; r < NJ - 1; r++) {
      for (let c = 0; c < NI - 1; c++) {
        const [x0, z0, x1, z1] = w.blockOuter(c, r);
        const P = [[x0 + INSET, z0 + INSET], [x1 - INSET, z0 + INSET], [x1 - INSET, z1 - INSET], [x0 + INSET, z1 - INSET]];
        for (let k = 0; k < 4; k++) this.corners.set(key(c, r, k), { x: P[k][0], z: P[k][1], c, r, k, links: [] });
      }
    }
    const get = (c, r, k) => (c < 0 || c > NI - 2 || r < 0 || r > NJ - 2 ? null : this.corners.get(key(c, r, k)));
    const add = (a, b, kind, node, axis, via) => { if (a && b) a.links.push({ to: b, kind, node, axis, via: via || null }); };
    for (const cn of this.corners.values()) {
      const { c, r, k } = cn;
      add(cn, get(c, r, (k + 1) % 4), 'walk');
      add(cn, get(c, r, (k + 3) % 4), 'walk');
      // crossings only where the zebra stripes are: east / west along the south side of a road, north / south along its east side
      const j = k === 0 || k === 1 ? r : r + 1;
      const node = w.nodeAt(k === 0 || k === 3 ? c : c + 1, j);
      const canal = (c === 6 && k === 1) || (c === 7 && k === 0);
      if (canal) {
        if (j % 2 !== 0 || !node) continue;                     // no bridge on this row
        const z = roadZ(j) + (k === 0 || k === 1 ? -6.9 : 6.9);
        const via = [{ x: CANAL_X0 - 2.5, z }, { x: CANAL_X1 + 2.5, z }];
        add(cn, k === 1 ? get(c + 1, r, 0) : get(c - 1, r, 1), 'cross', node, 'ew', via);
        continue;
      }
      if (k === 0) { add(cn, get(c - 1, r, 1), 'cross', node, 'ew'); add(cn, get(c, r - 1, 3), 'cross', node, 'ns'); }
      if (k === 1) add(cn, get(c + 1, r, 0), 'cross', node, 'ew');
      if (k === 3) add(cn, get(c, r + 1, 0), 'cross', node, 'ns');
    }
  }

  nearestCorner(x, z) {
    let best = null, bd = Infinity;
    for (const cn of this.corners.values()) {
      const d = (cn.x - x) * (cn.x - x) + (cn.z - z) * (cn.z - z);
      if (d < bd) { bd = d; best = cn; }
    }
    return best;
  }

  // ------------------------------------------------------------------ lifecycle
  _take() {
    const start = (this.rng() * PED_MODELS.length) | 0;
    for (let i = 0; i < PED_MODELS.length; i++) {
      const p = this.g.people.take(PED_MODELS[(start + i) % PED_MODELS.length]);
      if (p) return p;
    }
    return null;
  }

  _free(d) {
    if (d.person) { this.g.people.release(d.person); d.person = null; }
  }

  _spawn() {
    const g = this.g, p = g.player, rng = this.rng;
    for (let tries = 0; tries < 10; tries++) {
      const cn = this.corners.get((rng() * this.corners.size) | 0);
      if (!cn || !cn.links.length) continue;
      const d = Math.hypot(cn.x - p.x, cn.z - p.z);
      if (d < 34 || d > 128) continue;
      if (d < 75 && g.visible(cn.x, 1, cn.z)) continue;
      const person = this._take();
      if (!person) return;
      const l = cn.links[(rng() * cn.links.length) | 0];
      const ped = {
        person, x: cn.x, z: cn.z, y: 0, yaw: Math.atan2(l.to.x - cn.x, l.to.z - cn.z), alive: true, ghost: false, npc: false,
        state: 'walk', corner: cn, prev: null, route: l.via ? [...l.via, l.to] : [l.to], ri: 0, link: l,
        speed: 1.2 + rng() * 0.6, t: 0, vx: 0, vy: 0, vz: 0, air: false, gone: false, far: 0, hitT: -9,
      };
      if (l.kind === 'cross' && l.node && this.world.lightState(l.node, l.axis) !== 'g') { ped.state = 'wait'; ped.t = 0; }
      ped.y = this.world.heightAt(ped.x, ped.z);
      ped.person.place(ped.x, ped.y, ped.z, ped.yaw);
      this.list.push(ped);
      return ped;
    }
    return null;
  }

  /** A person thrown out of a car, or otherwise dropped into the world. */
  spawnAt(x, z, state = 'flee', vx = 0, vz = 0) {
    const person = this._take();
    if (!person) return null;
    const ped = {
      person, x, z, y: this.world.heightAt(x, z), yaw: Math.atan2(vx, vz) || 0, alive: true, ghost: false, npc: false,
      state, corner: null, prev: null, route: [], ri: 0, link: null, speed: 1.4, t: 3 + this.rng() * 3,
      vx, vy: 0, vz, air: false, gone: false, far: 0, hitT: -9, tx: x - vx, tz: z - vz,
    };
    ped.person.place(ped.x, ped.y, ped.z, ped.yaw);
    this.list.push(ped);
    return ped;
  }

  /** Scripted character that is never recycled and never hit by cars. */
  npc(person, x, z, yaw, clip = 'idle') {
    const n = { person, x, z, y: this.world.heightAt(x, z), yaw, alive: true, ghost: true, npc: true, state: 'npc' };
    person.place(n.x, n.y, n.z, yaw);
    person.play(clip, { fade: 0 });
    this.list.push(n);
    return n;
  }

  removeNpc(n) {
    const i = this.list.indexOf(n);
    if (i >= 0) this.list.splice(i, 1);
    this.g.people.release(n.person);
    n.person = null;
  }

  // ------------------------------------------------------------------ reactions
  scare(x, z, r = 22, dur = 7) {
    if (!Number.isFinite(x + z)) return;
    for (const d of this.list) {
      if (!d.alive || d.npc) continue;
      const dx = d.x - x, dz = d.z - z;
      if (dx * dx + dz * dz > r * r) continue;
      d.state = 'flee';
      d.t = dur * (0.6 + this.rng() * 0.7);
      d.tx = x; d.tz = z;
    }
  }

  blast(x, z, r, culprit) {
    for (const d of this.list) {
      if (!d.alive || d.npc) continue;
      const dx = d.x - x, dz = d.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist > r) continue;
      this.kill(d, (dx / (dist || 1)) * 7, (dz / (dist || 1)) * 7, 6, culprit);
    }
  }

  kill(d, vx, vz, vy, culprit) {
    if (!d.alive) return;
    d.alive = false;
    d.state = 'dead';
    d.t = 0;
    d.vx = vx; d.vz = vz; d.vy = vy;
    d.air = true;
    d.yaw = Math.atan2(vx, vz);
    d.person.play('fall', { fade: 0.08 });
    this.g.fx.dust(d.x, d.y + 0.6, d.z, 3, 0.7);
    this.g.audio.thump(0.5, d.x, d.z);
    if (culprit) this.g.police.crime('killPed', d.x, d.z);
    this.g.stats.pedsDown++;
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.g, w = this.world, p = g.player;
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 0.3;
      let alive = 0;
      for (const d of this.list) if (d.alive && !d.npc) alive++;
      if (alive < MAX) this._spawn();
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i];
      if (d.npc) { d.person.update(dt); continue; }
      // a walker with a broken position would poison everything it touches: drop it
      if (!Number.isFinite(d.x + d.z + d.y + d.vx + d.vz)) { this._free(d); this.list.splice(i, 1); continue; }
      const dp = Math.hypot(d.x - p.x, d.z - p.z);
      if (d.alive && (dp > 150 || (dp > 95 && (d.far += dt) > 5 && !g.visible(d.x, 1, d.z)))) { this._free(d); this.list.splice(i, 1); continue; }
      if (d.alive && dp <= 95) d.far = 0;

      if (d.state === 'dead') {
        d.t += dt;
        if (d.air) {
          d.vy -= 22 * dt;
          d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
          d.person.tilt = damp(d.person.tilt, -1.3, 7, dt);
          const gy = w.heightAt(d.x, d.z);
          if (gy < WATER_Y - 0.4 && d.y < WATER_Y - 0.2) {
            g.fx.splash(d.x, d.z, 0.5);
            g.audio.splash(d.x, d.z, 0.5);
            d.gone = true;
          } else if (d.y <= gy) {
            d.y = gy;
            if (d.vy < -7) { d.vy *= -0.25; d.vx *= 0.45; d.vz *= 0.45; g.fx.dust(d.x, d.y, d.z, 2); }
            else { d.air = false; d.vx = d.vz = 0; }
          }
        } else if (d.t > 15) {
          d.y -= dt * 0.35;
          if (d.t > 18) d.gone = true;
        }
        if (d.gone) { this._free(d); this.list.splice(i, 1); continue; }
        const lift = d.air ? 0 : 0.2;
        const off = d.air ? 0 : 0.75;
        d.person.sink = -(lift);
        d.person.place(d.x + Math.sin(d.yaw) * off, d.y, d.z + Math.cos(d.yaw) * off, d.yaw);
        d.person.update(dt);
        continue;
      }

      // hit by a car?
      for (let k = 0; k < cars.length; k++) {
        const c = cars[k];
        if (c.asleep || c.sunk || c.inWater) continue;
        const dx = d.x - c.x, dz = d.z - c.z;
        if (dx > 4 || dx < -4 || dz > 4 || dz < -4) continue;
        if (Math.abs(c.y - d.y) > 1.3) continue;
        c.toLocal(d.x, d.z, _o);
        if (Math.abs(_o.x) > c.vis.hx + 0.3 || Math.abs(_o.z) > c.vis.hz + 0.3) continue;
        const sp = Math.hypot(c.vx, c.vz);
        if (sp < 1.2) continue;
        const culprit = c.isPlayer ? p : null;
        if (sp > 3.6) {
          this.kill(d, c.vx * 0.85, c.vz * 0.85, 3.5 + sp * 0.16, culprit);
          g.peds.scare(d.x, d.z, 26, 8);
        } else {
          d.x += c.vx * dt * 1.2; d.z += c.vz * dt * 1.2;
          if (d.state !== 'flee') { d.state = 'flee'; d.t = 5; d.tx = c.x - c.vx; d.tz = c.z - c.vz; }
          if (culprit && g.time - d.hitT > 2) { d.hitT = g.time; g.police.crime('hitPed', d.x, d.z); }
        }
        break;
      }
      if (!d.alive) continue;

      // the player bumps into people
      if (!p.car && p.alive) {
        const dx = d.x - p.x, dz = d.z - p.z;
        const dd = dx * dx + dz * dz;
        if (dd < 0.36 && dd > 1e-6 && Math.abs(d.y - p.y) < 1) { const l = Math.sqrt(dd); d.x += (dx / l) * (0.6 - l) * 0.5; d.z += (dz / l) * (0.6 - l) * 0.5; }
      }

      let moving = 0;
      if (d.state === 'wait') {
        d.t += dt;
        if (w.lightState(d.link.node, d.link.axis) === 'g' || d.t > 30) {
          d.state = 'walk';
          d.route = d.link.via ? [...d.link.via, d.link.to] : [d.link.to];
          d.ri = 0;
        }
      } else if (d.state === 'idle') {
        d.t -= dt;
        if (d.t <= 0) this._arrive(d);               // pick a new way out of this corner
      } else if (d.state === 'flee') {
        d.t -= dt;
        let dx = d.x - d.tx, dz = d.z - d.tz;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        if (d.t <= 0 || l > 60) {
          const cn = this.nearestCorner(d.x, d.z);
          d.state = 'walk';
          d.corner = cn; d.prev = null; d.route = [cn]; d.ri = 0; d.link = null;
        } else {
          d.yaw += angDiff(d.yaw, Math.atan2(dx, dz)) * Math.min(1, 9 * dt);
          d.x += dx * 4.7 * dt; d.z += dz * 4.7 * dt;
          moving = 4.7;
        }
      } else {
        const tgt = d.route[d.ri];
        if (!tgt) { this._arrive(d); continue; }
        const dx = tgt.x - d.x, dz = tgt.z - d.z;
        const l = Math.hypot(dx, dz);
        if (l < 0.5) {
          d.ri++;
          if (d.ri >= d.route.length) this._arrive(d);
        } else {
          d.yaw += angDiff(d.yaw, Math.atan2(dx, dz)) * Math.min(1, 9 * dt);
          const sp = d.link && d.link.kind === 'cross' ? d.speed * 1.2 : d.speed;
          d.x += (dx / l) * sp * dt; d.z += (dz / l) * sp * dt;
          moving = sp;
        }
      }

      w.resolveCircle(d.x, d.z, 0.28, d.y + 0.6, _o);
      d.x = _o.x; d.z = _o.z;
      d.y = w.heightAt(d.x, d.z);
      if (d.y < WATER_Y - 0.6) { d.alive = false; d.state = 'dead'; d.t = 0; d.air = false; d.person.play('fall'); g.fx.splash(d.x, d.z, 0.4); }
      if (d.state === 'flee') d.person.play('sprint', { rate: 1.05 });
      else if (d.state === 'walk') d.person.locomote(moving, false);
      else if (d.state === 'wait' || d.state === 'idle') d.person.play('idle');
      d.person.place(d.x, d.y, d.z, d.yaw);
      d.person.update(dt);
    }
  }

  _arrive(d) {
    const cn = d.corner, rng = this.rng;
    if (rng() < 0.1) {
      d.state = 'idle';
      d.t = 3 + rng() * 7;
      d.person.play(IDLE_CLIPS[(rng() * IDLE_CLIPS.length) | 0], { fade: 0.25 });
      return;
    }
    let opts = cn.links.filter((l) => l.to !== d.prev);
    if (!opts.length) opts = cn.links;
    let tot = 0;
    for (const l of opts) tot += l.kind === 'cross' ? 1.5 : 1;
    let r = rng() * tot, pick = opts[0];
    for (const l of opts) { r -= l.kind === 'cross' ? 1.5 : 1; if (r <= 0) { pick = l; break; } }
    d.prev = cn;
    d.corner = pick.to;
    d.link = pick;
    d.ri = 0;
    if (pick.kind === 'cross' && pick.node && this.world.lightState(pick.node, pick.axis) !== 'g') {
      d.state = 'wait';
      d.t = 0;
      d.route = [pick.to];
    } else {
      d.state = 'walk';
      d.route = pick.via ? [...pick.via, pick.to] : [pick.to];
    }
  }
}

export { clamp };
