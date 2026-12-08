// ---------------------------------------------------------------------------
// Police: wanted level (heat 0..5), pursuit, search, officers, roadblocks, helicopter
// ---------------------------------------------------------------------------
const HEAT_DECAY = [0, 0.012, 0.01, 0.008, 0.006, 0.004]; // per second while unseen
const Police = {
  heat: 0, stars: 0, cars: [], officers: [], heli: null, inPursuit: false, seen: 0, unseenT: 0, roadblock: null,
  searchCenter: null, searchT: 0, spawnT: 0, lastKnown: null, bustT: 0, radio: 0, evading: false, evadeT: 0, maxStars: 0, lastPedHit: -9,
  init() {
    this.group = new THREE.Group(); Render.scene.add(this.group);
    this.spawnT = 0; this.heat = 0; this.stars = 0; this.inPursuit = false;
    // two cruisers parked at the station are part of the parked set already (kind 'police')
    this.heli = this.makeHeli();
  },
  makeHeli() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 5), M.white); g.add(body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.2, 1.6), M.dark); nose.position.set(0, -0.1, 2.8); g.add(nose);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 5), M.white); tail.position.set(0, 0.4, -4.5); g.add(tail);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 1.2), M.white); fin.position.set(0, 1.2, -6.5); g.add(fin);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.08, 0.5), M.dark); rotor.position.set(0, 1.2, 0); g.add(rotor);
    const tr = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.25), M.dark); tr.position.set(0.4, 1.2, -6.5); g.add(tr);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const skid = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 3.2), M.dark); skid.position.set(sx * 0.9, -1.2, sz * 0.8); g.add(skid); }
    const search = new THREE.SpotLight(0xfff2d0, 0, 90, 0.32, 0.45, 1.2); search.position.set(0, -0.6, 0); g.add(search); g.add(search.target); search.target.position.set(0, -30, 6);
    g.visible = false; Render.scene.add(g);
    return { node: g, rotor, tr, search, x: 0, z: 0, y: 60, active: false, vx: 0, vz: 0, ry: 0 };
  },
  // ---- wanted level ----------------------------------------------------------
  reportCrime(kind, amount = 1) {
    let add = amount;
    if (kind === 'carjack') add = Mission && Mission.noHeat ? 0 : 1.25;
    if (kind === 'hit_ped') add = amount;
    if (kind === 'hit_car') add = amount;
    if (kind === 'shoot') add = 2;
    if (kind === 'cop') add = 1.5;
    if (kind === 'trespass') add = 1;
    if (add <= 0) return;
    const before = this.heat;
    this.heat = clamp(this.heat + add, 0, 5);
    this.stars = Math.min(5, Math.floor(this.heat + 0.5));
    this.seen = 1.5; this.unseenT = 0; this.evading = false;
    this.lastKnown = { x: Player.x, z: Player.z };
    if (this.heat > before && this.stars > Math.floor(before)) { HUD.starsFlash(this.stars); Audio2.stinger('wanted'); HUD.ticker('ALL UNITS', this.dispatchText()); }
    else if (this.heat > before) HUD.starsFlash(this.stars);
    this.maxStars = Math.max(this.maxStars, this.stars);
    if (this.stars >= 1) this.inPursuit = true;
    this.searchCenter = { x: Player.x, z: Player.z };
  },
  dispatchText() {
    const s = this.stars;
    if (s === 1) return 'Suspicious vehicle near ' + this.areaName() + '. Units responding.';
    if (s === 2) return 'Grand theft auto in progress. All units, suspect is armed with a car.';
    if (s === 3) return 'Suspect is dangerous. Roadblocks authorized.';
    if (s === 4) return 'Shoot on sight. Air unit requested.';
    return 'Maximum response. Do not let them reach the tower.';
  },
  areaName() {
    const x = Player.x, z = Player.z;
    if (z < -300) return 'Mount Ciruela';
    if (x > 328) return 'the docks';
    if (z > 320) return 'the marina';
    if (Math.abs(x) < 80 && Math.abs(z) < 80) return 'downtown';
    if (x < -160) return 'the west side';
    return 'Calypso Boulevard';
  },
  clearWanted() {
    this.heat = 0; this.stars = 0; this.inPursuit = false; this.evading = false;
    for (const c of this.cars) this.despawnCar(c);
    this.cars = []; for (const o of this.officers) this.group.remove(o.node); this.officers = [];
    if (this.heli) this.heli.active = false;
    this.roadblock = null;
    HUD.ticker('DISPATCH', 'Suspect lost. All units return.');
  },
  // ---- spawning -------------------------------------------------------------------
  spawnCar(nearX, nearZ) {
    // spawn on a road node out of sight, 90..150 m away
    for (let tries = 0; tries < 10;tries++) {
      const node = pick(Vehicles.trafficNodes); const dx = node.x - nearX, dz = node.z - nearZ, d = Math.hypot(dx, dz);
      if (d < 80 || d > 170) continue;
      if (hasLineOfSight(node.x, node.z, Render.camera.position.x, Render.camera.position.z) && d < 120) continue;
      const c = Vehicles.spawn('police', node.x, node.z, Math.atan2(nearX - node.x, nearZ - node.z), { kind: 'police' });
      if (!c) return null;
      c.setPaint(0xf4f4f4, 0.15);
      c.ai = { type: 'police', state: 'chase', speed: 20, stuck: 0, reverse: 0, ramT: 0, officerOut: false };
      c.siren = true;
      this.cars.push(c);
      return c;
    }
    return null;
  },
  despawnCar(c) { c.siren = false; Vehicles.remove(c); },
  spawnOfficer(x, z) {
    const m = Assets.models['char-soldier']; if (!m) return null;
    const node = SkeletonUtils.clone(m.scene); node.scale.setScalar(PED_SCALE * 1.02); this.group.add(node);
    // police cap: a dark blue box on the head
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.5 / PED_SCALE, 0.14 / PED_SCALE, 0.5 / PED_SCALE), Mat.std(0x1b2a5a)); cap.position.set(0, 0.68, 0.02); node.add(cap);
    const o = { node, x, z, y: 0, ry: 0, mixer: new THREE.AnimationMixer(node), actions: {}, current: '', health: 60, dead: false, state: 'chase', shootT: rand(1, 2), t: 0, car: null, bustT: 0, vx: 0, vz: 0, vy: 0 };
    for (const clip of m.animations) { const a = o.mixer.clipAction(clip); a.play(); a.enabled = false; a.setEffectiveWeight(0); o.actions[clip.name] = a; }
    this.setAnim(o, 'sprint');
    this.officers.push(o);
    return o;
  },
  setAnim(o, name, fade = 0.2) {
    if (o.current === name) return;
    const next = o.actions[name] || o.actions.idle; if (!next) return;
    const prev = o.actions[o.current]; next.reset(); next.enabled = true; next.setEffectiveWeight(1); next.fadeIn(fade).play(); if (prev && prev !== next) prev.fadeOut(fade); o.current = name;
  },
  // ---- update ------------------------------------------------------------------------
  update(dt) {
    const px = Player.x, pz = Player.z;
    // line of sight from any cop (car or officer or heli) to the player
    let seen = false;
    if (this.stars > 0) {
      for (const c of this.cars) { if (c.dead) continue; const d = Math.hypot(c.x - px, c.z - pz); if (d < 70 && hasLineOfSight(c.x, c.z, px, pz)) { seen = true; break; } }
      if (!seen) for (const o of this.officers) { if (o.dead) continue; const d = Math.hypot(o.x - px, o.z - pz); if (d < 50 && hasLineOfSight(o.x, o.z, px, pz)) { seen = true; break; } }
      if (!seen && this.heli.active && Math.hypot(this.heli.x - px, this.heli.z - pz) < 110) seen = true;
      // the player's own car siren / heat: cops always know a stolen car on sight at close range
      if (!seen) { for (const c of Vehicles.all) { if (c.kind === 'police' && c.parked && Math.hypot(c.x - px, c.z - pz) < 35 && hasLineOfSight(c.x, c.z, px, pz)) { seen = true; break; } } }
    }
    if (seen) { this.seen = 1.5; this.unseenT = 0; this.evading = false; this.lastKnown = { x: px, z: pz }; }
    else { this.seen -= dt; this.unseenT += dt; }
    if (this.stars > 0 && this.seen <= 0 && this.unseenT > 4) { if (!this.evading) { this.evading = true; HUD.setEvading(true); HUD.ticker('DISPATCH', 'Visual lost. Searching ' + this.areaName() + '.'); } }
    if (this.evading) this.evadeT += dt; else this.evadeT = 0;
    // evasion: stay unseen for a while (longer at higher stars)
    if (this.evading && this.evadeT > 10 + this.stars * 4) { this.clearWanted(); HUD.card('LOST THEM', 'the heat is off', '', 1.6); return; }
    // cool down only once the cops have lost sight for a few seconds
    if (this.stars > 0 && !seen && this.unseenT > 4) this.heat = Math.max(0, this.heat - HEAT_DECAY[this.stars] * dt * (this.evading ? 4 : 1));
    this.stars = Math.floor(this.heat + 0.5);
    HUD.setStars(this.stars, this.evading);

    // spawn units to match stars
    if (this.stars > 0) {
      this.spawnT -= dt;
      const wantCars = [0, 1, 2, 3, 4, 5][this.stars];
      const alive = this.cars.filter((c) => !c.dead).length;
      if (alive < wantCars && this.spawnT <= 0) { this.spawnCar(px, pz); this.spawnT = 2.5; }
      if (this.stars >= 2) {
        // officers: one per star, max 3, dropped from stopped cars near the player
        const aliveO = this.officers.filter((o) => !o.dead).length;
        if (aliveO < Math.min(3, this.stars - 1) && this.spawnT <= 0 && Math.random() < dt * 0.5) {
          const near = this.cars.find((c) => !c.dead && Math.hypot(c.x - px, c.z - pz) < 40);
          if (near) { const o = this.spawnOfficer(near.x, near.z); if (o) { o.car = near; near.ai.officerOut = true; } }
        }
      }
      // helicopter at 4+
      if (this.stars >= 4 && !this.heli.active && Q.heliLight) { this.heli.active = true; this.heli.x = px + 120; this.heli.z = pz + 60; this.heli.y = 70; HUD.ticker('AIR 1', 'Helicopter on station.'); }
      if (this.stars < 4 && this.heli.active) { this.heli.active = false; }
      // roadblock at 3+
      if (this.stars >= 3 && !this.roadblock && Player.driving && Math.random() < dt * 0.25) this.makeRoadblock();
    } else {
      if (this.cars.length) { for (const c of this.cars) this.despawnCar(c); this.cars = []; }
      for (const o of this.officers) if (!o.dead) this.group.remove(o.node);
      this.officers = [];
      if (this.heli) this.heli.active = false;
      this.roadblock = null;
    }
    this.updateCars(dt, seen);
    this.updateOfficers(dt, seen);
    this.updateHeli(dt, seen);
    this.updateRoadblock(dt);
    // siren mix
    Audio2.siren(this.nearestSiren(), dt);
  },
  nearestSiren() {
    let best = 1e9;
    for (const c of this.cars) if (!c.dead && c.siren) best = Math.min(best, Math.hypot(c.x - Player.x, c.z - Player.z));
    if (this.heli.active) best = Math.min(best, Math.hypot(this.heli.x - Player.x, this.heli.z - Player.z) * 1.2);
    return best;
  },
  updateCars(dt, seen) {
    const px = Player.x, pz = Player.z;
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i]; const ai = c.ai;
      if (c.dead) { this.cars.splice(i, 1); continue; }
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d > 320) { this.despawnCar(c); this.cars.splice(i, 1); continue; }
      const target = seen ? { x: px, z: pz } : (this.evading ? this.lastKnown : this.lastKnown);
      // aim for a point ahead of the player when chasing in a car (pit the car)
      let tx = target.x, tz = target.z;
      if (seen && Player.driving && Player.car) { tx += Player.car.vx * 0.6; tz += Player.car.vz * 0.6; }
      const want = Math.atan2(tx - c.x, tz - c.z);
      const diff = wrapAngle(want - c.ry);
      // road-biased steering: when far, snap to the grid direction
      let steer = clamp(diff * 2.0, -1, 1);
      if (d > 60) {
        // follow roads: pick the nearest road line and drive along it toward the player
        const L = GRID.L; const cx = L.reduce((a, b) => Math.abs(b - c.x) < Math.abs(a - c.x) ? b : a), cz = L.reduce((a, b) => Math.abs(b - c.z) < Math.abs(a - c.z) ? b : a);
        const onX = Math.abs(c.x - cx) < 3, onZ = Math.abs(c.z - cz) < 3;
        if (!onX && !onZ) { const gx = Math.abs(c.x - cx) < Math.abs(c.z - cz) ? cx : c.x, gz = gx === cx ? c.z : cz; const w2 = Math.atan2(gx - c.x, gz - c.z); steer = clamp(wrapAngle(w2 - c.ry) * 2, -1, 1); }
      }
      const ahead = Vehicles.carAhead(c, 18);
      let speed = ai.speed + this.stars * 1.5;
      if (Math.abs(diff) > 1.2) speed = 8;
      if (ahead && ahead.d < 10) { speed = Math.min(speed, ahead.speed - 1); if (ahead.d < 6 && ahead.car !== Player.car) { steer += ahead.car.x > c.x ? -0.5 : 0.5; } }
      const sp = Math.hypot(c.vx, c.vz);
      c.steer = damp(c.steer, steer, 6, dt);
      c.throttle = sp < speed ? 1 : 0; c.brake = sp > speed + 2 ? 1 : 0;
      if (seen && d < 12 && Player.driving) { c.throttle = 1; } // ram
      if (!seen && d < 6 && !Player.driving) { c.throttle = 0; c.brake = 1; }
      if (sp < 1 && c.throttle > 0.5) ai.stuck += dt; else ai.stuck = Math.max(0, ai.stuck - dt);
      if (ai.stuck > 2) { ai.reverse = 1.3; ai.stuck = 0; }
      if (ai.reverse > 0) { ai.reverse -= dt; c.reverse = true; c.throttle = 0; c.brake = 0; c.steer = -c.steer; } else c.reverse = false;
      Vehicles.stepCar(c, dt);
      c.siren = true;
    }
  },
  updateOfficers(dt, seen) {
    const px = Player.x, pz = Player.z;
    for (let i = this.officers.length - 1; i >= 0; i--) {
      const o = this.officers[i];
      if (o.dead) { o.t += dt; o.node.rotation.x = damp(o.node.rotation.x, PI / 2, 6, dt); o.node.position.y = World.groundY(o.x, o.z) + 0.2; if (o.t > 20) { this.group.remove(o.node); this.officers.splice(i, 1); } continue; }
      const d = Math.hypot(o.x - px, o.z - pz);
      if (d > 120) { this.group.remove(o.node); this.officers.splice(i, 1); continue; }
      if (this.stars === 0) { // stand down
        o.state = 'idle'; this.setAnim(o, 'idle'); o.mixer.update(dt); continue;
      }
      const want = Math.atan2(px - o.x, pz - o.z);
      if (Player.driving && Player.car) {
        // on foot vs car: shoot at the car (tracer + damage), keep distance
        const run = d > 14 ? 1 : 0;
        o.ry = o.ry + wrapAngle(want - o.ry) * Math.min(1, dt * 8);
        if (run) { o.x += Math.sin(o.ry) * 4.5 * dt; o.z += Math.cos(o.ry) * 4.5 * dt; this.setAnim(o, 'sprint'); } else this.setAnim(o, 'idle');
        o.shootT -= dt;
        if (o.shootT <= 0 && seen && d < 40) { o.shootT = rand(0.5, 1.1) / Math.max(1, this.stars - 1); this.shoot(o, px, pz); }
      } else {
        // on foot: run up and bust / beat
        if (d > 2.2) { o.ry = o.ry + wrapAngle(want - o.ry) * Math.min(1, dt * 8); o.x += Math.sin(o.ry) * 4.8 * dt; o.z += Math.cos(o.ry) * 4.8 * dt; this.setAnim(o, 'sprint'); o.bustT = 0; }
        else { this.setAnim(o, 'attack-melee-right', 0.1); o.bustT += dt; o.ry = o.ry + wrapAngle(want - o.ry) * Math.min(1, dt * 8); if (o.bustT > 0.6 && Math.random() < dt * 3) { Player.health -= 6; HUD.flashDamage(0.5); Audio2.thud(px, pz); if (Player.health <= 0) Player.die('cop'); } }
        o.shootT -= dt;
        if (seen && d > 8 && d < 30 && o.shootT <= 0) { o.shootT = rand(0.9, 1.6); this.shoot(o, px, pz); }
      }
      const r = resolveStatic(o.x, o.z, 0.35, RES, 0, 1.8); o.x = r.x; o.z = r.z;
      o.node.position.set(o.x, World.groundY(o.x, o.z), o.z); o.node.rotation.y = o.ry; o.node.rotation.x = 0;
      o.mixer.update(dt);
    }
  },
  shoot(o, tx, tz) {
    Audio2.gunshot(o.x, o.z);
    const hitChance = Player.driving ? 0.35 : 0.5;
    // tracer line
    const from = new THREE.Vector3(o.x, World.groundY(o.x, o.z) + 1.3, o.z), to = new THREE.Vector3(tx + rand(-0.8, 0.8), Player.y + rand(0.6, 1.4), tz + rand(-0.8, 0.8));
    this.tracer(from, to);
    if (Math.random() < hitChance) {
      if (Player.driving && Player.car) { Vehicles.damage(Player.car, 2.5 + this.stars * 0.5); Player.car.alarm = 0; }
      else { Player.health -= 7 + this.stars * 2; HUD.flashDamage(0.6); if (Player.health <= 0) Player.die('shot'); }
    }
  },
  tracer(a, b) {
    if (!this.tracers) { this.tracers = []; this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9 }); }
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(g, this.tracerMat); Render.scene.add(line);
    this.tracers.push({ line, t: 0 });
  },
  updateHeli(dt, seen) {
    const h = this.heli; if (!h) return;
    if (!h.active) { h.node.visible = false; return; }
    h.node.visible = true;
    h.rotor.rotation.y += dt * 25; h.tr.rotation.x += dt * 30;
    // hover above and ahead of the player, swinging to keep the searchlight on them
    const tx = Player.x + Math.cos(Game.time * 0.25) * 18, tz = Player.z + Math.sin(Game.time * 0.25) * 18;
    h.x = damp(h.x, tx, 1.2, dt); h.z = damp(h.z, tz, 1.2, dt); h.y = damp(h.y, 55, 1, dt);
    h.ry = Math.atan2(Player.x - h.x, Player.z - h.z);
    h.node.position.set(h.x, h.y, h.z); h.node.rotation.y = h.ry;
    h.node.rotation.z = Math.sin(Game.time * 0.8) * 0.08;
    h.search.intensity = seen ? 4000 : 1800;
    h.search.target.position.set(Player.x - h.x, Player.y - h.y, Player.z - h.z);
    Audio2.heli(h, dt);
    // the searchlight cone follows the player
    if (Math.random() < dt * 2) HUD.ticker('AIR 1', seen ? 'Eyes on suspect. Guiding ground units.' : 'Lost visual. Circling.');
  },
  makeRoadblock() {
    // park two cruisers across the road ahead of the player's heading
    const c = Player.car; if (!c) return;
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    const ax = c.x + fx * 110, az = c.z + fz * 110;
    const L = GRID.L; const cx = L.reduce((a, b) => Math.abs(b - ax) < Math.abs(a - ax) ? b : a), cz = L.reduce((a, b) => Math.abs(b - az) < Math.abs(a - az) ? b : a);
    const onX = Math.abs(ax - cx) < 6, onZ = Math.abs(az - cz) < 6; if (!onX && !onZ) return;
    const ry = onX ? 0 : PI / 2; // across the road
    const rb = { cars: [], x: onX ? cx : ax, z: onX ? az : cz, t: 0 };
    for (const off of [-3.2, 3.2]) {
      const x = rb.x + (onX ? off : 0), z = rb.z + (onX ? 0 : off);
      const pc = Vehicles.spawn('police', x, z, ry + PI / 2 + (off > 0 ? 0.25 : -0.25), { kind: 'police' });
      if (!pc) continue;
      pc.setPaint(0xf4f4f4, 0.15); pc.siren = true; pc.parked = true;
      pc.ai = { type: 'roadblock', state: 'block', speed: 0, stuck: 0, reverse: 0, officerOut: false };
      rb.cars.push(pc);
    }
    for (const o of [-1, 1]) { const ox = rb.x + (onX ? o * 2 : 0), oz = rb.z + (onX ? 0 : o * 2); const of = this.spawnOfficer(ox + (onX ? 0 : 4 * Math.sign(fx || 1)), oz + (onX ? 4 * Math.sign(fz || 1) : 0)); if (of) of.state = 'block'; }
    this.roadblock = rb;
    HUD.ticker('DISPATCH', 'Roadblock set up ahead. Slow them down.');
  },
  updateRoadblock(dt) {
    const rb = this.roadblock; if (!rb) return;
    rb.t += dt;
    for (const c of rb.cars) { c.siren = true; }
    if (rb.t > 40 || Math.hypot(Player.x - rb.x, Player.z - rb.z) > 200) { for (const c of rb.cars) { c.ai = { type: 'police', state: 'chase', speed: 20, stuck: 0, reverse: 0 }; this.cars.push(c); } this.roadblock = null; }
  },
};
