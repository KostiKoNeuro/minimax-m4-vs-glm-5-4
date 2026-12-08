// ---------------------------------------------------------------------------
// Pedestrians: Kenney mini-characters (cloned rigs), sidewalk walks, panic, knockdown
// ---------------------------------------------------------------------------
const PED_MODELS = ['char-male-b', 'char-male-c', 'char-male-d', 'char-male-e', 'char-female-b', 'char-female-c', 'char-female-d', 'char-worker'];
const PED_SCALE = 2.75; // 0.67 -> 1.84 m

const Peds = {
  all: [], group: null, mixers: [],
  init() {
    this.group = new THREE.Group(); Render.scene.add(this.group);
    // sidewalk loop graph: corners of every block (sidewalk mid-line, 6.85 from road center)
    const off = (GRID.walkIn + GRID.walkOut) / 2;
    this.loops = [];
    for (let ix = 0; ix < 8; ix++) for (let iz = 0; iz < 8; iz++) {
      const [cx, cz] = blockCenter(ix, iz);
      const pts = [[cx - 40 + off, cz - 40 + off], [cx + 40 - off, cz - 40 + off], [cx + 40 - off, cz + 40 - off], [cx - 40 + off, cz + 40 - off]];
      this.loops.push({ pts, cx, cz });
    }
    for (let i = 0; i < Q.peds; i++) this.spawn(true);
  },
  spawn(initial) {
    const model = pick(PED_MODELS);
    const m = Assets.models[model]; if (!m) return null;
    const node = SkeletonUtils.clone(m.scene);
    node.scale.setScalar(PED_SCALE);
    this.group.add(node);
    const ped = { node, model, x: 0, z: 0, y: 0, ry: 0, speed: rand(1.1, 1.7), state: 'walk', loop: null, seg: 0, target: null, mixer: new THREE.AnimationMixer(node), actions: {}, dead: false, deadT: 0, panic: 0, lastHit: 0, visibleDist: 1 };
    for (const clip of m.animations) { const a = ped.mixer.clipAction(clip); a.play(); a.enabled = false; a.setEffectiveWeight(0); ped.actions[clip.name] = a; }
    this.setAnim(ped, 'walk');
    // place on a random loop segment
    this.loop = null;
    const loop = initial ? pick(this.loops) : this.nearestLoop(Player.x, Player.z, 60);
    if (!loop) return null;
    const k = randi(0, 3), t = Math.random();
    const a = loop.pts[k], b = loop.pts[(k + 1) % 4];
    ped.x = lerp(a[0], b[0], t); ped.z = lerp(a[1], b[1], t);
    ped.loop = loop; ped.seg = k; ped.dir = Math.random() < 0.5 ? 1 : -1;
    ped.node.position.set(ped.x, World.groundY(ped.x, ped.z), ped.z);
    this.all.push(ped);
    return ped;
  },
  nearestLoop(x, z, maxD) {
    let best = null, bd = maxD;
    for (const l of this.loops) { const d = Math.hypot(l.cx - x, l.cz - z); if (d < bd) { bd = d; best = l; } }
    return best;
  },
  setAnim(ped, name, fade = 0.25) {
    if (ped.current === name) return;
    const next = ped.actions[name] || ped.actions.idle; if (!next) return;
    const prev = ped.actions[ped.current];
    next.reset(); next.enabled = true; next.setEffectiveTimeScale(1); next.setEffectiveWeight(1); next.fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    ped.current = name;
  },
  hitByCar(car) {
    const sp = Math.hypot(car.vx, car.vz);
    if (sp < 2) return;
    const fx = Math.sin(car.ry), fz = Math.cos(car.ry);
    for (const p of this.all) {
      if (p.dead) continue;
      const dx = p.x - car.x, dz = p.z - car.z, d = Math.hypot(dx, dz);
      if (d > car.halfL + 0.6) continue;
      const f = (dx * fx + dz * fz) / (d || 1);
      if (f > 0.3 || d < 1.2) this.knockdown(p, car.vx * 0.8, car.vz * 0.8, sp, car);
    }
  },
  knockdown(p, vx, vz, sp, by) {
    if (p.dead) return;
    p.dead = true; p.deadT = 0; p.state = 'dead';
    p.vx = vx; p.vz = vz; p.vy = 2 + sp * 0.08;
    this.setAnim(p, 'die', 0.05);
    Audio2.thud(p.x, p.z);
    if (by === Vehicles.playerCar) { if (Game.time - Police.lastPedHit > 1.5) { Police.lastPedHit = Game.time; Police.reportCrime('hit_ped', sp > 8 ? 1 : 0.6); } Player.onHitPed(sp); }
    this.panicNear(p.x, p.z, 20);
  },
  panicNear(x, z, r) {
    for (const p of this.all) { if (p.dead) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < r) { p.panic = Math.max(p.panic, 4 + rand(0, 3)); p.state = 'flee'; p.fleeX = x; p.fleeZ = z; } }
  },
  update(dt) {
    const px = Player.x, pz = Player.z;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const p = this.all[i];
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d > 140 && !p.panic) { // recycle far peds near the player
        const loop = this.nearestLoop(px, pz, 90);
        if (loop) { p.loop = loop; const k = randi(0, 3); const t = Math.random(); const a = loop.pts[k], b = loop.pts[(k + 1) % 4]; p.x = lerp(a[0], b[0], t); p.z = lerp(a[1], b[1], t); p.seg = k; p.state = 'walk'; p.dead = false; this.setAnim(p, 'walk'); }
        continue;
      }
      if (p.dead) { this.updateDead(p, dt); p.mixer.update(dt); continue; }
      if (p.panic > 0) { p.panic -= dt; this.updateFlee(p, dt, px, pz); }
      else this.updateWalk(p, dt);
      p.node.position.set(p.x, World.groundY(p.x, p.z), p.z);
      p.node.rotation.y = p.ry;
      p.mixer.update(dt);
      // cull far
      p.node.visible = d < 120;
    }
  },
  updateWalk(p, dt) {
    const loop = p.loop; if (!loop) return;
    const a = loop.pts[p.seg], b = loop.pts[(p.seg + 1) % 4];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const tx = a[0] + dx * (p.dir > 0 ? 1 : 0), tz = a[1] + dz * (p.dir > 0 ? 1 : 0);
    // walk toward b if dir>0 else a
    const gx = p.dir > 0 ? b[0] : a[0], gz = p.dir > 0 ? b[1] : a[1];
    const ex = gx - p.x, ez = gz - p.z, d = Math.hypot(ex, ez);
    if (d < 0.6) { p.seg = (p.seg + (p.dir > 0 ? 1 : 3)) % 4; if (Math.random() < 0.15) p.dir *= -1; return; }
    const want = Math.atan2(ex, ez);
    p.ry = wrapAngle(p.ry + clamp(wrapAngle(want - p.ry), -3 * dt, 3 * dt));
    p.x += Math.sin(p.ry) * p.speed * dt; p.z += Math.cos(p.ry) * p.speed * dt;
  },
  updateFlee(p, dt, px, pz) {
    if (p.state !== 'flee') { p.state = 'flee'; this.setAnim(p, 'sprint', 0.15); }
    // run away from the threat (player / explosion), roughly along sidewalks
    let ax = p.x - px, az = p.z - pz; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    const want = Math.atan2(ax, az);
    p.ry = wrapAngle(p.ry + clamp(wrapAngle(want - p.ry), -5 * dt, 5 * dt));
    const sp = 4.2;
    p.x += Math.sin(p.ry) * sp * dt; p.z += Math.cos(p.ry) * sp * dt;
    const r = resolveStatic(p.x, p.z, 0.35, RES, 0, 1.8);
    if (r.hit) { p.x = r.x; p.z = r.z; p.ry += 1.5 * dt; }
    if (p.panic <= 0) { p.state = 'walk'; this.setAnim(p, 'walk', 0.3); const loop = this.nearestLoop(p.x, p.z, 60); if (loop) p.loop = loop; p.seg = this.nearestSeg(loop, p.x, p.z); }
  },
  nearestSeg(loop, x, z) { let best = 0, bd = 1e9; loop.pts.forEach((pt, i) => { const d = Math.hypot(pt[0] - x, pt[1] - z); if (d < bd) { bd = d; best = i; } }); return best; },
  updateDead(p, dt) {
    p.deadT += dt;
    if (p.deadT > 0.1) { p.vy -= 9.8 * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y = Math.max(0, p.y + p.vy * dt); p.vx *= 0.9; p.vz *= 0.9; }
    p.node.position.set(p.x, World.groundY(p.x, p.z) + p.y, p.z);
    if (p.deadT > 25) { p.dead = false; p.y = 0; p.state = 'walk'; this.setAnim(p, 'walk'); const loop = this.nearestLoop(p.x, p.z, 80); if (loop) { p.loop = loop; p.seg = this.nearestSeg(loop, p.x, p.z); } }
  },
};
