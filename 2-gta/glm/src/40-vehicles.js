// ---------------------------------------------------------------------------
// Vehicles: arcade car physics (2-circle body), traffic AI, parked cars, damage
// ---------------------------------------------------------------------------
const CAR_TYPES = {
  sedan: { name: 'Marlin', maxSpeed: 30, accel: 11, grip: 9, mass: 1.0, health: 100 },
  'sedan-sports': { name: 'Marlin GT', maxSpeed: 40, accel: 16, grip: 10, mass: 0.95, health: 100 },
  'hatchback-sports': { name: 'Kestrel', maxSpeed: 36, accel: 15, grip: 11, mass: 0.85, health: 85 },
  suv: { name: 'Bison', maxSpeed: 27, accel: 9, grip: 8, mass: 1.3, health: 140 },
  'suv-luxury': { name: 'Bison XL', maxSpeed: 31, accel: 11, grip: 8.5, mass: 1.35, health: 150 },
  van: { name: 'Caravan', maxSpeed: 24, accel: 7.5, grip: 7, mass: 1.4, health: 130 },
  taxi: { name: 'Taxi', maxSpeed: 29, accel: 10, grip: 9, mass: 1.0, health: 100 },
  police: { name: 'Interceptor', maxSpeed: 42, accel: 18, grip: 10.5, mass: 1.05, health: 130 },
  'race-future': { name: 'Phantom X', maxSpeed: 48, accel: 22, grip: 12, mass: 0.8, health: 80 },
  race: { name: 'Scuderia', maxSpeed: 44, accel: 20, grip: 12, mass: 0.8, health: 80 },
  delivery: { name: 'Courier', maxSpeed: 22, accel: 7, grip: 7, mass: 1.5, health: 150 },
  'truck-flat': { name: 'Hauler', maxSpeed: 20, accel: 6, grip: 6, mass: 2.2, health: 220 },
  ambulance: { name: 'Ambulance', maxSpeed: 30, accel: 11, grip: 8, mass: 1.4, health: 160 },
  firetruck: { name: 'Engine 3', maxSpeed: 26, accel: 8, grip: 7, mass: 2.4, health: 260 },
};
// Duchess: the car the whole story is about. A 1970s grand tourer in lipstick red.
const DUCHESS_SPEC = { name: 'Duchess', maxSpeed: 46, accel: 21, grip: 11.5, mass: 0.9, health: 120, duchess: true };

const TRAFFIC_POOL = ['sedan', 'sedan', 'sedan', 'hatchback-sports', 'suv', 'suv-luxury', 'van', 'taxi', 'delivery', 'sedan-sports'];
// model -> tint variants applied to parked cars so streets are not all white
const PAINTS = [0xd8102f, 0x1f3f8f, 0xf2c230, 0x2e8b57, 0xe8e6e0, 0x1a1a1a, 0xf07a2a, 0x7a3fb0, 0x3ec6c6, 0x8a2b2b];

const Vehicles = {
  all: [], playerCar: null, skidPool: [], smokePool: [], sparkPool: [], shadows: [], trafficNodes: [],
  init() {
    this.group = new THREE.Group(); Render.scene.add(this.group);
    const rng = mulberry32(31);
    World.parkingSpots.forEach((s) => {
      let model = null;
      if (s.kind === 'duchess') model = 'sedan-sports';
      else if (s.kind === 'police') model = 'police';
      else if (s.kind === 'ambulance') model = 'ambulance';
      else if (s.kind === 'tow') model = 'truck-flat';
      else if (s.kind === 'traffic-fast') model = ['race', 'race-future', 'sedan-sports'][Math.floor(rng() * 3)];
      else if (s.kind === 'traffic') model = rng() < 0.65 ? TRAFFIC_POOL[Math.floor(rng() * TRAFFIC_POOL.length)] : null;
      if (!model) return;
      const c = this.spawn(model, s.x, s.z, s.ry, { parked: true, kind: s.kind });
      if (!c) return;
      if (s.kind === 'duchess') { this.duchess = c; c.setPaint(0xd8102f); }
      else if (!['police', 'ambulance', 'tow'].includes(s.kind)) c.setPaint(PAINTS[Math.floor(rng() * PAINTS.length)], 0.55);
    });
    for (const X of GRID.L) for (const Z of GRID.L) this.trafficNodes.push({ x: X, z: Z });
    for (let i = 0; i < Q.traffic; i++) this.spawnTraffic(true);
    this.initPools();
  },

  spawn(model, x, z, ry, opts = {}) {
    const m = Assets.models[model]; if (!m) return null;
    const spec = opts.duchess ? DUCHESS_SPEC : (CAR_TYPES[model] || CAR_TYPES.sedan);
    const node = m.scene.clone(true);
    node.position.set(x, 0, z); node.rotation.y = ry;
    this.group.add(node);
    const c = {
      model, node, spec, x, z, y: 0, ry, vx: 0, vz: 0, yawRate: 0, steer: 0, throttle: 0, brake: 0, hand: false,
      health: spec.health, maxHealth: spec.health, dead: false, onFire: 0,
      driver: null, ai: null, parked: !!opts.parked, kind: opts.kind || 'civ', duchess: !!(opts.duchess || opts.kind === 'duchess'), siren: false, sirenPhase: 0,
      honk: 0, skid: 0, lastHit: 0, color: null, stuckTimer: 0, idleTime: 0,
      spawnX: x, spawnZ: z, spawnRy: ry, wheelSpin: 0, visDist: 1e9,
    };
    const wheels = {};
    for (const k in m.wheels) { const w = node.getObjectByName(k); if (w) wheels[k] = w; }
    c.wheels = wheels;
    const S = 1.8 / m.size.x; node.scale.setScalar(S); c.scale = S;
    c.halfW = 0.9; c.halfL = m.size.z * S / 2; c.height = m.size.y * S;
    c.rad = 0.95; c.circleOff = Math.max(0.2, c.halfL - c.rad);
    const fl = wheels['wheel-front-left'], bl = wheels['wheel-back-left'];
    c.wheelBase = fl && bl ? (fl.position.z - bl.position.z) * S : 2.4;
    c.wheelY = fl ? fl.position.y * S : 0.3;
    c.setPaint = (color, strength) => this.setPaint(c, color, strength);
    this.setupLights(c, opts);
    if (opts.parked) { c.y = World.groundY(x, z); node.position.y = c.y; }
    this.all.push(c);
    return c;
  },

  setupLights(c, opts) {
    const S = c.scale, h = c.height * 0.42, w = c.halfW * 0.72, z = c.halfL / S - 0.04;
    const mk = (x, zz, mat, sz = 1) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34 * sz, 0.2 * sz, 0.08), mat); mesh.position.set(x, h / S, zz); c.node.add(mesh); return mesh; };
    c.headMat = new THREE.MeshBasicMaterial({ color: 0xfff1c8 });
    c.tailMat = new THREE.MeshBasicMaterial({ color: 0x5a1010 });
    c.headlights = [mk(-w / S, z, c.headMat), mk(w / S, z, c.headMat)];
    c.tail = [mk(-w / S, -z, c.tailMat), mk(w / S, -z, c.tailMat)];
    // headlight pool on the road ahead (visible at night)
    const cone = new THREE.Mesh(new THREE.PlaneGeometry(c.halfW * 2.8, 16), new THREE.MeshBasicMaterial({ map: Assets.tex.pool, color: 0xffe2b0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    cone.rotation.x = -PI / 2; cone.position.set(0, 0.06 / S, c.halfL / S + 8 / S); c.node.add(cone); c.lightCone = cone;
    if (c.model === 'police') {
      // light bar: two flashing blocks on the roof
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1 / S, 0.22 / S, 0.42 / S), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      const top = (Assets.models.police.size.y - 0.3) ; bar.position.set(0, top, -0.2 / S); c.node.add(bar);
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.5 / S, 0.24 / S, 0.42 / S), new THREE.MeshBasicMaterial({ color: 0xff2040 })); r.position.set(-0.3 / S, top + 0.02 / S, -0.2 / S);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.5 / S, 0.24 / S, 0.42 / S), new THREE.MeshBasicMaterial({ color: 0x2a60ff })); b.position.set(0.3 / S, top + 0.02 / S, -0.2 / S);
      c.node.add(r); c.node.add(b); c.lightbar = [r, b];
      c.setPaint(0xf4f4f4, 0.2);
    }
  },

  // tint: 1 = full color, lower keeps more of the texture
  setPaint(c, color, strength = 0.85) {
    const col = new THREE.Color(color); c.color = col;
    const base = new THREE.Color(0xffffff).lerp(col, strength);
    c.node.traverse((o) => {
      if (o.isMesh && o.material && o.material.map && !o.material.userData.stock) {
        const mat = o.material.clone(); mat.userData.stock = true; mat.color.copy(base); o.material = mat;
      } else if (o.isMesh && o.material && o.material.map) o.material.color.copy(base);
    });
  },

  remove(c) {
    this.group.remove(c.node);
    const i = this.all.indexOf(c); if (i >= 0) this.all.splice(i, 1);
    if (this.playerCar === c) this.playerCar = null;
  },

  // ---- traffic --------------------------------------------------------------
  spawnTraffic(initial) {
    for (let tries = 0; tries < 14; tries++) {
      const node = pick(this.trafficNodes);
      const dir = [[0, -1], [0, 1], [-1, 0], [1, 0]][randi(0, 3)];
      const len = pick([14, 20, 28, 36]);
      const x = node.x + dir[0] * len + (dir[0] === 0 ? 1.65 : 0), z = node.z + dir[1] * len + (dir[1] === 0 ? -1.65 : 0);
      if (Math.hypot(x - (Player.x || 0), z - (Player.z || 0)) < 60 && !initial) continue;
      const ry = Math.atan2(dir[0], dir[1]);
      const c = this.spawn(pick(TRAFFIC_POOL), x, z, ry, { kind: 'traffic' });
      if (!c) return;
      c.setPaint(PAINTS[randi(0, PAINTS.length - 1)], 0.5);
      c.ai = { type: 'traffic', speed: rand(8, 12.5), wait: 0, stuck: 0, target: null, nextNode: null, honked: 0 };
      this.setNextNode(c, node, dir);
      c.x = c.ai.tx; c.z = c.ai.tz; c.vx = Math.sin(ry) * 6; c.vz = Math.cos(ry) * 6;
      return;
    }
  },
  // right-hand traffic: heading (dx,dz) -> right side offset = (-dz, dx) * lane... with +x east, +z south, heading east (1,0) keeps south (0,+1)
  lanePoint(x, z, dx, dz, lane = GRID.laneOff) { return { x: x + -dz * lane + dx * lane, z: z + dx * lane + dz * lane }; },
  setNextNode(c, fromNode, dir) {
    const ai = c.ai;
    let node = fromNode, d = dir;
    if (!node) {
      // find the node the car is heading to (nearest ahead)
      let best = null, bestD = 1e9;
      for (const n of this.trafficNodes) {
        const dx = n.x - c.x, dz = n.z - c.z, dist = Math.hypot(dx, dz);
        if (dist < 4 || dist > 120) continue;
        if ((dx * Math.sin(c.ry) + dz * Math.cos(c.ry)) / dist < 0.3) continue;
        if (dist < bestD) { bestD = dist; best = n; }
      }
      if (!best) { best = pick(this.trafficNodes); }
      node = best; d = [Math.sign(node.x - c.x), Math.sign(node.z - c.z)];
    }
    // choose next node: 70% straight, 30% turn, never off-grid
    const L = GRID.L, i = L.indexOf(node.x), k = L.indexOf(node.z);
    const options = [];
    if (i > 0) options.push([-1, 0]); if (i < 8) options.push([1, 0]); if (k > 0) options.push([0, -1]); if (k < 8) options.push([0, 1]);
    const straight = options.find((o) => o[0] === d[0] && o[1] === d[1]);
    const turns = options.filter((o) => !(o[0] === d[0] && o[1] === d[1]));
    let next = straight && Math.random() < 0.7 ? straight : (turns.length ? pick(turns) : straight);
    if (!next) next = options[0];
    const nx = L[i + next[0]], nz = L[k + next[1]];
    // lane offset for the new direction (right side)
    const p = this.lanePoint(node.x, node.z, next[0], next[1]);
    ai.nx = nx; ai.nz = nz; ai.dirX = next[0]; ai.dirZ = next[1];
    ai.tx = p.x; ai.tz = p.z; // target = current node corner (lane point), then the car drives toward next node
    ai.px = nx; ai.pz = nz;
    ai.node = node; ai.nextDir = next;
  },
  carAhead(c, look = 14) {
    let best = null; const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    for (const o of this.all) {
      if (o === c || o.dead) continue;
      const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz);
      if (d > look || d < 0.1) continue;
      const f = (dx * fx + dz * fz) / d, side = Math.abs(-dx * fz + dz * fx);
      if (f > 0.8 && side < 2.2) { if (!best || d < best.d) best = { car: o, d, speed: Math.hypot(o.vx, o.vz) }; }
    }
    return best;
  },
  updateTraffic(c, dt) {
    const ai = c.ai;
    // reached the node corner? advance to the next node
    if (Math.hypot(ai.tx - c.x, ai.tz - c.z) < 5) {
      const L = GRID.L, i = L.indexOf(ai.nx), k = L.indexOf(ai.nz);
      if (i >= 0 && k >= 0) this.setNextNode(c, { x: ai.nx, z: ai.nz }, ai.nextDir);
      else this.setNextNode(c);
    }
    // target point: look ahead along the lane toward the next node
    const tx = ai.px, tz = ai.pz;
    const want = Math.atan2(tx - c.x, tz - c.z);
    const diff = wrapAngle(want - c.ry);
    let steer = clamp(diff * 1.8, -1, 1);
    let target = ai.speed * (1 - clamp(Math.abs(diff) * 0.6, 0, 0.6));
    const ahead = this.carAhead(c, 16);
    if (ahead) {
      target = Math.min(target, Math.max(0, ahead.speed - 2));
      if (ahead.d < 7) target = 0;
      if (ahead.d < 9 && Math.random() < dt * 0.25 && ai.honked < Game.time - 4) { ai.honked = Game.time; Audio2.horn(c, 0.5); }
    }
    // stop for the player on foot in the road (they honk, but they stop)
    if (Player.car !== c && !Player.car && Math.hypot(Player.x - c.x, Player.z - c.z) < 10) {
      const dx = Player.x - c.x, dz = Player.z - c.z, d = Math.hypot(dx, dz) || 1;
      if ((dx * Math.sin(c.ry) + dz * Math.cos(c.ry)) / d > 0.7) { target = 0; if (ai.honked < Game.time - 3) { ai.honked = Game.time; Audio2.horn(c, 1); } }
    }
    // red light? no lights in Calypso: cars slow at intersections and yield randomly
    const sp = Math.hypot(c.vx, c.vz);
    c.steer = damp(c.steer, steer, 5, dt);
    c.throttle = sp < target - 0.3 ? clamp(0.4 + (target - sp) * 0.25, 0, 1) : 0;
    c.brake = sp > target + 1 ? 1 : 0;
    // stuck? back up a little
    if (sp < 0.6 && c.throttle > 0.3) { ai.stuck += dt; } else ai.stuck = Math.max(0, ai.stuck - dt * 2);
    if (ai.stuck > 3) { ai.stuck = 0; ai.reverse = 1.2; }
    if (ai.reverse > 0) { ai.reverse -= dt; c.throttle = 0; c.brake = 0; c.reverse = 1; c.steer = -c.steer; } else c.reverse = 0;
    this.stepCar(c, dt);
  },

  // ---- physics --------------------------------------------------------------
  // Two collision circles along the body axis; steering rotates velocity toward heading with grip.
  stepCar(c, dt) {
    const sp = Math.hypot(c.vx, c.vz), fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    const fwd = c.vx * fx + c.vz * fz; // signed forward speed
    // engine / brake / reverse
    let a = 0;
    const throttle = c.throttle;
    if (c.reverse) a = -c.spec.accel * 0.45;
    else if (c.brake > 0) {
      if (fwd > 0.5) a = -c.spec.accel * 1.6 * c.brake;
      else a = -c.spec.accel * 0.45; // reverse from standstill when braking
    } else a = c.spec.accel * throttle * (fwd < c.spec.maxSpeed ? 1 : 0);
    if (c.hand) a -= fwd * 2.5;
    // steering: turn rate scales with speed (bicycle model)
    const steerMax = 0.55;
    const sr = c.steer * steerMax;
    const vx = c.vx, vz = c.vz;
    const newYaw = c.ry + (fwd * Math.tan(sr) / c.wheelBase) * dt * (c.hand ? 1.6 : 1);
    // grip: lateral velocity bleeds off (lower grip = more slide)
    const nf = Math.sin(newYaw), nz = Math.cos(newYaw);
    const f2 = vx * nf + vz * nz, l2 = -vx * nz + vz * nf;
    const gripK = c.hand ? c.spec.grip * 0.35 : c.spec.grip;
    const lat = l2 * Math.exp(-gripK * dt);
    const skid = Math.abs(l2) > 3.5;
    c.skid = damp(c.skid, skid ? 1 : 0, 6, dt);
    c.vx = nf * f2 + -nz * lat; c.vz = nz * f2 + nf * lat;
    c.ry = newYaw;
    c.vx += nf * a * dt; c.vz += nz * a * dt;
    // drag (per second, frame-rate independent) + rolling resistance
    const drag = Math.exp(-0.32 * dt); c.vx *= drag; c.vz *= drag;
    if (!throttle && !c.brake && !c.reverse) { const roll = Math.exp(-0.9 * dt); c.vx *= roll; c.vz *= roll; }
    // handbrake slide
    if (c.hand) { c.vx *= 1 - 1.5 * dt; c.vz *= 1 - 1.5 * dt; }
    // integrate + collision
    c.x += c.vx * dt; c.z += c.vz * dt;
    this.collide(c, dt);
  },

  collide(c, dt) {
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    let hitSpeed = 0, normal = null;
    for (const s of [-1, 1]) {
      const px = c.x + fx * c.circleOff * s, pz = c.z + fz * c.circleOff * s;
      const r = resolveStatic(px, pz, c.rad, RES, c.y, 1.2);
      if (r.hit) {
        c.x += r.px; c.z += r.pz;
        const vn = c.vx * r.nx + c.vz * r.nz; // velocity into the wall (push vector is the normal)
        if (vn < 0) { c.vx -= r.nx * vn * 1.15; c.vz -= r.nz * vn * 1.15; hitSpeed = Math.max(hitSpeed, -vn / Math.hypot(r.nx, r.nz)); }
      }
    }
    if (hitSpeed > 0) {
      // wall damage only on a real impact, with a cooldown so pushing against a wall doesn't grind the car down
      if (hitSpeed > 4 && Game.time - (c.wallHitT || -9) > 0.6) { c.wallHitT = Game.time; this.damage(c, hitSpeed * 1.1); Audio2.impact(c.x, c.z, Math.min(1, hitSpeed / 25)); HUD.shake(Math.min(1, hitSpeed / 20)); if (c === this.playerCar) Player.onCarHit(hitSpeed); }
      else if (hitSpeed > 1) Audio2.bump(c.x, c.z, hitSpeed / 4);
    }
    // car-car collision (circle vs circle, both circles)
    for (const o of this.all) {
      if (o === c) continue;
      const d = Math.hypot(o.x - c.x, o.z - c.z);
      if (d > c.halfL + o.halfL) continue;
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const ax = c.x + fx * c.circleOff * sa, az = c.z + fz * c.circleOff * sa;
        const bx = o.x + Math.sin(o.ry) * o.circleOff * sb, bz = o.z + Math.cos(o.ry) * o.circleOff * sb;
        const ddx = ax - bx, ddz = az - bz, dd = Math.hypot(ddx, ddz), rr = c.rad + o.rad;
        if (dd < rr && dd > 1e-4) {
          const nx = ddx / dd, nz = ddz / dd, pen = rr - dd;
          const mc = c.spec.mass, mo = o.spec.mass, tot = mc + mo;
          c.x += nx * pen * (mo / tot); c.z += nz * pen * (mo / tot);
          o.x -= nx * pen * (mc / tot); o.z -= nz * pen * (mc / tot);
          const rvx = c.vx - o.vx, rvz = c.vz - o.vz, vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            const j = -(1.3) * vn / (1 / mc + 1 / mo);
            c.vx += j * nx / mc; c.vz += j * nz / mc; o.vx -= j * nx / mo; o.vz -= j * nz / mo;
            const hs = -vn;
            if (hs > 3) { this.damage(c, hs * (c === this.playerCar ? 0.4 : 0.8)); this.damage(o, hs * (o === this.playerCar ? 0.4 : 0.8)); Audio2.impact((ax + bx) / 2, (az + bz) / 2, Math.min(1, hs / 20)); if (c === this.playerCar || o === this.playerCar) { HUD.shake(Math.min(1, hs / 20)); Player.onCarHit(hs, o); } if (o.parked && o.driver === null && Math.abs(hs) > 2) o.alarm = 3; }
          }
        }
      }
    }
    // pedestrians
    if (Math.abs(c.vx) + Math.abs(c.vz) > 1) Peds.hitByCar(c);
  },

  damage(c, amount) {
    if (c.dead) return;
    c.health -= amount;
    if (c.health <= 0) { c.health = 0; this.explode(c); }
    else if (c.health < c.maxHealth * 0.35) c.smoke = 1;
  },
  explode(c) {
    if (c.dead) return;
    c.dead = true; c.onFire = 1; c.throttle = 0; c.brake = 0;
    Audio2.explosion(c.x, c.z);
    HUD.shake(1); HUD.flashDamage(1);
    this.fireballs.push({ x: c.x, y: c.y + 1, z: c.z, t: 0 });
    if (c.driver && c.driver.ped) { c.driver.ped.die('fire'); }
    if (c === this.playerCar) { Player.onCarExploded(); }
    // scorch + blackened body
    c.node.traverse((o) => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.color = o.material.color.clone().multiplyScalar(0.15); } });
  },

  // ---- effects -----------------------------------------------------------------
  initPools() {
    this.fireballs = [];
    // skid marks: instanced quads on the ground
    this.skidN = 600; this.skidI = 0;
    const g = new THREE.PlaneGeometry(0.32, 1.0); g.rotateX(-PI / 2);
    this.skidMesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: Assets.tex.skid, transparent: true, opacity: 0.85, depthWrite: false }), this.skidN);
    this.skidMesh.frustumCulled = false; const mtx = new THREE.Matrix4(); mtx.makeTranslation(0, -50, 0); for (let i = 0; i < this.skidN; i++) this.skidMesh.setMatrixAt(i, mtx);
    this.skidMesh.instanceMatrix.needsUpdate = true; this.skidMesh.renderOrder = 1; Render.scene.add(this.skidMesh);
    // smoke / fire sprites
    this.puffs = [];
    const puffGeo = new THREE.PlaneGeometry(1, 1);
    const puffMat = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.5, depthWrite: false });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, 240); this.puffMesh.frustumCulled = false; Render.scene.add(this.puffMesh);
    const fMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.fireMesh = new THREE.InstancedMesh(puffGeo, fMat, 120); this.fireMesh.frustumCulled = false; Render.scene.add(this.fireMesh);
    this.sparkGeo = new THREE.BufferGeometry(); this.sparkPos = new Float32Array(300 * 3); this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparks = [];
  },
  addSkid(x, z, ry, y) {
    const mtx = new THREE.Matrix4(); const q = new THREE.Quaternion().setFromAxisAngle(UP, ry);
    mtx.compose(new THREE.Vector3(x, (y ?? World.groundY(x, z)) + 0.03, z), q, new THREE.Vector3(1, 1, 1));
    this.skidMesh.setMatrixAt(this.skidI, mtx); this.skidI = (this.skidI + 1) % this.skidN; this.skidMesh.instanceMatrix.needsUpdate = true;
  },
  puff(x, y, z, kind, scale = 1) {
    if (this.puffs.length >= 240) this.puffs.shift();
    this.puffs.push({ x, y, z, kind, t: 0, s: scale, vx: rand(-0.6, 0.6), vy: rand(0.8, 1.6), vz: rand(-0.6, 0.6), ry: rand(0, TAU) });
  },
  updateEffects(dt) {
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion();
    let smokeI = 0, fireI = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const life = p.kind === 'fire' ? 0.5 : 1.4;
      if (p.t > life) { this.puffs.splice(i, 1); continue; }
      const f = p.t / life; const s = p.s * (p.kind === 'fire' ? 0.6 + f * 0.8 : 0.6 + f * 1.6);
      q.setFromEuler(new THREE.Euler(0, p.ry, 0));
      mtx.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(s, s, s));
      if (p.kind === 'fire') { this.fireMesh.setMatrixAt(fireI++, mtx); } else { this.puffMesh.setMatrixAt(smokeI++, mtx); }
    }
    for (let i = smokeI; i < 240; i++) { mtx.makeTranslation(0, -50, 0); this.puffMesh.setMatrixAt(i, mtx); }
    for (let i = fireI; i < 120; i++) { mtx.makeTranslation(0, -50, 0); this.fireMesh.setMatrixAt(i, mtx); }
    this.puffMesh.instanceMatrix.needsUpdate = true; this.fireMesh.instanceMatrix.needsUpdate = true;
    // fireballs (explosions)
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i]; f.t += dt;
      const r = 1 + f.t * 10, alpha = 1 - f.t / 0.9;
      if (f.t > 0.9) { this.fireballs.splice(i, 1); continue; }
      for (let k = 0; k < 3; k++) this.puff(f.x + rand(-1, 1), f.y + rand(0, 2), f.z + rand(-1, 1), 'fire', r * 0.5);
    }
    // sparks
    const pos = this.sparkPos; let n = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]; s.t += dt; s.vy -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.t > 0.6 || s.y < 0) { this.sparks.splice(i, 1); continue; }
      pos[n * 3] = s.x; pos[n * 3 + 1] = s.y; pos[n * 3 + 2] = s.z; n++;
    }
    this.sparkGeo.setDrawRange(0, n); this.sparkGeo.attributes.position.needsUpdate = true;
    if (!this.sparkPts) { this.sparkPts = new THREE.Points(this.sparkGeo, new THREE.PointsMaterial({ color: 0xffc46b, size: 0.25, transparent: true, depthWrite: false })); Render.scene.add(this.sparkPts); }
  },
  burstSparks(x, y, z, n = 12) { for (let i = 0; i < n; i++) this.sparks.push({ x, y, z, vx: rand(-5, 5), vy: rand(2, 7), vz: rand(-5, 5), t: 0 }); },

  // ---- update --------------------------------------------------------------------
  update(dt) {
    const px = Player.x, pz = Player.z;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const c = this.all[i];
      if (c === this.playerCar && Player.driving) { this.updateVisual(c, dt); continue; } // player module moves it
      if (c.ai && c.ai.type === 'traffic') this.updateTraffic(c, dt);
      else if (c.ai && c.ai.type === 'police') { /* police module drives */ }
      else if (c.ai && c.ai.type === 'flee') this.updateFlee(c, dt);
      else if (!c.parked && !c.driver && Math.hypot(c.vx, c.vz) > 0.2) this.stepCar(c, dt);
      else if (c.dead) { /* burning */ }
      else {
        // parked: settle to rest
        c.vx *= 0.8; c.vz *= 0.8;
        if (Math.hypot(c.vx, c.vz) > 0.2) this.stepCar(c, dt);
      }
      this.updateVisual(c, dt);
    }
    // traffic pool: despawn far cars, keep the count
    let traffic = 0;
    for (const c of this.all) if (c.ai && c.ai.type === 'traffic') traffic++;
    for (const c of [...this.all]) if (c.ai && c.ai.type === 'traffic' && Math.hypot(c.x - px, c.z - pz) > 260 && traffic > Q.traffic * 0.5) { this.remove(c); traffic--; }
    if (traffic < Q.traffic) this.spawnTraffic(false);
    this.updateEffects(dt);
  },
  updateFlee(c, dt) {
    // panicked civilian driver: drives away from the player along roads
    const ai = c.ai;
    ai.timer -= dt;
    if (Math.hypot(ai.tx - c.x, ai.tz - c.z) < 5 || ai.timer < 0) {
      const L = GRID.L; const i = L.indexOf(ai.nx), k = L.indexOf(ai.nz);
      if (i >= 0 && k >= 0) this.setNextNode(c, { x: ai.nx, z: ai.nz }, ai.nextDir); else this.setNextNode(c);
      ai.timer = 10;
    }
    const want = Math.atan2(ai.px - c.x, ai.pz - c.z);
    c.steer = damp(c.steer, clamp(wrapAngle(want - c.ry) * 1.8, -1, 1), 5, dt);
    const sp = Math.hypot(c.vx, c.vz); c.throttle = sp < 18 ? 1 : 0; c.brake = 0;
    this.stepCar(c, dt);
    if (Math.hypot(c.x - Player.x, c.z - Player.z) > 120) { c.ai.type = 'traffic'; c.ai.speed = rand(8, 12); }
  },

  updateVisual(c, dt) {
    const node = c.node;
    const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    const fwd = c.vx * fx + c.vz * fz;
    // wheel spin & steer (Kenney wheel nodes: x = steering axle, z = forward)
    c.wheelSpin += fwd * dt / 0.3;
    for (const k in c.wheels) {
      const w = c.wheels[k]; const front = k.includes('front');
      w.rotation.y = front ? -c.steer * 0.5 : 0;
      w.rotation.x = c.wheelSpin;
    }
    // ground follow + slope tilt
    const gy = World.groundY(c.x + fx * c.circleOff, c.z + fz * c.circleOff), gy2 = World.groundY(c.x - fx * c.circleOff, c.z - fz * c.circleOff);
    const gyMid = (gy + gy2) / 2;
    c.y = Math.abs(gyMid - c.y) < 1e-3 ? gyMid : damp(c.y, gyMid, 12, dt);
    node.position.set(c.x, c.y, c.z);
    const pitch = Math.atan2(gy2 - gy, c.circleOff * 2);
    node.rotation.set(pitch, c.ry, 0, 'YXZ');
    // body roll on turns
    const lat = -c.vx * fz + c.vz * fx;
    node.rotation.z = damp(node.rotation.z, -lat * 0.012 - c.steer * Math.abs(fwd) * 0.002, 6, dt);
    node.rotation.x = damp(node.rotation.x, pitch - (c.throttle - c.brake) * 0.02, 6, dt);
    // lights
    const night = Render.night;
    const on = c === this.playerCar || c.ai ? 1 : 0;
    c.headMat.color.setHex(0xfff1c8);
    c.lightCone.material.opacity = night > 0.05 && !c.dead && !c.parked ? 0.35 * night : 0;
    c.headlights.forEach((l) => { l.visible = !c.dead; l.material.color.setHex(night > 0.3 ? 0xfff1c8 : 0x8a8060); });
    const braking = c.brake > 0 || c.hand;
    c.tailMat.color.setHex(c.dead ? 0x000000 : braking ? 0xff2a2a : night > 0.3 ? 0x7a1414 : 0x4a1010);
    if (c.lightbar) {
      const f = Math.sin(Game.time * 14) > 0;
      c.lightbar[0].material.color.setHex(c.siren ? (f ? 0xff2040 : 0x400810) : 0x601020);
      c.lightbar[1].material.color.setHex(c.siren ? (!f ? 0x2a60ff : 0x101a60) : 0x102060);
    }
    // damage: smoke + fire
    if (c.onFire > 0) { c.onFire += dt; if (Math.random() < dt * 20) this.puff(c.x + rand(-0.5, 0.5), c.y + 1, c.z + rand(-0.5, 0.5), 'fire', 1.2); if (Math.random() < dt * 10) this.puff(c.x, c.y + 1.5, c.z, 'smoke', 1.5); }
    else if (c.health < c.maxHealth * 0.4 && Math.random() < dt * 6) this.puff(c.x + fx * c.halfL * 0.6, c.y + 0.8, c.z + fz * c.halfL * 0.6, 'smoke', 0.8);
    // skid marks
    if (c.skid > 0.4 && Math.abs(fwd) > 4) {
      for (const s of [-1, 1]) { const wx = c.x - fx * c.halfL * 0.7 * s + Math.cos(c.ry) * 0.6, wz = c.z - fz * c.halfL * 0.7 * s - Math.sin(c.ry) * 0.6; this.addSkid(wx, wz, c.ry, c.y); }
      if (c === this.playerCar) Audio2.skid(c.skid * Math.min(1, Math.abs(fwd) / 10));
    }
    // alarm
    if (c.alarm > 0) { c.alarm -= dt; if (Math.random() < dt * 2) Audio2.alarm(c); c.headlights.forEach((l) => l.material.color.setHex(Math.sin(Game.time * 20) > 0 ? 0xffffff : 0x222222)); }
    // distance culling for far traffic (keeps draw calls low)
    const d = Math.hypot(c.x - Render.camera.position.x, c.z - Render.camera.position.z);
    node.visible = d < 330;
  },
};
const RES = { x: 0, z: 0, px: 0, pz: 0, hit: 0, nx: 0, nz: 0 };
const UP = new THREE.Vector3(0, 1, 0);
