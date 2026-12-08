// The player: Juno on foot (walk / sprint / jump / swim), in a car, and the cameras that follow her.
import { clamp, damp, angDiff } from './util.js';
import { WATER_Y, BOUNDS } from './config.js';
import { cars } from './vehicle.js';
import { SURF } from './world.js';

const R = 0.32;
const WALK = 2.4, SPRINT = 5.6, SWIM = 2.3;
const FLOAT_Y = WATER_Y - 1.05;          // feet height while swimming
const _o = { x: 0, z: 0 }, _l = { x: 0, z: 0 };

export class Player {
  constructor(game, person) {
    this.g = game;
    this.person = person;
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.grounded = true;
    this.swimming = false;
    this.health = 100;
    this.alive = true;
    this.car = null;
    this.lastCar = null;
    this.camYaw = 0; this.camPitch = 0.3; this.camK = 1;
    this.carCam = 0;
    this.lastMouse = 9;
    this.hurtT = 99;
    this.stepD = 0;
    this.prompt = null;
    this.nearCar = null;
    this.moving = 0;
  }

  teleport(x, z, yaw = 0) {
    const w = this.g.world;
    this.x = x; this.z = z; this.yaw = yaw; this.camYaw = yaw;
    this.y = Math.max(w.heightAt(x, z), FLOAT_Y);
    this.vx = this.vz = this.vy = 0;
    this.grounded = true;
    this.swimming = this.y <= FLOAT_Y + 0.01;
    this.person.tilt = 0; this.person.roll = 0; this.person.sink = 0;
    this.person.play('idle', { restart: true, fade: 0 });
    this.person.place(this.x, this.y, this.z, this.yaw);
  }

  // ------------------------------------------------------------------ damage
  damage(amount, by = null) {
    if (!this.alive || amount <= 0 || this.g.god) return;
    this.health -= amount;
    this.hurtT = 0;
    this.g.gfx.addShake(clamp(amount / 70, 0.08, 0.6));
    this.g.hud.flash('#c8102e', clamp(amount / 90, 0.12, 0.45));
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      if (this.car) this.exit(true);
      this.person.play('die', { once: true, fade: 0.1 });
      this.g.onPlayerDown('wasted', by);
    }
  }

  onCarExploded() {
    if (this.car) this.damage(500, 'explosion');
  }

  // ------------------------------------------------------------------ cars
  findCar() {
    let best = null, bd = 3.3;
    for (const c of cars) {
      if (c.sunk || c.inWater || c.wreck || c.locked) continue;
      if (Math.abs(c.y - this.y) > 1.6) continue;
      c.toLocal(this.x, this.z, _l);
      const ex = Math.max(0, Math.abs(_l.x) - c.vis.hx), ez = Math.max(0, Math.abs(_l.z) - c.vis.hz);
      const d = Math.hypot(ex, ez);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  enter(car) {
    const g = this.g;
    if (!car || this.car || !this.alive) return false;
    const hadDriver = !!car.driver;
    if (car.driver === g.traffic) g.traffic.eject(car);
    else if (car.driver === g.police) g.police.eject(car);
    else if (car.driver) car.driver = null;
    if (car.cop) g.police.crime('copCarTheft', car.x, car.z);
    else if (hadDriver) g.police.crime('carjack', car.x, car.z);
    else g.police.crime('stealSeen', car.x, car.z);
    if (car.parkSpot) { car.parkSpot.taken = null; car.parkSpot = null; }
    car.driver = null;
    car.isPlayer = true;
    car.occupied = true;
    car.asleep = false;
    car.still = 0;
    this.car = car;
    this.lastCar = car;
    this.person.setVisible(false);
    this.swimming = false;
    g.audio.door();
    g.stats.stolen++;
    g.onEnterCar(car);
    return true;
  }

  exit(force = false) {
    const car = this.car;
    if (!car) return false;
    const g = this.g, w = g.world;
    const sp = Math.abs(car.speed);
    let spot = null;
    for (const [lx, lz] of [[car.vis.hx + 0.8, 0], [-(car.vis.hx + 0.8), 0], [0, -(car.vis.hz + 0.9)], [0, car.vis.hz + 0.9]]) {
      car.local(lx, lz, _o);
      const gy = w.heightAt(_o.x, _o.z);
      if (Math.abs(gy - car.y) > 1.3 || gy < FLOAT_Y) continue;
      if (w.segmentBlocked(car.x, car.z, _o.x, _o.z, 0.7)) continue;
      spot = { x: _o.x, z: _o.z, y: gy };
      break;
    }
    if (!spot) {
      if (!force) return false;
      spot = { x: car.x, z: car.z, y: car.y + car.vis.height * 0.6 };
    }
    this.x = spot.x; this.z = spot.z; this.y = spot.y;
    this.yaw = car.yaw;
    this.camYaw = car.yaw;
    this.vx = car.vx * 0.4; this.vz = car.vz * 0.4; this.vy = 0;
    this.grounded = spot.y <= w.heightAt(spot.x, spot.z) + 0.05;
    this.swimming = false;
    car.isPlayer = false;
    car.occupied = false;
    car.gas = 0; car.steerIn = 0; car.handbrake = 0; car.brake = sp > 2 ? 0 : 0.6;
    this.car = null;
    this.person.setVisible(true);
    this.person.tilt = 0; this.person.sink = 0;
    this.person.play('idle', { fade: 0 });
    this.person.place(this.x, this.y, this.z, this.yaw);
    if (sp > 7) this.damage((sp - 7) * 2.4, 'bail');
    g.audio.door();
    g.onExitCar(car);
    return true;
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.g, inp = g.input;
    this.hurtT += dt;
    if (this.alive && this.hurtT > 7 && this.health < 60) this.health = Math.min(60, this.health + 5 * dt);
    this.prompt = null;
    const wantEnter = inp.hit('KeyF', 'Enter', 'NumpadEnter') || inp.padHit(3);
    if (!this.alive) { this.person.update(dt); if (!g.cutscene) this._cameraFoot(dt); return; }
    if (g.controlsLocked) {
      // cutscenes drive the camera; just keep our position glued to the car
      const c = this.car;
      if (c) { this.x = c.x; this.y = c.y; this.z = c.z; this.yaw = c.yaw; this.vx = c.vx; this.vz = c.vz; this.camYaw = c.yaw; }
      if (!g.cutscene) this._cameraFoot(dt);
      return;
    }

    if (this.car) {
      const car = this.car;
      if (car.dead || car.wreck || car.inWater) this.exit(true);
      else {
        car.gas = inp.gas - inp.reverse;
        car.steerIn = inp.steer;
        car.handbrake = inp.handbrake ? 1 : 0;
        car.brake = 0;
        this.x = car.x; this.y = car.y; this.z = car.z; this.yaw = car.yaw;
        this.vx = car.vx; this.vz = car.vz;
        this.camYaw = car.yaw;
        if (car.hp < car.maxHp * 0.3) this.prompt = '<kbd>F</kbd> bail out — the engine is dying';
        else if (Math.abs(car.speed) < 1) this.prompt = '<kbd>F</kbd> get out';
        if (inp.hit('KeyC') || inp.padHit(2)) this.carCam = (this.carCam + 1) % 3;
        if (wantEnter) this.exit(false);
        this._cameraCar(dt);
        return;
      }
    }
    this._foot(dt);
    if (!this.car) {
      this.nearCar = this.findCar();
      if (this.nearCar) {
        const c = this.nearCar;
        this.prompt = `<kbd>F</kbd> ${c.driver ? 'carjack' : 'steal'} the ${c.spec.label}`;
        if (wantEnter) this.enter(c);
      }
      this._cameraFoot(dt);
    }
  }

  _foot(dt) {
    const g = this.g, inp = g.input, w = g.world;
    this.lastMouse += dt;
    if (inp.locked) {
      if (inp.mouseDX || inp.mouseDY) this.lastMouse = 0;
      this.camYaw -= inp.mouseDX * 0.0026;
      this.camPitch = clamp(this.camPitch + inp.mouseDY * 0.0022, -0.3, 1.15);
    }
    if (inp.usingPad) {
      if (inp.pad.rx || inp.pad.ry) this.lastMouse = 0;
      this.camYaw -= inp.pad.rx * 2.6 * dt;
      this.camPitch = clamp(this.camPitch + inp.pad.ry * 1.7 * dt, -0.3, 1.15);
    }

    let mx = inp.moveX, my = inp.moveY;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const sprint = inp.down('ShiftLeft', 'ShiftRight') || (inp.usingPad && inp.pad.buttons.has(1));
    const speed = this.swimming ? SWIM : sprint ? SPRINT : WALK;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const dx = fx * my - fz * mx, dz = fz * my + fx * mx;
    const moving = ml > 0.05;
    const k = this.grounded || this.swimming ? 13 : 2.2;
    this.vx = damp(this.vx, moving ? dx * speed : 0, k, dt);
    this.vz = damp(this.vz, moving ? dz * speed : 0, k, dt);
    if (moving) this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, 13 * dt);
    this.moving = Math.hypot(this.vx, this.vz);

    if (inp.hit('Space') && this.grounded && !this.swimming) { this.vy = 6.6; this.grounded = false; g.audio.step(); }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.x = clamp(this.x, BOUNDS.x0 + 1, BOUNDS.x1 - 1);
    this.z = clamp(this.z, BOUNDS.z0 + 1, BOUNDS.z1 - 1);
    w.resolveCircle(this.x, this.z, R, this.swimming ? 1.35 : this.y + 0.45, _o);
    this.x = _o.x; this.z = _o.z;

    // cars are solid
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.sunk || c.inWater) continue;
      const ddx = this.x - c.x, ddz = this.z - c.z;
      if (ddx > 6 || ddx < -6 || ddz > 6 || ddz < -6) continue;
      if (Math.abs(c.y - this.y) > 1.6) continue;
      c.toLocal(this.x, this.z, _l);
      const ex = c.vis.hx + R, ez = c.vis.hz + R;
      if (Math.abs(_l.x) >= ex || Math.abs(_l.z) >= ez) continue;
      const px = ex - Math.abs(_l.x), pz = ez - Math.abs(_l.z);
      let lx = _l.x, lz = _l.z;
      if (px < pz) lx = (lx < 0 ? -1 : 1) * ex; else lz = (lz < 0 ? -1 : 1) * ez;
      c.local(lx, lz, _o);
      this.x = _o.x; this.z = _o.z;
      const sp = Math.hypot(c.vx, c.vz);
      if (sp > 3.2 && !c.isPlayer && this.hurtT > 0.6) {
        this.vx = c.vx * 0.9; this.vz = c.vz * 0.9; this.vy = 3.5; this.grounded = false;
        this.damage((sp - 2) * 3.4, 'car');
        g.audio.thump(0.6);
      }
    }

    // ground / water
    const gy = w.heightAt(this.x, this.z);
    const deep = gy < FLOAT_Y - 0.02;
    if (this.swimming) {
      this.y = damp(this.y, FLOAT_Y, 6, dt);
      this.vy = 0;
      if (!deep) { this.swimming = false; this.grounded = true; this.person.sink = 0; this.person.play('jump', { fade: 0.1 }); }
    } else if (this.grounded) {
      if (deep) {
        this.swimming = true; this.grounded = false; this.vy = 0;
        if (this.y < WATER_Y) { g.fx.splash(this.x, this.z, 0.5); g.audio.splash(this.x, this.z, 0.5); }
      } else if (gy < this.y - 0.55) { this.grounded = false; this.vy = 0; }
      else this.y = damp(this.y, gy, 22, dt);
    } else {
      this.vy -= 22 * dt;
      this.y += this.vy * dt;
      if (this.y <= gy || (deep && this.y <= FLOAT_Y)) {
        if (deep) {
          this.swimming = true; this.vy = 0;
          g.fx.splash(this.x, this.z, 0.6); g.audio.splash(this.x, this.z, 0.6);
        } else {
          this.y = gy;
          if (this.vy < -13) this.damage((-this.vy - 13) * 5, 'fall');
          if (this.vy < -6) { g.audio.thump(0.35); g.fx.dust(this.x, this.y, this.z, 2); }
          this.vy = 0;
          this.grounded = true;
        }
      }
    }

    // animation
    const p = this.person;
    if (this.swimming) {
      p.sink = 0.12;
      p.play(this.moving > 0.4 ? 'sprint' : 'idle', { rate: 0.5 });
      this.stepD = 0;
    } else {
      p.sink = 0;
      if (!this.grounded) p.play(this.vy > 0.5 ? 'jump' : 'fall');
      else {
        p.locomote(this.moving, sprint);
        this.stepD += this.moving * dt;
        if (this.stepD > (sprint ? 2.5 : 1.6)) { this.stepD = 0; g.audio.step(w.surfaceAt(this.x, this.z) === SURF.wood ? 1 : 0); }
      }
    }
    p.place(this.x, this.y, this.z, this.yaw);
    p.update(dt);
  }

  // ------------------------------------------------------------------ cameras
  _cameraFoot(dt) {
    const g = this.g, gfx = g.gfx, w = g.world;
    if (this.lastMouse > 1.4 && this.moving > 0.6) this.camYaw += angDiff(this.camYaw, this.yaw) * Math.min(1, 1.5 * dt);
    const ty = this.swimming ? WATER_Y + 1.0 : this.y + 1.55;
    const dist = 4.5;
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    let k = 1;
    while (k > 0.3) {
      const bx = this.x - Math.sin(this.camYaw) * cp * dist * k, bz = this.z - Math.cos(this.camYaw) * cp * dist * k;
      if (!w.segmentBlocked(this.x, this.z, bx, bz, 2.0)) break;
      k -= 0.15;
    }
    this.camK = damp(this.camK, k, 10, dt);
    gfx.orbit(this.x, ty, this.z, this.camYaw, this.camPitch, dist * this.camK, dt);
    const gy = w.heightAt(gfx.camera.position.x, gfx.camera.position.z);
    if (gfx.camera.position.y < gy + 0.35) gfx.camera.position.y = gy + 0.35;
  }

  _cameraCar(dt) {
    const g = this.g, gfx = g.gfx, w = g.world, car = this.car;
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    if (this.carCam === 2) {
      gfx.camera.position.set(car.x + s * 0.3, car.y + car.vis.height * 0.78 + 0.3, car.z + c * 0.3);
      if (Math.abs(gfx.camera.fov - 72) > 0.05) { gfx.camera.fov = 72; gfx.camera.updateProjectionMatrix(); }
      gfx.camera.lookAt(car.x + s * 20, car.y + 1.0 + car.pitch * 10, car.z + c * 20);
      return;
    }
    const far = this.carCam === 1 ? 1.75 : 1;
    const floor = Math.max(w.heightAt(car.x - s * 6.5, car.z - c * 6.5), w.heightAt(car.x - s * 3, car.z - c * 3), car.y - 0.6);
    gfx.chase({ x: car.x, y: car.y, z: car.z, yaw: car.yaw, speed: car.speed, vmax: car.spec.vmax, reverse: false }, dt, {
      dist: far, height: far, floor,
      blocked: (x0, z0, x1, z1) => w.segmentBlocked(x0, z0, x1, z1, 2.4),
    });
  }
}
