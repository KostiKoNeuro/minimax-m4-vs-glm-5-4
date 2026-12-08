// The law: heat → wanted stars, patrol cars that hunt the player along the road graph, officers on foot,
// arrests, gunfire, the helicopter and the tractor unit they bring out when you really annoy them.
import * as THREE from 'three';
import { WANTED, WATER_Y } from './config.js';
import { clamp, damp, mulberry32, angDiff } from './util.js';
import { cars } from './vehicle.js';
import { Hunter } from './hunter.js';
import { COP } from './people.js';

const _o = { x: 0, z: 0 };

export class Police {
  constructor(game) {
    this.g = game;
    this.world = game.world;
    this.rng = mulberry32(911);
    this.heat = 0;
    this.stars = 0;
    this.mode = '';               // '' | 'hunted' (they can see you) | 'search' (lost sight, stars blink and cool down)
    this.seenT = 99;
    this.coolT = 0;
    this.locked = false;          // a mission keeps the wanted level from cooling down
    this.frozen = false;          // cutscenes: nothing moves
    this.hunter = new Hunter(game, {
      soft: 0.75, dealt: 0.4, speedK: 0.92, seed: 911,
      onHold: (car) => this._deploy(car),
      onDrop: (car) => { car.siren = false; if (car.ai && car.ai.officer) car.ai.officer.car = null; },
    });
    this.cars = this.hunter.cars;
    this.officers = [];
    this.heli = { active: false, x: 0, y: 80, z: 0, tx: 0, ty: 0, tz: 0, a: 0, mesh: null, rotor: null, tailRotor: null, fireT: 0, leaveT: 0 };
    this.bust = 0;
    this.spawnT = 0;
    this.pending = [];
    this.shotT = 0;
    this._buildHeli();
  }

  // ------------------------------------------------------------------ wanted level
  crime(type, x, z, mult = 1) {
    const g = this.g;
    const base = WANTED.crime[type];
    if (base === undefined || g.cutscene || g.state !== 'play') return;
    if (this.immune) return;
    const seen = this._witnessed(x, z);
    this.pending.push({ t: seen ? 0 : 1.4 + this.rng() * 1.2, heat: base * mult * (seen ? 1 : 0.7) });
  }

  /** Scripted wanted level (mission beats). */
  setWanted(n, locked = true) {
    this.heat = n > 0 ? WANTED.thresholds[n] + 0.05 : 0;
    this.pending.length = 0;
    this.locked = locked;
    if (n > 0) { this.mode = 'hunted'; this.seenT = 0; this.coolT = 0; }
    this._syncStars();
  }

  clear() {
    this.heat = 0;
    this.pending.length = 0;
    this.locked = false;
    this.bust = 0;
    if (this.stars > 0) { this.stars = 0; this.g.onWanted?.(0); }
    this.mode = '';
    this.seenT = 99;
    for (const c of this.cars) { if (c.ai) { c.ai.leave = true; c.ai.pts = null; } c.siren = false; }
    for (const o of this.officers) if (o.active && o.state === 'chase') o.state = 'return';
  }

  _syncStars() {
    let s = 0;
    for (let i = 1; i < WANTED.thresholds.length; i++) if (this.heat >= WANTED.thresholds[i]) s = i;
    if (s > this.stars) {
      this.stars = s;
      this.coolT = 0;
      this.mode = 'hunted';
      this.seenT = 0;
      this.g.onWanted?.(s);
    }
  }

  _witnessed(x, z) {
    const g = this.g, w = this.world;
    if (this.heli.active && Math.hypot(this.heli.x - x, this.heli.z - z) < 170) return true;
    for (const c of this.cars) {
      if (c.dead || c.inWater) continue;
      if (Math.hypot(c.x - x, c.z - z) < 130 && !w.segmentBlocked(c.x, c.z, x, z, 2.0)) return true;
    }
    for (const o of this.officers) if (o.active && o.state !== 'dead' && Math.hypot(o.x - x, o.z - z) < 60) return true;
    for (const d of g.peds.list) if (d.alive && !d.npc && Math.hypot(d.x - x, d.z - z) < 30) return true;
    return false;
  }

  // ------------------------------------------------------------------ fleet
  _adopt(car) {
    car.cop = true;
    car.siren = true;
    this.hunter.adopt(car);
  }

  _spawnCar(kind) {
    const g = this.g, w = this.world, p = g.player, rng = this.rng;
    const pn = w.nearestNode(p.x, p.z);
    const pv = Math.hypot(p.vx, p.vz) || 1;
    let best = null, bs = Infinity;
    for (const n of w.nodes) {
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < 105 || d > 200 || n === pn) continue;
      const ahead = ((n.x - p.x) * p.vx + (n.z - p.z) * p.vz) / (d * pv);
      const score = d * (1.15 - 0.45 * ahead) + rng() * 30;
      if (score < bs) { bs = score; best = n; }
    }
    if (!best) return null;
    const path = w.findPath(best.id, pn.id, this.hunter._blocked);
    const next = path && path.length > 1 ? w.byId[path[1]] : best;
    const dx = Math.sign(next.x - best.x), dz = Math.sign(next.z - best.z);
    const x = best.x + dx * 16, z = best.z + dz * 16;
    if (g.visible(x, 1, z) && Math.hypot(x - p.x, z - p.z) < 165) return null;
    for (const c of cars) if (Math.hypot(c.x - x, c.z - z) < 11) return null;
    const car = g.fleet.add(kind, { x, z, yaw: Math.atan2(dx, dz) });
    this._adopt(car);
    return car;
  }

  _manage(dt) {
    const g = this.g, p = g.player;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.dead || c.wreck || c.inWater || c.sunk) { this.hunter.drop(c); continue; }
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      const ai = c.ai;
      if (this.stars === 0) {
        ai.far += dt;
        if (d > 330 || (d > 110 && !g.visible(c.x, 1, c.z)) || ai.far > 16) { this.hunter.drop(c); g.fleet.remove(c); }
      } else {
        ai.far = 0; ai.leave = false;
        c.siren = true;
        if (d > 270) { this.hunter.drop(c); g.fleet.remove(c); }
      }
    }
    if (this.stars === 0) return;
    const want = WANTED.maxCars[this.stars];
    this.spawnT -= dt;
    if (this.spawnT > 0 || this.cars.length >= want) return;
    this.spawnT = this.cars.length < 2 ? 0.5 : 1.5;
    // take over an ambient patrol car first
    const amb = g.traffic.cars.find((c) => c.name === 'police' && !c.isPlayer && !c.mission
      && Math.hypot(c.x - p.x, c.z - p.z) < 170 && Math.hypot(c.x - p.x, c.z - p.z) > 25);
    if (amb) { g.traffic.handOver(amb, this); this._adopt(amb); return; }
    const kind = this.stars >= 5 && !this.cars.some((c) => c.name === 'tractor-police') ? 'tractor-police' : 'police';
    this._spawnCar(kind);
  }

  // ------------------------------------------------------------------ officers on foot
  _spawnOfficer(x, z, car) {
    const person = this.g.people.take(COP);
    if (!person) return null;
    const o = {
      active: true, person, x, z, y: this.world.heightAt(x, z), yaw: 0, car, state: 'chase', fireT: 0.5 + this.rng(),
      vx: 0, vy: 0, vz: 0, air: false, t: 0, far: 0, gone: false,
    };
    person.play('idle', { fade: 0 });
    person.place(o.x, o.y, o.z, 0);
    this.officers.push(o);
    return o;
  }

  _deploy(car) {
    if (!car.ai || car.ai.officer) return;
    car.local(car.vis.hx + 0.9, 0.2, _o);
    const o = this._spawnOfficer(_o.x, _o.z, car);
    if (!o) return;
    o.yaw = car.yaw;
    car.ai.officer = o;
  }

  /** The player just carjacked one of our cars: the officer ends up on the pavement, and not happy. */
  eject(car) {
    const ai = car.ai;
    const o = ai && ai.officer;
    if (o) o.car = null;
    this.hunter.drop(car);
    car.cop = false;
    if (!o) {
      car.local(car.vis.hx + 0.9, 0.2, _o);
      this._spawnOfficer(_o.x, _o.z, null);
    }
  }

  _removeOfficer(o) {
    const i = this.officers.indexOf(o);
    if (i >= 0) this.officers.splice(i, 1);
    if (o.car && o.car.ai && o.car.ai.officer === o) o.car.ai.officer = null;
    o.active = false;
    if (o.person) { this.g.people.release(o.person); o.person = null; }
  }

  _kill(o, vx, vz, vy, culprit) {
    if (o.state === 'dead') return;
    o.state = 'dead';
    o.t = 0; o.air = true; o.gone = false;
    o.vx = vx; o.vz = vz; o.vy = vy;
    o.yaw = Math.atan2(vx, vz);
    o.person.play('fall', { fade: 0.08 });
    this.g.fx.dust(o.x, o.y + 0.6, o.z, 3, 0.7);
    this.g.audio.thump(0.5, o.x, o.z);
    if (culprit) this.crime('hitCop', o.x, o.z, 1.4);
  }

  blast(x, z, r, culprit) {
    for (const o of this.officers) {
      if (o.state === 'dead') continue;
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
      if (d > r) continue;
      this._kill(o, (dx / (d || 1)) * 8, (dz / (d || 1)) * 8, 6.5, culprit);
    }
  }

  _officers(dt) {
    const g = this.g, p = g.player, w = this.world;
    const pv = Math.hypot(p.vx, p.vz);
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i];
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1;
      if (o.state === 'dead') {
        o.t += dt;
        if (o.air) {
          o.vy -= 22 * dt;
          o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
          o.person.tilt = damp(o.person.tilt, -1.3, 7, dt);
          const gy = w.heightAt(o.x, o.z);
          if (gy < WATER_Y - 0.4 && o.y < WATER_Y - 0.3) { g.fx.splash(o.x, o.z, 0.6); o.gone = true; }
          else if (o.y <= gy) {
            o.y = gy;
            if (o.vy < -7) { o.vy *= -0.25; o.vx *= 0.45; o.vz *= 0.45; } else { o.air = false; o.vx = o.vz = 0; }
          }
        }
        o.person.sink = o.air ? 0 : -0.2;
        o.person.place(o.x + (o.air ? 0 : Math.sin(o.yaw) * 0.75), o.y, o.z + (o.air ? 0 : Math.cos(o.yaw) * 0.75), o.yaw);
        o.person.update(dt);
        if (o.gone || o.t > 16) this._removeOfficer(o);
        continue;
      }
      // run over?
      let hit = false;
      for (const c of cars) {
        if (c.asleep || c.inWater || c.sunk || Math.abs(c.y - o.y) > 1.3) continue;
        const ex = c.x - o.x, ez = c.z - o.z;
        if (ex > 4 || ex < -4 || ez > 4 || ez < -4) continue;
        c.toLocal(o.x, o.z, _o);
        if (Math.abs(_o.x) > c.vis.hx + 0.3 || Math.abs(_o.z) > c.vis.hz + 0.3) continue;
        const sp = Math.hypot(c.vx, c.vz);
        if (sp < 3.2) continue;
        this._kill(o, c.vx * 0.85, c.vz * 0.85, 3.5 + sp * 0.16, c.isPlayer ? p : null);
        hit = true;
        break;
      }
      if (hit) continue;

      if (this.stars === 0 || !p.alive || (p.car && pv > 7) || d > 36) o.state = 'return';
      let sp = 0;
      if (o.state === 'chase') {
        const los = d < 30 && !w.segmentBlocked(o.x, o.z, p.x, p.z, 1.4);
        if (this.stars >= 2 && los && d < 16) {
          // stand and shoot
          o.yaw += angDiff(o.yaw, Math.atan2(dx, dz)) * Math.min(1, 10 * dt);
          o.person.play('holding-right');
          o.fireT -= dt;
          if (o.fireT <= 0) { o.fireT = 0.45 + this.rng() * 0.7; this._fire(o.x, o.y + 1.25, o.z, d); }
        } else if (d > 1.5) {
          o.yaw += angDiff(o.yaw, Math.atan2(dx, dz)) * Math.min(1, 10 * dt);
          sp = 5.3;
          o.x += (dx / d) * sp * dt; o.z += (dz / d) * sp * dt;
          o.person.play('sprint', { rate: 1.05 });
        } else o.person.play('idle');
      } else {
        const car = o.car && !o.car.dead && !o.car.wreck && !o.car.isPlayer && this.cars.includes(o.car) ? o.car : null;
        if (!car) {
          o.far += dt;
          o.person.play('idle');
          if ((o.far > 2.5 && !g.visible(o.x, 1, o.z)) || o.far > 14) { this._removeOfficer(o); continue; }
        } else {
          const cx = car.x - o.x, cz = car.z - o.z, cd = Math.hypot(cx, cz) || 1;
          if (cd < 2.4) { this._removeOfficer(o); continue; }
          o.yaw += angDiff(o.yaw, Math.atan2(cx, cz)) * Math.min(1, 10 * dt);
          sp = 5.3;
          o.x += (cx / cd) * sp * dt; o.z += (cz / cd) * sp * dt;
          o.person.play('sprint', { rate: 1.05 });
        }
      }
      w.resolveCircle(o.x, o.z, 0.3, o.y + 0.6, _o);
      o.x = _o.x; o.z = _o.z;
      o.y = w.heightAt(o.x, o.z);
      if (o.y < WATER_Y - 0.7) { g.fx.splash(o.x, o.z, 0.5); this._removeOfficer(o); continue; }
      o.person.place(o.x, o.y, o.z, o.yaw);
      o.person.update(dt);
    }
  }

  // ------------------------------------------------------------------ gunfire / arrest
  _fire(x, y, z, d) {
    const g = this.g, p = g.player;
    const dx = p.x - x, dz = p.z - z, l = Math.hypot(dx, dz) || 1;
    g.fx.muzzle(x + (dx / l) * 0.6, y, z + (dz / l) * 0.6, dx / l, dz / l);
    g.audio.gun(x, z);
    const pv = Math.hypot(p.vx, p.vz);
    const hit = clamp(0.5 - d / 80 - pv / 55, 0.05, 0.45);
    if (this.rng() < hit) p.damage(4 + this.rng() * 5, 'cop');
    g.peds.scare(p.x, p.z, 20, 4);
  }

  _carFire(dt) {
    if (this.stars < 3) return;
    this.shotT -= dt;
    if (this.shotT > 0) return;
    this.shotT = 0.5 + this.rng() * 0.6;
    const p = this.g.player, w = this.world;
    for (const c of this.cars) {
      if (c.dead || c.inWater) continue;
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d > 34 || d < 3) continue;
      if (w.segmentBlocked(c.x, c.z, p.x, p.z, 2.0)) continue;
      this._fire(c.x, c.y + 1.2, c.z, d);
      break;                                   // one shooter per tick
    }
  }

  _arrest(dt) {
    const g = this.g, p = g.player;
    let near = 0;
    if (p.alive && this.stars > 0 && !g.cutscene) {
      const pv = Math.hypot(p.vx, p.vz);
      if (pv < 2.2) {
        for (const o of this.officers) {
          if (o.active && o.state === 'chase' && Math.abs(p.y - o.y) < 1.5 && Math.hypot(p.x - o.x, p.z - o.z) < 2.6) near += 2;
        }
        for (const c of this.cars) {
          if (!c.dead && !c.inWater && Math.abs(c.speed) < 2.5 && Math.hypot(p.x - c.x, p.z - c.z) < 6.5) near += 1;
        }
      }
    }
    if (near > 0) this.bust += dt * (0.24 + 0.09 * Math.min(near, 4));
    else this.bust = Math.max(0, this.bust - dt * 0.6);
    if (this.bust >= 1) { this.bust = 0; g.onPlayerDown('busted', null); }
  }

  // ------------------------------------------------------------------ helicopter
  _buildHeli() {
    const grp = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2a4a, roughness: 0.5, metalness: 0.4 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), dark);
    body.scale.set(1, 0.95, 1.9);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 6.5, 8), dark);
    tail.rotation.x = Math.PI / 2; tail.position.set(0, 0.3, -5.2);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.6, 1.1), dark); fin.position.set(0, 0.9, -8.2);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.8, 6), dark); mast.position.y = 1.6;
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6 });
    const rotor = new THREE.Group(); rotor.position.y = 2.0;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(13, 0.06, 0.42), bladeMat);
    const blade2 = blade.clone(); blade2.rotation.y = Math.PI / 2;
    rotor.add(blade, blade2);
    const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.9, 0.2), bladeMat); tailRotor.position.set(0.3, 0.9, -8.3);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.35, 2.6), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 }));
    stripe.position.y = -0.1;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 6), toneMapped: false }));
    lamp.position.set(0, -1.2, 1.2);
    grp.add(body, tail, fin, mast, rotor, tailRotor, stripe, lamp);
    grp.scale.setScalar(1.25);
    grp.visible = false;
    this.g.gfx.scene.add(grp);
    this.heli.mesh = grp; this.heli.rotor = rotor; this.heli.tailRotor = tailRotor;
  }

  _heli(dt) {
    const g = this.g, p = g.player, h = this.heli;
    const want = this.stars >= 4 && p.alive;
    if (want && !h.active) {
      h.active = true; h.leaveT = 0;
      const a = this.rng() * 6.28;
      h.x = p.x + Math.cos(a) * 150; h.z = p.z + Math.sin(a) * 150; h.y = 85;
      h.tx = p.x; h.ty = p.y; h.tz = p.z;
      h.mesh.visible = true;
      g.hud.toast('<b>HELICOPTER</b> · it can see you from above');
      g.audio.whoosh();
    }
    if (!h.active) return;
    h.rotor.rotation.y += dt * 38;
    h.tailRotor.rotation.x += dt * 50;
    if (want) {
      h.a += dt * 0.3;
      h.x = damp(h.x, p.x + Math.cos(h.a) * 32, 1.1, dt);
      h.z = damp(h.z, p.z + Math.sin(h.a) * 32, 1.1, dt);
      h.y = damp(h.y, 46, 0.8, dt);
      h.tx = damp(h.tx, p.x + p.vx * 0.4, 5, dt);
      h.tz = damp(h.tz, p.z + p.vz * 0.4, 5, dt);
      h.ty = p.y;
      if (this.stars >= 5) {
        h.fireT -= dt;
        if (h.fireT <= 0) { h.fireT = 0.35 + this.rng() * 0.5; this._fire(h.x, h.y - 1.5, h.z, Math.hypot(p.x - h.x, p.z - h.z) * 0.6); }
      }
    } else {
      h.leaveT += dt;
      h.y += dt * 9; h.x += dt * 14; h.z -= dt * 9;
      if (h.leaveT > 7) { h.active = false; h.mesh.visible = false; }
    }
    h.mesh.position.set(h.x, h.y + Math.sin(g.time * 1.7) * 0.4, h.z);
    h.mesh.rotation.set(0.12, Math.atan2(h.tx - h.x, h.tz - h.z), Math.sin(g.time * 1.3) * 0.05, 'YXZ');
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.g, p = g.player, w = this.world;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const c = this.pending[i];
      c.t -= dt;
      if (c.t <= 0) { this.heat = Math.min(12, this.heat + c.heat); this.pending.splice(i, 1); }
    }
    this._syncStars();
    if (this.frozen) return;

    // who can see the player
    let seen = false;
    for (const c of this.cars) {
      if (c.dead || c.inWater) continue;
      if (Math.hypot(c.x - p.x, c.z - p.z) < 130 && !w.segmentBlocked(c.x, c.z, p.x, p.z, 2.0)) { seen = true; break; }
    }
    if (!seen) {
      for (const o of this.officers) {
        if (o.active && o.state !== 'dead' && Math.hypot(o.x - p.x, o.z - p.z) < 55 && !w.segmentBlocked(o.x, o.z, p.x, p.z, 1.4)) { seen = true; break; }
      }
    }
    if (!seen && this.heli.active && Math.hypot(this.heli.x - p.x, this.heli.z - p.z) < 170) seen = true;
    if (seen) { this.seenT = 0; if (this.stars > 0) this.mode = 'hunted'; } else this.seenT += dt;

    // break line of sight and stay hidden: the stars blink and then go out, one by one
    if (this.stars > 0 && !this.locked && p.alive) {
      if (this.seenT > 3) {
        if (this.mode !== 'search') {
          this.mode = 'search';
          this.coolT = 0;
          g.hud.toast('<b>LOST SIGHT</b> · stay out of view to lose them');
        }
        this.coolT += dt;
        if (this.coolT > WANTED.searchTime[this.stars] / this.stars) {
          this.coolT = 0;
          this.stars--;
          this.heat = this.stars ? WANTED.thresholds[this.stars] + 0.05 : 0;
          if (!this.stars) { this.clear(); g.onWanted?.(0); }
          else g.onWanted?.(this.stars);
        }
      }
    }

    this._manage(dt);
    this.hunter.update(dt);
    this._officers(dt);
    this._carFire(dt);
    this._arrest(dt);
    this._heli(dt);
    g.hud.setStars(this.stars, this.mode);
    g.hud.setBusted(this.bust);
  }
}
