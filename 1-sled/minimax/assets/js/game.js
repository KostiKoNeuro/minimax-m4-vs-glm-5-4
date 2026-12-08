/* TUBE RUSH — game: state machine, tube physics, collisions, crashes, camera, HUD. */
(function () {
  'use strict';
  const G = window.G, C = G.cfg, T = G.terrain, W = G.world, K = G.course, SM = G.speedModel;
  const I = G.IDX, clamp = G.clamp, lerp = G.lerp, smooth = G.smoothstep;
  const rnd = Math.random;
  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const STORE = 'tuberush.v1';
  const S0 = 3;                                   // the run starts 3 m down from the top
  const NET = SM.slopeAcc - SM.MU * C.GRAV * 0.958;
  const STEER_ACC = 22, STEER_DAMP = 2.6, MAX_LAT = 9;

  let botOn = qs.get('bot') === '1';
  let forcedSeed = null;
  let save = { record: 0, muted: false };
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) save = Object.assign(save, JSON.parse(raw));
  } catch (e) { /* storage unavailable: play without a saved record */ }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(save)); } catch (e) { /* ignore */ } }

  let state = 'boot';        // boot | title | playing | crashed | paused
  let time = 0, timeScale = 1, hitStopT = 0, crashT = 0, panelShown = false, panelT = 0, celebrated = false;
  let crashKind = 'tree', crashSpeed = 0, boostFov = 0, sprayAcc = 0;
  let scene, camera, tube, rig, rd, pose, scarf, hat;
  const S = { h: 0, hx: 0, hs: 0 };
  const nearList = [];
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
  const _w = new THREE.Vector3(), _an = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

  const H = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, tucking: false,
    dist: 0, air: 0, airTotal: 0, top: 0, near: 0, jumps: 0,
    up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(0, 0, -1), right: new THREE.Vector3(1, 0, 0),
    arms: 0, tuck: 0, steer: 0, flip: 0, flipRate: 0,
  };
  const cam = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 64, roll: 0, snap: true };
  const el = {};
  const hud = { d: -1, rec: -1, kmh: -1 };

  // ------------------------------------------------------------------ setup
  function buildHero() {
    scene = G.scene.scene; camera = G.scene.camera;
    tube = G.buildTube();
    rig = G.buildCharacter(G.HERO_PAL, { bare: true });
    hat = rig.hat;
    rd = new G.Ragdoll(1);
    rd.hitObstacle = function (ob, pi) {
      if (ob.kind === 'snowman') K.explodeSnowman(ob, rd.v[pi * 3] * 0.6, 2, rd.v[pi * 3 + 2] * 0.6);
      else if (ob.kind === 'skier') K.knockSkier(ob, rd.v[pi * 3] * 0.9, 2.5, rd.v[pi * 3 + 2] * 0.9);
    };
    pose = new Float32Array(I.N * 3);
    scarf = G.buildScarf(G.HERO_PAL.scarf);
    scene.add(tube, rig.group, scarf.mesh);
  }

  function resetHero(go) {
    const x = T.center(S0);
    T.sample(x, -S0, S);
    const l = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
    H.x = x; H.z = -S0; H.y = S.h + C.TUBE_Y;
    const v = go ? C.START_SPEED : 0;
    H.vx = 0; H.vy = S.hs * l * v; H.vz = -l * v;
    H.grounded = true; H.tucking = false;
    H.dist = 0; H.air = 0; H.airTotal = 0; H.top = 0; H.near = 0; H.jumps = 0;
    H.arms = 0; H.tuck = 0; H.steer = 0; H.flip = 0; H.flipRate = 0;
    H.up.set(-S.hx * l, l, S.hs * l);
    orientTube(0, true);
    placeTube();
    rd.kinematic = true; rd.resting = false;
    rd.snap(_m, G.poses.SIT);
    G.updateRig(rig, rd);
    scarf.inited = false;
    if (hat.parent !== rig.head) {
      rig.head.add(hat);
      hat.position.set(0, 0, 0); hat.quaternion.identity(); hat.scale.setScalar(1);
    }
    if (tube.parent !== scene) scene.add(tube);
    rig.group.visible = true;
  }

  function newWorld(seed) {
    K.s0 = S0;
    K.reset(seed, save.record + S0);
    W.update(0);
  }
  // the start banner hangs right over the camera on the title screen, so it is only shown once you ride
  function showStartGate(v) {
    for (let i = 0; i < K.gates.length; i++) if (!K.gates[i].record) K.gates[i].group.visible = v;
  }
  function randomSeed() {
    if (forcedSeed !== null) return forcedSeed;
    const q = qs.get('seed');
    if (q !== null && q !== '') return (parseInt(q, 10) >>> 0) || 1;
    return (rnd() * 4294967296) >>> 0;
  }

  // ------------------------------------------------------------ tube motion
  function stepTube(dt, steer, tuck, brake) {
    const s = -H.z;
    if (H.grounded) {
      T.sample(H.x, H.z, S);
      const inv = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
      const nx = -S.hx * inv, ny = inv, nz = S.hs * inv;
      const sp = Math.hypot(H.vx, H.vy, H.vz);
      // gravity along the surface, drag, friction, brake
      const gn = -C.GRAV * ny;
      let ax = -gn * nx, ay = -C.GRAV - gn * ny, az = -gn * nz;
      const vt = SM.vTerm(s);
      const dec = (NET / (vt * vt)) * (tuck ? 0.72 : 1) * sp * sp + SM.MU * C.GRAV * ny + (brake ? 4.5 : 0);
      if (sp > 1e-3) { ax -= H.vx / sp * dec; ay -= H.vy / sp * dec; az -= H.vz / sp * dec; }
      // steering: lateral velocity relative to the meandering track
      const vRel = H.vx + T.dCenter(s) * H.vz;
      let aLat = steer * STEER_ACC - vRel * STEER_DAMP;
      const u = H.x - T.center(s);
      if (u > 16.5) aLat -= (u - 16.5) * 9; else if (u < -16.5) aLat -= (u + 16.5) * 9;
      H.vx += (ax + aLat) * dt; H.vy += ay * dt; H.vz += az * dt;
      const sp1 = Math.hypot(H.vx, H.vy, H.vz);
      H.x += H.vx * dt; H.z += H.vz * dt;
      const yBall = H.y + H.vy * dt - 0.5 * C.GRAV * dt * dt;
      T.sample(H.x, H.z, S);
      const inv2 = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
      const gy = S.h + C.TUBE_Y / inv2;
      if (gy < yBall - 0.004) {
        // the ground fell away: we are flying
        H.y = yBall; H.grounded = false; H.air = 0; H.flip = 0; H.flipRate = 0;
        const vh = Math.hypot(H.vx, H.vz);
        const vy0 = H.vy + C.SLOPE * vh;
        const hgt = Math.max(0, H.y - C.TUBE_Y - S.h);
        const tAir = (vy0 + Math.sqrt(Math.max(0, vy0 * vy0 + 2 * C.GRAV * hgt))) / C.GRAV;
        if (tAir > 0.85) {
          H.flipRate = Math.PI * 2 / tAir;
          G.audio.play('jump', { pitch: 0.9 + rnd() * 0.25 });
        }
      } else {
        H.y = gy;
        const nx2 = -S.hx * inv2, ny2 = inv2, nz2 = S.hs * inv2;
        const vn = H.vx * nx2 + H.vy * ny2 + H.vz * nz2;
        H.vx -= nx2 * vn; H.vy -= ny2 * vn; H.vz -= nz2 * vn;
        const k = sp1 / (Math.hypot(H.vx, H.vy, H.vz) || 1);
        H.vx *= k; H.vy *= k; H.vz *= k;
      }
    } else {
      H.air += dt;
      const sp = Math.hypot(H.vx, H.vy, H.vz);
      const dec = 0.0016 * sp * sp;
      H.vx += (steer * 5.5 - (sp > 1e-3 ? H.vx / sp * dec : 0)) * dt;
      H.vy -= (C.GRAV + (sp > 1e-3 ? H.vy / sp * dec : 0)) * dt;
      H.vz -= (sp > 1e-3 ? H.vz / sp * dec : 0) * dt;
      H.x += H.vx * dt; H.y += H.vy * dt; H.z += H.vz * dt;
      T.sample(H.x, H.z, S);
      const inv = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
      const gy = S.h + C.TUBE_Y / inv;
      if (H.y <= gy) {
        H.y = gy;
        const nx = -S.hx * inv, ny = inv, nz = S.hs * inv;
        const vn = H.vx * nx + H.vy * ny + H.vz * nz;
        if (vn < 0) { H.vx -= nx * vn; H.vy -= ny * vn; H.vz -= nz * vn; }
        H.grounded = true;
        onLand(-vn, H.air);
        H.air = 0;
      }
    }
    checkObstacles();
  }

  function onLand(impact, air) {
    if (air > 0.4) {
      H.airTotal += air; H.jumps++;
      G.fx.burst(H.x, H.y - 0.15, H.z, Math.min(28, 6 + impact * 2.5), 2.5 + impact * 0.3, H.vx * 0.2, H.vz * 0.2);
      G.fx.shake(Math.min(0.45, 0.1 + impact * 0.035));
      G.audio.play('land', { pitch: clamp(0.5 + impact * 0.08, 0.5, 1.3) });
      G.fx.popup(H.flip > 0.8 ? 'FRONT FLIP!' : 'AIR ' + air.toFixed(1) + ' s', H.x, H.y + 2.3, H.z, 'air');
    } else if (impact > 3) {
      G.audio.play('land', { pitch: 0.5 });
    }
    H.flip = 0; H.flipRate = 0;
  }

  function orientTube(dt, snap) {
    if (H.grounded) {
      T.normal(H.x, H.z, _n);
      if (snap) H.up.copy(_n); else H.up.lerp(_n, 1 - Math.exp(-22 * dt)).normalize();
    } else if (H.flipRate !== 0) {
      const a = H.flipRate * dt;
      const c = Math.cos(a), sn = Math.sin(a);
      _a.copy(H.up).multiplyScalar(c).addScaledVector(H.fwd, sn);
      _b.copy(H.fwd).multiplyScalar(c).addScaledVector(H.up, -sn);
      H.up.copy(_a); H.fwd.copy(_b);
      H.flip += a / (Math.PI * 2);
      if (H.flip >= 1) H.flipRate = 0;
    }
    _a.set(H.vx, H.vy, H.vz);
    if (_a.lengthSq() < 0.25) _a.set(0, 0, -1);
    _a.addScaledVector(H.up, -_a.dot(H.up));
    if (_a.lengthSq() < 1e-6) _a.set(0, 0, -1).addScaledVector(H.up, H.up.z);
    _a.normalize();
    if (snap) H.fwd.copy(_a);
    else {
      H.fwd.lerp(_a, 1 - Math.exp(-14 * dt));
      H.fwd.addScaledVector(H.up, -H.fwd.dot(H.up));
      if (H.fwd.lengthSq() < 1e-6) H.fwd.copy(_a); else H.fwd.normalize();
    }
    H.right.crossVectors(H.fwd, H.up).normalize();
  }

  // writes the tube transform into _m (shared by the tube mesh and the hero)
  function placeTube() {
    const roll = H.steer * (H.grounded ? 0.15 : 0.05);
    const c = Math.cos(roll), sn = Math.sin(roll);
    _a.copy(H.right).multiplyScalar(c).addScaledVector(H.up, -sn);
    _b.copy(H.up).multiplyScalar(c).addScaledVector(H.right, sn);
    _c.copy(H.fwd).negate();
    _m.makeBasis(_a, _b, _c);
    _m.setPosition(H.x, H.y, H.z);
    tube.quaternion.setFromRotationMatrix(_m);
    tube.position.set(H.x, H.y, H.z);
    return _m;
  }

  function updateHeroPose(dt, tuck) {
    H.arms = G.damp(H.arms, H.grounded ? 0 : 1, 9, dt);
    H.tuck = G.damp(H.tuck, tuck && H.grounded ? 1 : 0, 9, dt);
    const p = G.blendPose(pose, G.poses.SIT, G.poses.SIT_UP, H.arms);
    G.blendPose(p, p, G.poses.SIT_TUCK, H.tuck);
    rd.drive(_m, p, dt, 45);
    G.updateRig(rig, rd);
  }
  function updateScarf(dt) {
    const p = rd.p, v = rd.v, h = I.HEAD * 3, c = I.CHEST * 3;
    _an.set(p[h] + (p[c] - p[h]) * 0.42, p[h + 1] + (p[c + 1] - p[h + 1]) * 0.42, p[h + 2] + (p[c + 2] - p[h + 2]) * 0.42);
    _w.set(-v[c], -v[c + 1] + 1.5, -v[c + 2]);
    G.updateScarf(scarf, _an, _w, time, dt);
  }

  // -------------------------------------------------------------- collisions
  function checkObstacles() {
    const obs = K.obstacles;
    const hy = H.y - C.TUBE_Y;
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      if (!ob.alive || ob.kind === 'ramp') continue;
      const dz = ob.z - H.z;
      if (dz > 4 || dz < -4) continue;
      const dx = ob.x - H.x;
      if (dx > 4 || dx < -4) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (ob._d === undefined || d < ob._d) ob._d = d;
      if (d < ob.r + 0.64 && hy - ob.y < ob.h) { crash(ob); return; }
    }
  }
  function checkPassed() {
    const sp = Math.hypot(H.vx, H.vy, H.vz);
    const obs = K.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      if (ob.passed || ob.kind === 'ramp' || !ob.alive) continue;
      if (H.z > ob.z - 2.2) continue;
      ob.passed = true;
      if (ob._d !== undefined && ob._d < ob.r + 2.1 && sp > 15 && H.y - C.TUBE_Y - ob.y < ob.h + 1) nearMiss(ob);
    }
  }
  function nearMiss(ob) {
    H.near++;
    H.vx *= 1.05; H.vy *= 1.05; H.vz *= 1.05;
    boostFov = Math.min(9, boostFov + 5);
    G.fx.popup(rnd() < 0.5 ? 'CLOSE!' : 'WHOOSH!', ob.x, ob.y + ob.h * 0.7 + 0.8, ob.z, 'bonus');
    G.audio.play('boost', { pitch: 0.9 + rnd() * 0.3 });
    G.fx.shake(0.1);
  }
  function checkGates(s) {
    for (let i = 0; i < K.gates.length; i++) {
      const g = K.gates[i];
      if (g.passed || s < g.s) continue;
      g.passed = true;
      if (g.record) {
        // confetti cannons just beyond the line, so it falls around you as you ride through
        G.fx.confetti(g.x - 6, g.y + 7, g.z - 9, 60);
        G.fx.confetti(g.x + 6, g.y + 7, g.z - 9, 60);
        if (!celebrated) celebrate();
      } else {
        G.fx.popup('GO!', g.x, g.y + 4.5, g.z, 'bonus');
        G.audio.play('go');
      }
    }
  }
  function checkRecord() {
    if (!celebrated && save.record > 0 && H.dist > save.record) celebrate();
  }
  function celebrate() {
    celebrated = true;
    G.fx.center('NEW RECORD!', 'record');
    G.audio.play('fanfare');
    el.recBox.classList.add('new');
  }

  // ------------------------------------------------------------------- crash
  function crash(ob) {
    if (state !== 'playing') return;
    state = 'crashed';
    crashT = 0; panelShown = false; crashKind = ob.kind;
    const sp = Math.hypot(H.vx, H.vy, H.vz);
    crashSpeed = sp;
    let nx = H.x - ob.x, nz = H.z - ob.z;
    let d = Math.hypot(nx, nz);
    if (d < 0.05) { nx = H.vx / (sp || 1); nz = H.vz / (sp || 1); d = 1; }
    nx /= d; nz /= d;
    const vn = H.vx * nx + H.vz * nz;              // negative while moving into the obstacle
    const tx = H.vx - nx * vn, tz = H.vz - nz * vn;

    // the hero goes limp
    rd.release();
    const c = rd.center(_c);
    const wr = -(3.2 + sp * 0.34);                 // forward tumble about the lateral axis
    rd.setVelocity(tx * 0.82 - nx * vn * 0.22, 3.4 + sp * 0.17 + Math.max(0, H.vy) * 0.3, tz * 0.82 - nz * vn * 0.22,
      H.right.x * wr + (rnd() - 0.5) * 5, (rnd() - 0.5) * 5, H.right.z * wr + (rnd() - 0.5) * 5, c.x, c.y, c.z);

    // the tube flies off on its own
    const tb = K.spawnTubeBody(tube.position, tube.quaternion, _a.set(0, 0, 0), _b.set(0, 0, 0));
    tb.vel.set(tx * 0.75 - nx * vn * 0.45 + (rnd() - 0.5) * 2.5, 4.2 + sp * 0.13, tz * 0.75 - nz * vn * 0.45 + (rnd() - 0.5) * 2.5);
    tb.ang.set((rnd() - 0.5) * 16, (rnd() - 0.5) * 9, (rnd() - 0.5) * 16);
    K.addBody(tb.setMesh(tube));

    // and so does the hat
    hat.getWorldPosition(_a);
    hat.getWorldQuaternion(_q);
    scene.add(hat);
    const hb = new G.Body({ mass: 0.4, inertia: [0.012, 0.012, 0.012], shapes: [{ x: 0, y: 0.08, z: 0, r: 0.2 }], rest: 0.25, fric: 0.8, drag: 11, angDamp: 0.6 });
    hb.pos.copy(_a); hb.quat.copy(_q);
    hb.vel.set(H.vx * 0.5 + (rnd() - 0.5) * 5, 5 + rnd() * 4, H.vz * 0.5 + (rnd() - 0.5) * 5);
    hb.ang.set((rnd() - 0.5) * 18, (rnd() - 0.5) * 18, (rnd() - 0.5) * 18);
    hb.boundR = 0.25;
    K.addBody(hb.setMesh(hat));

    if (ob.kind === 'tree') {
      K.shakeTree(ob, 1);
      G.fx.popup('WHAM!', ob.x, ob.y + 2.8, ob.z, 'crash');
      G.audio.play('crash');
    } else if (ob.kind === 'rock') {
      G.fx.popup('BONK!', ob.x, ob.y + 2.0, ob.z, 'crash');
      G.audio.play('crash', { pitch: 0.8 });
      G.audio.play('boing');
    } else if (ob.kind === 'snowman') {
      K.explodeSnowman(ob, H.vx * 0.55, 3, H.vz * 0.55);
      G.fx.flash('#ffffff', 0.8, 0.55);
      G.audio.play('crash', { pitch: 1.1 });
    } else {
      K.knockSkier(ob, H.vx * 0.9, 2.5, H.vz * 0.9);
      G.fx.popup('WHAM!', ob.x, ob.y + 2.6, ob.z, 'crash');
      G.audio.play('crash');
    }
    G.fx.shake(0.9);
    G.fx.trailPush(0, 0, 0, 0, false);
    el.hint.classList.remove('show');
    hitStopT = 0.065;
    timeScale = 0.2;
    G.audio.music(false);
  }

  const TITLES = {
    tree: ['TIMBER!', 'TREE HUGGER!', 'SPLINTERED!', 'WOOD YOU NOT!'],
    rock: ['BONK!', 'ROCK ON!', 'SOLID AS A ROCK!', 'THUD!'],
    snowman: ['FROZEN SOLID!', 'COLD FEET!', 'SNOWBLIND!', 'FROSTBITE!'],
    skier: ['YARD SALE!', 'TRAFFIC JAM!', 'TANGLED!', 'SORRY, PAL!'],
  };
  function showPanel() {
    panelShown = true; panelT = crashT;
    const d = Math.floor(H.dist);
    const isRec = d > save.record;
    if (isRec) { save.record = d; persist(); }
    el.crashTitle.textContent = TITLES[crashKind][(rnd() * 4) | 0];
    el.crashDist.textContent = d;
    el.crashRec.textContent = isRec ? 'NEW RECORD!' : 'RECORD ' + save.record + ' m';
    el.crashRec.className = isRec ? 'new' : '';
    el.crashStats.textContent = 'Top speed ' + Math.round(H.top * 3.6) + ' km/h  ·  Air ' + H.airTotal.toFixed(1) +
      ' s  ·  Close calls ' + H.near;
    const score = rd.spin / (Math.PI * 2) * 0.55 + rd.bounces * 0.3 + H.airTotal * 0.45 + H.near * 0.35 + crashSpeed / 45 * 1.6;
    const n = clamp(Math.round(score / 2), 1, 5);
    let stars = '';
    for (let i = 0; i < 5; i++) stars += '<span class="' + (i < n ? 'on' : '') + '">★</span>';
    el.crashStars.innerHTML = stars;
    el.crash.classList.add('show');
    el.crashAgain.classList.remove('ready');
    void el.crashAgain.offsetWidth;
    el.crashAgain.classList.add('ready');
    if (!isRec && save.record > 0) G.audio.play('fail');
  }

  // -------------------------------------------------------------- autopilot
  function botSteer() {
    const s = -H.z, sp = Math.max(8, Math.hypot(H.vx, H.vz));
    const look = clamp(sp * 1.35, 16, 62);
    const cx = T.center(s);
    const curU = H.x - cx;
    let best = curU, bestCost = 1e9;
    const obs = K.obstacles;
    const ramps = T.ramps;
    for (let u = -8.4; u <= 8.41; u += 0.7) {
      let cost = Math.abs(u - curU) * 0.1 + Math.max(0, Math.abs(u) - 7.2) * 1.2;
      for (let i = 0; i < obs.length; i++) {
        const ob = obs[i];
        if (!ob.alive || ob.kind === 'ramp') continue;
        const ds = -ob.z - s;
        if (ds < -1.5 || ds > look) continue;
        let ux;
        if (ob.kind === 'skier') ux = K.skierU(ob, ob.s0 + ob.v * (ob.t + Math.max(0, ds) / sp));
        else ux = ob.x - T.center(-ob.z);
        const gap = Math.abs(ux - u) - (ob.r + 2.0);
        if (gap < 0) cost += (1.5 - gap) * (2 + 6 * (1 - ds / look));
        else if (gap < 1.5) cost += (1.5 - gap) * 1.2;
      }
      // jumps are fun: lean towards the next kicker when nothing is in the way
      for (let i = 0; i < ramps.length; i++) {
        const ds = ramps[i].s0 - s;
        if (ds > 4 && ds < look * 1.3 && Math.abs(ramps[i].x0 - T.center(ramps[i].s0) - u) < 1.6) cost -= 0.5;
      }
      if (cost < bestCost) { bestCost = cost; best = u; }
    }
    return clamp((best - curU) * 1.0 - (H.vx - T.dCenter(s) * sp) * 0.3, -1, 1);
  }

  // ------------------------------------------------------------------ ticks
  function tickTitle(dt) {
    H.arms = 0.06 + 0.06 * Math.sin(time * 2.2);
    placeTube();
    updateHeroPose(dt, false);
    updateScarf(dt);
    K.updateSkiers(dt, -H.z);
    G.fx.trailPush(0, 0, 0, 0, false);
  }

  function tickPlaying(dt) {
    let steer = clamp(G.input.axisX + G.input.padX, -1, 1);
    let tuck = G.input.up || G.input.padY < -0.4;
    const brake = G.input.down || G.input.padY > 0.4;
    if (botOn) { steer = botSteer(); tuck = false; }
    H.steer = G.damp(H.steer, steer, 12, dt);
    H.tucking = tuck;
    K.updateSkiers(dt, -H.z);
    const n = Math.max(1, Math.ceil(dt / C.SUB_DT)), h = dt / n;
    for (let i = 0; i < n; i++) {
      stepTube(h, steer, tuck, brake);
      if (state !== 'playing') return;
    }
    const sp = Math.hypot(H.vx, H.vy, H.vz);
    if (sp > H.top) H.top = sp;
    if (-H.z - S0 > H.dist) H.dist = -H.z - S0;
    W.update(-H.z);
    orientTube(dt, false);
    placeTube();
    updateHeroPose(dt, tuck);
    updateScarf(dt);
    K.stepSkierRagdolls(dt);
    K.stepBodies(dt, H.z);
    G.fx.trailPush(H.x, H.z, H.right.x, H.right.z, H.grounded);
    if (H.grounded && sp > 5) {
      sprayAcc += dt * (14 + sp * 1.6) * (1 + Math.abs(H.steer) * 1.5);
      const cnt = Math.floor(sprayAcc);
      sprayAcc -= cnt;
      for (let i = 0; i < cnt; i++) {
        const side = rnd() < 0.5 ? -1 : 1, lat = side * (0.4 + rnd() * 0.3), kick = side * (1 + rnd() * 2.2);
        G.fx.spray(H.x + H.right.x * lat - H.fwd.x * 0.3, H.y - 0.14, H.z + H.right.z * lat - H.fwd.z * 0.3,
          H.vx * 0.35 + H.right.x * kick, 0.8 + sp * 0.04, H.vz * 0.35 + H.right.z * kick, 1, 0.17 + sp * 0.005);
      }
    }
    checkPassed();
    checkGates(-H.z);
    checkRecord();
    if (H.dist > 130) el.hint.classList.remove('show');
  }

  function tickCrashed(dt, rdt) {
    crashT += rdt;
    timeScale = lerp(0.2, 1, smooth(0.12, 1.3, crashT));
    if (!rd.resting) {
      const c = rd.center(_c);
      const near = K.near(c.x, c.z, nearList);
      const n = Math.max(1, Math.ceil(dt / C.SUB_DT)), h = dt / n;
      for (let i = 0; i < n && !rd.resting; i++) rd.step(h, near);
      G.updateRig(rig, rd);
      if (rd.impact > 5) {
        G.fx.burst(rd.impactX, rd.impactY - 0.1, rd.impactZ, Math.min(12, 3 + rd.impact * 0.5), 2 + rd.impact * 0.15);
        G.audio.play('land', { pitch: clamp(rd.impact / 11, 0.4, 1.2) });
        G.fx.shake(Math.min(0.4, rd.impact * 0.03));
      }
      const s = -rd.center(_c).z;
      if (s - S0 > H.dist) H.dist = s - S0;
      W.update(s);
      checkGates(s);
      checkRecord();
      if (rd.resting) {
        const p = rd.p;
        G.fx.starsOn(p[I.HEAD * 3], p[I.HEAD * 3 + 1] + 0.5, p[I.HEAD * 3 + 2]);
      }
    }
    updateScarf(dt);
    K.stepSkierRagdolls(dt);
    K.stepBodies(dt, rd.p[I.BELLY * 3 + 2]);
    if (!panelShown && crashT > 1.45) showPanel();
  }

  function tick(rdt) {
    G.input.pollGamepad();
    if (hitStopT > 0) { hitStopT -= rdt; return; }
    const dt = rdt * timeScale;
    time += dt;
    if (state === 'title') tickTitle(dt);
    else if (state === 'playing') tickPlaying(dt);
    else if (state === 'crashed') tickCrashed(dt, rdt);
    K.animate(dt);
    const sp = state === 'crashed' ? rd.speed() : Math.hypot(H.vx, H.vy, H.vz);
    G.fx.update(dt, rdt, state === 'title' ? 0 : sp);
    updateCamera(rdt);
    G.scene.update(rdt, state === 'crashed' ? rd.center(_c) : _c.set(H.x, H.y, H.z), time);
    updateHud();
    G.audio.update(rdt, {
      speed: state === 'title' ? 0 : sp, grounded: state === 'playing' && H.grounded,
      ride: state === 'playing', playing: state === 'playing' || state === 'title',
    });
  }

  // ----------------------------------------------------------------- camera
  function updateCamera(rdt) {
    let tx, ty, tz, lx, ly, lz, fovT, lam = 10;
    if (state === 'title') {
      const a = Math.sin(time * 0.25) * 0.55;
      tx = H.x + Math.sin(a) * 6.2; tz = H.z + Math.cos(a) * 6.2; ty = H.y + 2.5;
      lx = H.x; ly = H.y + 0.9; lz = H.z - 2.5;
      fovT = 58; lam = 3;
    } else if (state === 'crashed') {
      const c = rd.center(_c);
      const a = 0.25 + crashT * 0.2, r = 6.4;
      tx = c.x + Math.sin(a) * r; tz = c.z + Math.cos(a) * r; ty = c.y + 2.5;
      lx = c.x; ly = c.y + 0.35; lz = c.z;
      fovT = 58; lam = 5;
    } else {
      const sp = Math.hypot(H.vx, H.vy, H.vz), k = clamp(sp / 46, 0, 1);
      const back = 5.2 + k * 1.4 + (H.grounded ? 0 : 1.2);
      tx = H.x - H.vx * 0.05; tz = H.z + back; ty = H.y + 2.5 + back * 0.3;
      lx = H.x + H.vx * 0.12; ly = H.y - 0.5; lz = H.z - 5;
      fovT = 58 + k * 24 + boostFov;
    }
    boostFov = G.damp(boostFov, 0, 3, rdt);
    if (cam.snap) {
      cam.x = tx; cam.y = ty; cam.z = tz; cam.lx = lx; cam.ly = ly; cam.lz = lz; cam.fov = fovT; cam.roll = 0;
      cam.snap = false;
    } else {
      cam.x = G.damp(cam.x, tx, lam, rdt);
      cam.z = G.damp(cam.z, tz, lam + 4, rdt);
      cam.y = G.damp(cam.y, ty, state === 'playing' ? 6.5 : lam, rdt);
      cam.lx = G.damp(cam.lx, lx, lam + 2, rdt);
      cam.ly = G.damp(cam.ly, ly, lam + 2, rdt);
      cam.lz = G.damp(cam.lz, lz, lam + 2, rdt);
      cam.fov = G.damp(cam.fov, fovT, 4, rdt);
    }
    cam.roll = G.damp(cam.roll, state === 'playing' ? -H.steer * 0.035 : 0, 5, rdt);
    const gy = T.height(cam.x, cam.z) + 1.3;
    if (cam.y < gy) cam.y = gy;
    // shake: from impacts and from sheer speed
    const sh = G.fx.shakeNow() * 0.55;
    const sp = state === 'playing' ? Math.hypot(H.vx, H.vy, H.vz) : 0;
    const buzz = smooth(30, 46, sp) * 0.035;
    const jx = (rnd() - 0.5) * (sh + buzz), jy = (rnd() - 0.5) * (sh + buzz);
    camera.position.set(cam.x + jx, cam.y + jy, cam.z);
    camera.lookAt(cam.lx, cam.ly, cam.lz);
    camera.rotateZ(cam.roll + (rnd() - 0.5) * sh * 0.05);
    if (Math.abs(camera.fov - cam.fov) > 0.01) {
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
    }
  }

  // -------------------------------------------------------------------- HUD
  function updateHud() {
    const d = Math.floor(H.dist);
    if (d !== hud.d) { hud.d = d; el.dist.textContent = d; }
    const rec = Math.max(save.record, d);
    if (rec !== hud.rec) { hud.rec = rec; el.rec.textContent = rec; }
    const kmh = Math.round((state === 'crashed' ? rd.speed() : Math.hypot(H.vx, H.vy, H.vz)) * 3.6);
    if (kmh !== hud.kmh) {
      hud.kmh = kmh;
      el.spd.textContent = kmh;
      el.spdBar.style.transform = 'scaleX(' + clamp(kmh / 170, 0, 1).toFixed(3) + ')';
    }
  }

  // ------------------------------------------------------------- run control
  function startRun() {
    G.audio.init();
    newWorld(randomSeed());
    showStartGate(true);
    resetHero(true);
    state = 'playing';
    timeScale = 1; hitStopT = 0; celebrated = false; sprayAcc = 0; boostFov = 0; panelShown = false;
    G.fx.reset();
    cam.snap = true;
    el.title.classList.add('hidden');
    el.crash.classList.remove('show');
    el.pause.classList.remove('show');
    el.hud.classList.remove('hidden');
    el.recBox.classList.remove('new');
    el.hint.classList.add('show');
    G.audio.music(true);
    G.audio.play('click');
  }
  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      el.pause.classList.add('show');
      G.audio.update(0, { speed: 0, grounded: false, ride: false, playing: false });
    } else if (state === 'paused') {
      state = 'playing';
      el.pause.classList.remove('show');
    }
  }
  function toggleMute() {
    save.muted = !save.muted;
    persist();
    G.audio.init();
    G.audio.setMuted(save.muted);
    el.btnMute.classList.toggle('off', save.muted);
  }
  function onAction(a) {
    if (a === 'mute') { toggleMute(); return; }
    if (a === 'pause') { togglePause(); return; }
    if (a === 'restart') { if (state !== 'title' && state !== 'boot') startRun(); return; }
    G.audio.init();
    if (state === 'title') startRun();
    else if (state === 'crashed') {
      // a key press gets you back on the tube almost at once; a tap waits for the result card
      // (on touch screens a tap is also how you steer)
      const key = a === 'confirm';
      if (key ? crashT > 0.5 : panelShown && crashT > panelT + 0.3) startRun();
    } else if (state === 'paused') togglePause();
  }

  let last = 0, frozen = false;
  function loop(now) {
    requestAnimationFrame(loop);
    const rdt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    if (state !== 'paused' && !frozen) tick(rdt);
    G.scene.render();
  }

  async function boot() {
    try {
      if (document.fonts && document.fonts.load) {
        await Promise.race([
          Promise.all([document.fonts.load('40px "Lilita One"'), document.fonts.load('40px "Bangers"')]),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
      }
    } catch (e) { /* fall back to system fonts */ }
    ['dist', 'rec', 'recBox', 'spd', 'spdBar', 'hud', 'title', 'titleRec', 'crash', 'crashTitle', 'crashDist', 'crashRec',
      'crashStars', 'crashStats', 'crashAgain', 'pause', 'hint', 'btnMute', 'btnPause'].forEach((id) => { el[id] = $(id); });
    try {
      G.input.init();
      G.scene.init($('game'));
      W.init(G.scene.scene);
      K.init(G.scene.scene);
      G.fx.init(G.scene.scene, G.scene.camera, G.scene.renderer);
      buildHero();
    } catch (e) {
      const box = $('err');
      box.textContent = 'Sorry — this browser could not start WebGL, which the game needs. (' + (e && e.message ? e.message : e) + ')';
      box.classList.add('show');
      throw e;
    }
    G.audio.muted = !!save.muted;
    el.btnMute.classList.toggle('off', !!save.muted);
    el.titleRec.textContent = save.record > 0 ? 'RECORD  ' + save.record + ' m' : '';
    G.input.onAction = onAction;
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    for (const b of [el.btnMute, el.btnPause]) {
      b.addEventListener('pointerdown', stop);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => { e.stopPropagation(); b.blur(); });
    }
    el.btnMute.addEventListener('click', toggleMute);
    el.btnPause.addEventListener('click', togglePause);
    document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') togglePause(); });

    newWorld(randomSeed());
    resetHero(false);
    showStartGate(false);
    G.fx.reset();
    state = 'title';
    el.title.classList.remove('hidden');
    G.audio.music(true);
    updateHud();

    // hooks for automated play-testing
    window.__game = {
      info() {
        return {
          state, dist: H.dist, record: save.record, s: -H.z, x: H.x, y: H.y, z: H.z,
          speed: Math.hypot(H.vx, H.vy, H.vz), grounded: H.grounded, near: H.near, top: H.top, air: H.airTotal,
          crashKind, panel: panelShown, time, spin: rd.spin, bounces: rd.bounces, resting: rd.resting,
          bodies: K.bodies.length, obstacles: K.obstacles.length, chunks: W.chunks.size, skiers: K.skiers.length,
        };
      },
      sim(sec, step) {
        step = step || 1 / 60;
        const n = Math.round(sec / step);
        for (let i = 0; i < n; i++) { if (state === 'paused') break; tick(step); }
        return this.info();
      },
      start: startRun,
      act: onAction,
      bot(on) { botOn = !!on; },
      freeze(on) { frozen = !!on; },
      seed(n) { forcedSeed = n === null || n === undefined ? null : (n >>> 0); },
      hero() { return H; },
      course() { return K; },
      crashNow() {
        let ob = null, best = 1e9;
        for (const o of K.obstacles) {
          if (!o.alive || o.kind === 'ramp') continue;
          const d = o.z - H.z;
          if (d < 1 && d > -best) { best = -d; ob = o; }
        }
        crash(ob || { kind: 'tree', x: H.x, y: H.y - 0.2, z: H.z - 1, r: 0.4, h: 6 });
      },
    };
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
