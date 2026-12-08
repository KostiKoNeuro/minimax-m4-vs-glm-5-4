// ---------------------------------------------------------------------------
// Player: Nico Reyes. On foot + driving. Camera-relative movement, carjacking.
// ---------------------------------------------------------------------------
const Player = {
  x: 200, z: 142, y: 0, ry: PI, vx: 0, vz: 0, vy: 0, node: null, mixer: null, actions: {},
  health: 100, maxHealth: 100, car: null, driving: false, state: 'foot', onGround: true, sprint: false,
  enterT: 0, enterTarget: null, exitT: 0, dead: false, inGarage: false, money: 0, lastCrime: -10,
  init() {
    const m = Assets.models['char-male-a'];
    this.node = SkeletonUtils.clone(m.scene);
    this.node.scale.setScalar(PED_SCALE);
    Render.scene.add(this.node);
    this.mixer = new THREE.AnimationMixer(this.node);
    for (const clip of m.animations) { const a = this.mixer.clipAction(clip); a.play(); a.enabled = false; a.setEffectiveWeight(0); this.actions[clip.name] = a; }
    this.setAnim('idle');
    this.y = World.groundY(this.x, this.z);
    this.node.position.set(this.x, this.y, this.z);
    this.startX = this.x; this.startZ = this.z;
  },
  setAnim(name, fade = 0.2) {
    if (this.current === name) return;
    const next = this.actions[name] || this.actions.idle; if (!next) return;
    const prev = this.actions[this.current];
    next.reset(); next.enabled = true; next.setEffectiveTimeScale(1); next.setEffectiveWeight(1); next.fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
  },
  teleport(x, z, h, dir = null) {
    const s = World.safeSpot(x, z, 0.45, dir); // never inside a wall
    this.x = s.x; this.z = s.z; this.y = World.groundY(s.x, s.z); if (h !== undefined && h !== null) this.ry = h;
    if (this.driving && this.car) { this.car.x = x; this.car.z = z; this.car.vx = this.car.vz = 0; if (h) this.car.ry = h; }
    this.node.position.set(x, this.y, z);
  },
  state() {
    return { x: +this.x.toFixed(1), z: +this.z.toFixed(1), y: +this.y.toFixed(1), driving: this.driving, car: this.car ? this.car.model : null, health: Math.round(this.health), speed: this.car ? +Math.hypot(this.car.vx, this.car.vz).toFixed(1) : 0, ry: +(this.driving ? this.car.ry : this.ry).toFixed(3), dead: this.dead, anim: this.current, health: Math.round(this.health), stars: Police.stars, heat: +Police.heat.toFixed(2), cops: Police.cars.length, officers: Police.officers.length };
  },
  // nearest enterable car within reach
  nearCar(maxD = 3.4) {
    let best = null, bd = maxD;
    for (const c of Vehicles.all) {
      if (c.dead) continue;
      const dx = c.x - this.x, dz = c.z - this.z, d = Math.hypot(dx, dz);
      const reach = maxD + c.halfL * 0.8;
      if (d < reach && d < bd + c.halfL * 0.5) {
        // must be near the body (not just the corners)
        const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
        const along = Math.abs(dx * fx + dz * fz), side = Math.abs(-dx * fz + dz * fx);
        if (along < c.halfL + 1.6 && side < c.halfW + 1.3) { if (!best || d < bd) { best = c; bd = d; } }
      }
    }
    return best;
  },
  onHitPed(sp) { if (this.health > 0) HUD.flashDamage(0.3); },
  onCarHit(sp) { if (sp > 8) { this.health -= (sp - 8) * 0.6; HUD.flashDamage(0.4); } },
  onCarExploded() { if (this.driving) { this.exitCar(true); this.health -= 35; HUD.flashDamage(1); } },

  enterCar(c, steal) {
    if (this.enterT > 0) return;
    this.enterTarget = c; this.enterT = 0.75;
    this.setAnim(steal ? 'interact-right' : 'pick-up', 0.15);
    if (c.driver && c.driver.ped) { Peds.knockdown(c.driver.ped, Math.sin(c.ry) * 2, Math.cos(c.ry) * 2, 2, 'carjack'); }
    c.parked = false; c.ai = null; c.vx *= 0.2; c.vz *= 0.2;
    if (steal) { Police.reportCrime('carjack', c.kind === 'duchess' ? 0 : 1); }
  },
  finishEnter() {
    const c = this.enterTarget; if (!c) return;
    this.car = c; this.driving = true; Vehicles.playerCar = c; c.driver = this;
    this.node.visible = false; this.enterT = 0; this.enterTarget = null;
    Audio2.door(c.x, c.z); Audio2.engineStart();
    this.setAnim('drive');
    Camera.mode = 'chase';
    if (typeof Mission !== 'undefined' && Mission.onEnterCar) Mission.onEnterCar(c);
  },
  exitCar(force) {
    const c = this.car; if (!c) return;
    this.driving = false; c.driver = null; Vehicles.playerCar = null; this.car = null;
    // place the player on the left side of the car
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    const lx = -fz, lz = fx; // left
    let ex = c.x + lx * (c.halfW + 0.6), ez = c.z + lz * (c.halfW + 0.6);
    // left side first, then the right side, then the nearest free spot (never inside a wall)
    const rxp = c.x - lx * (c.halfW + 0.6), rzp = c.z - lz * (c.halfW + 0.6);
    const spot = World.isFree(ex, ez, 0.4) ? { x: ex, z: ez } : World.isFree(rxp, rzp, 0.4) ? { x: rxp, z: rzp } : World.safeSpot(c.x, c.z, 0.45, [lx, lz], 4);
    this.x = spot.x; this.z = spot.z;
    this.vx = c.vx * 0.2; this.vz = c.vz * 0.2; this.vy = 0;
    this.y = World.groundY(this.x, this.z);
    this.node.visible = true; this.node.position.set(this.x, this.y, this.z); this.ry = c.ry;
    c.hand = true; setTimeout(() => { c.hand = false; }, 400);
    c.throttle = 0; c.brake = 0.3; setTimeout(() => { if (!c.driver) { c.brake = 0; c.vx *= 0.5; c.vz *= 0.5; } }, 300);
    this.setAnim('idle');
    Camera.mode = 'foot';
    Audio2.door(c.x, c.z);
    if (force) { this.vy = 3; }
  },

  update(dt) {
    if (this.dead) { this.mixer.update(dt); return; }
    if (this.enterT > 0) {
      this.enterT -= dt;
      // walk toward the car door
      const c = this.enterTarget; if (c) {
        const fx = Math.sin(c.ry), fz = Math.cos(c.ry); const dx = c.x - fz * (c.halfW + 0.2) - this.x, dz = c.z + fx * (c.halfW + 0.2) - this.z, d = Math.hypot(dx, dz);
        if (d > 0.1) { this.x += dx / d * 3 * dt; this.z += dz / d * 3 * dt; this.ry = Math.atan2(dx, dz); }
      }
      this.node.position.set(this.x, World.groundY(this.x, this.z), this.z); this.node.rotation.y = this.ry;
      this.mixer.update(dt);
      if (this.enterT <= 0) this.finishEnter();
      return;
    }
    if (this.driving) { this.updateDriving(dt); return; }
    this.updateFoot(dt);
  },

  updateFoot(dt) {
    const sp = { x: Input.mouseDX, y: Input.mouseDY }; Input.mouseDX = 0; Input.mouseDY = 0; // consumed here; cleared again at end of frame
    if (Camera.mode === 'foot' && Input.locked) { Camera.yaw -= sp.x * 0.0022; Camera.pitch = clamp(Camera.pitch + sp.y * 0.0022 * (settings.invert === 'on' ? -1 : 1), -0.35, 1.25); }
    // camera-relative movement
    const ax = Input.axis('KeyA', 'KeyD'), az = Input.axis('KeyS', 'KeyW');
    const mag = Math.hypot(ax, az);
    const yaw = Camera.yaw;
    let mx = 0, mz = 0;
    if (mag > 0) { const sx = Math.sin(yaw), cz = Math.cos(yaw); mx = (sx * az - cz * ax) / mag; mz = (cz * az + sx * ax) / mag; }
    this.sprint = Input.down('ShiftLeft') || Input.down('ShiftRight');
    const speed = this.sprint ? 6.8 : 3.4;
    const accel = this.onGround ? 22 : 6;
    this.vx = damp(this.vx, mx * speed * Math.min(1, mag), accel, dt);
    this.vz = damp(this.vz, mz * speed * Math.min(1, mag), accel, dt);
    if (mag > 0) this.ry = damp(this.ry, this.ry + wrapAngle(Math.atan2(mx, mz) - this.ry), 14, dt);
    // jump
    if ((Input.hit('Space')) && this.onGround) { this.vy = 6.5; this.onGround = false; this.setAnim('jump', 0.1); Audio2.jump(); }
    this.vy -= 20 * dt;
    this.x += this.vx * dt; this.z += this.vz * dt; this.y += this.vy * dt;
    // walk off the plateau / pier: fall until ground
    const r = resolveStatic(this.x, this.z, 0.38, RES, this.y, 1.7);
    this.x = r.x; this.z = r.z;
    const g2 = World.groundY(this.x, this.z);
    if (this.y <= g2) {
      if (!this.onGround && this.vy < -7) { Audio2.thud(this.x, this.z); if (this.vy < -14) { this.health -= (-this.vy - 14) * 2; HUD.flashDamage(0.5); } }
      this.y = g2; this.vy = 0; this.onGround = true;
    } else if (this.y > g2 + 0.05) this.onGround = false;
    // water
    if (World.isWater(this.x, this.z) && this.y < 0.2) { this.health = 0; this.die('drown'); }
    // animation
    const sp2 = Math.hypot(this.vx, this.vz);
    if (!this.onGround) this.setAnim(this.vy > 0 ? 'jump' : 'fall', 0.1);
    else if (sp2 > 4.5) this.setAnim('sprint', 0.15);
    else if (sp2 > 0.4) this.setAnim('walk', 0.15);
    else this.setAnim('idle', 0.25);
    // feet
    this.node.position.set(this.x, this.y, this.z); this.node.rotation.y = this.ry;
    this.mixer.update(dt);
    if (this.health < this.maxHealth) this.health = Math.min(this.maxHealth, this.health + dt * 0.8);
    // interact: enter/steal car
    const near = this.nearCar();
    if (near && !near.driver) {
      HUD.prompt((near.parked ? (near.kind === 'duchess' ? 'STEAL' : 'STEAL CAR') : 'ENTER CAR'), 'F');
      if (Input.hit('KeyF') || Input.hit('KeyE')) this.enterCar(near, near.parked);
    } else if (near && near.driver && near.driver.ped) {
      HUD.prompt('CARJACK', 'F');
      if (Input.hit('KeyF') || Input.hit('KeyE')) this.enterCar(near, true);
    } else HUD.prompt(null);
    if (typeof Mission !== 'undefined' && Mission.interact) Mission.interact(near);
  },

  updateDriving(dt) {
    const c = this.car; if (!c) { this.driving = false; return; }
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    const fwd = c.vx * fx + c.vz * fz;
    const steerIn = Input.axis('KeyA', 'KeyD') || Input.axis('ArrowLeft', 'ArrowRight');
    c.steer = damp(c.steer, steerIn * (fwd < -0.5 ? -1 : 1) * (Math.abs(fwd) > 20 ? 0.55 : Math.abs(fwd) > 10 ? 0.75 : 1), 7, dt);
    const throttle = Input.axis('KeyS', 'KeyW') || Input.axis('ArrowDown', 'ArrowUp');
    if (throttle > 0) { c.throttle = throttle; c.brake = 0; c.reverse = false; }
    else if (throttle < 0) { if (fwd > 1) { c.throttle = 0; c.brake = 1; c.reverse = false; } else { c.throttle = 0; c.brake = 0; c.reverse = true; } }
    else { c.throttle = 0; c.brake = 0; c.reverse = false; }
    c.hand = Input.down('Space');
    if (c.hand && fwd > 8) c.brake = Math.max(c.brake, 0.4);
    if (Input.hit('KeyH')) Audio2.horn(c, 1.2);
    Vehicles.stepCar(c, dt);
    Vehicles.collide(c, dt);
    // follow
    this.x = c.x; this.z = c.z; this.y = c.y;
    this.node.position.set(c.x, c.y + 0.3, c.z); this.node.rotation.y = c.ry;
    this.mixer.update(dt);
    if (Input.hit('KeyF') || Input.hit('KeyE')) { if (Math.hypot(c.vx, c.vz) < 8) this.exitCar(); else this.exitCar(true); }
    HUD.prompt(Math.hypot(c.vx, c.vz) < 8 ? 'EXIT CAR' : 'BAIL OUT', 'F');
    Audio2.engine(c, dt);
    if (typeof Mission !== 'undefined' && Mission.driving) Mission.driving(c, dt);
  },
  die(reason) {
    if (this.dead) return;
    this.dead = true; this.health = 0;
    this.setAnim('die', 0.1);
    if (this.driving) this.exitCar(true);
    Audio2.die();
    if (typeof HUD !== 'undefined') HUD.card('WASTED', reason === 'drown' ? 'The sea keeps its secrets' : 'wasted', 'wasted', 2.6, () => Game.restartCheckpoint());
  },
  busted() {
    if (this.dead) return;
    this.setAnim('die', 0.1);
    if (this.driving) this.exitCar(true);
    if (typeof HUD !== 'undefined') HUD.card('BUSTED', 'busted', 'busted', 2.6, () => Game.restartCheckpoint());
  },
};
