/* TUBE RUSH — course: deterministic obstacle generation (trees, snowmen, rocks,
   skiers, ramps), the entities themselves, gates and flying debris. */
(function () {
  'use strict';
  const G = window.G, C = G.cfg, T = G.terrain, W = G.world;
  const clamp = G.clamp, lerp = G.lerp;
  const I = G.IDX;
  const o = { h: 0, hx: 0, hs: 0 }, o2 = { h: 0, hx: 0, hs: 0 };
  const K = G.course = {
    obstacles: [], skiers: [], bodies: [], gates: [], pool: [],
    scene: null, recordS: 0, nextId: 1,
  };

  // ----------------------------------------------------------- speed model
  // Shared with the tube physics in game.js; also used to predict how far a
  // jump will carry so landing zones can be kept clear.
  const SM = G.speedModel = {
    MU: 0.03,
    slopeAcc: C.GRAV * C.SLOPE / (1 + C.SLOPE * C.SLOPE),
    vTerm(s) { return 26 + 20 * (1 - Math.exp(-Math.max(0, s) / 900)); },
    accel(s, v, tuck, brake) {
      let a = SM.slopeAcc - SM.MU * C.GRAV * 0.958;
      let cd = a / (SM.vTerm(s) * SM.vTerm(s));
      if (tuck) cd *= 0.72;
      a -= cd * v * v;
      if (brake) a -= 4.5;
      return a;
    },
  };
  const VSTEP = 10, vTable = [];
  (function () {
    let s = 0, v = C.START_SPEED;
    const dt = 0.02;
    vTable.push(v);
    while (s < 8000) {
      v += SM.accel(s, v, false, false) * dt;
      s += v * dt;
      if (s >= vTable.length * VSTEP) vTable.push(v);
    }
  })();
  function vEst(s) {
    const i = clamp(Math.floor(s / VSTEP), 0, vTable.length - 2);
    const f = clamp(s / VSTEP - i, 0, 1);
    return vTable[i] + (vTable[i + 1] - vTable[i]) * f;
  }
  K.vEst = vEst;
  K.skierU = skierU;

  // ------------------------------------------------------- ramps (per chunk)
  function rampsOf(i) {
    const s0 = i * C.CHUNK;
    if (s0 < 100) return [];
    const rnd = G.rng(G.hash(W.seed, i * 29 + 7));
    let has = false;
    if (i === 3 || i === 8) has = true;            // the first kickers are always there
    else if (i >= 5) has = rnd() < 0.6 && rampsOf(i - 1).length === 0;
    if (!has) return [];
    const H = rnd.range(1.5, 2.1), w = rnd.range(2.5, 3.1);
    const v = vEst(s0 + 16);
    const tanRel = clamp(14.5 / v, 0.27, 0.7);
    const p = 1.5;
    const L = clamp(p * H / tanRel, 4.2, 13);
    const tAir = 2 * v * tanRel / (C.GRAV * 0.958);
    for (let attempt = 0; attempt < 6; attempt++) {
      const s = s0 + 5 + rnd() * Math.max(0, C.CHUNK - L - 12);
      const u = i === 3 ? 0 : rnd.range(-5.5, 5.5);
      // never put a kicker where a skier is about to ski through it
      const x0 = T.center(s) + u;
      let clear = true;
      for (let j = i - 1; j <= i && clear; j++) {
        for (const k of skiersOf(j)) {
          for (let ss = s - 3; ss <= s + L + 3; ss += 2) {
            if (Math.abs(T.center(ss) + skierU(k, ss) - x0) < w + 1.3) { clear = false; break; }
          }
          if (!clear) break;
        }
      }
      if (clear) return [{ s0: s, u, w, L, H, p, tanRel, tAir, land: v * tAir * 1.3 + 8 }];
    }
    return [];
  }
  function rampF(r, xl) {
    const ax = Math.abs(xl), e0 = r.w * 0.72;
    if (ax <= e0) return 1;
    const tt = Math.min(1, (ax - e0) / (r.w - e0));
    return 1 - tt * tt * (3 - 2 * tt);
  }

  // ------------------------------------------------------ skiers (per chunk)
  function skiersOf(i) {
    const s0 = i * C.CHUNK;
    if (s0 + C.CHUNK < 210) return [];
    const rnd = G.rng(G.hash(W.seed, i * 17 + 55));
    const d = clamp((s0 - 210) / 1700, 0, 1);
    if (rnd() > 0.3 + 0.42 * d) return [];
    const out = [];
    const s = s0 + 6 + rnd() * 26;
    const pick = rnd();
    const sc = rnd.range(0.9, 1.06), pal = rnd.int(0, 5);
    if (pick < 0.5) {
      out.push({ type: 'slalom', s0: s, u0: rnd.range(-5, 5), amp: rnd.range(1.5, 2.4), lambda: rnd.range(14, 20), v: rnd.range(4, 5.5), sc, pal });
    } else if (pick < 0.78) {
      const dir = rnd.sign();
      out.push({ type: 'traverse', s0: s, u0: -dir * rnd.range(5, 8.5), dir, v: rnd.range(3.2, 4.2), sc, pal });
    } else {
      // ski school: an instructor with a snake of kids behind
      const u0 = rnd.range(-4.5, 4.5), amp = rnd.range(1.6, 2.2), lambda = rnd.range(15, 19);
      for (let k = 0; k < 4; k++) {
        out.push({
          type: 'slalom', s0: s - k * 5.2, u0, amp, lambda, v: 4.2,
          sc: k === 0 ? 1.06 : rnd.range(0.66, 0.8), pal: k === 0 ? 5 : rnd.int(0, 4),
        });
      }
    }
    return out;
  }
  function skierU(k, s) {
    if (k.type === 'slalom') return k.u0 + k.amp * Math.sin((s - k.s0) / k.lambda * 6.2832);
    if (k.type === 'traverse') return clamp(k.u0 + k.dir * (s - k.s0) * 0.45, -9.3, 9.3);
    return k.u0;
  }

  // ------------------------------------------------- static obstacles (rows)
  function kindOf(rnd, s) {
    const r = rnd();
    if (s < 230) return r < 0.62 ? 'tree' : 'snowman';
    return r < 0.46 ? 'tree' : r < 0.78 ? 'snowman' : 'rock';
  }
  function spec(rnd, s, u, kind) {
    const k = kind || kindOf(rnd, s);
    let sc;
    if (k === 'tree') sc = rnd.range(0.85, 1.25);
    else if (k === 'snowman') sc = rnd.range(0.8, 1.3);
    else sc = rnd.range(0.75, 1.15);
    const body = k === 'tree' ? 0.4 * sc : k === 'snowman' ? 0.5 * sc : 0.85 * sc;
    return { kind: k, s, u, sc, r: body + 0.62, v: rnd.int(0, 1), sy: rnd.range(0.92, 1.18), rot: rnd() * 6.2832 };
  }
  const PATTERNS = {
    one(rnd, d, v, s) { return [spec(rnd, s + rnd.range(-2, 2), rnd.range(-8, 8))]; },
    pair(rnd, d, v, s) {
      const u = rnd.range(-6, 6), sep = rnd.range(6.8, 11), sg = rnd.sign();
      return [spec(rnd, s, u - sg * sep / 2), spec(rnd, s + rnd.range(-2.5, 2.5), u + sg * sep / 2)];
    },
    trio(rnd, d, v, s) {
      const base = rnd.range(-2, 2), sp = rnd.range(6.3, 7.6);
      return [spec(rnd, s, base - sp), spec(rnd, s + rnd.range(-2, 2), base), spec(rnd, s, base + sp)];
    },
    wall(rnd, d, v, s) {
      const gapU = rnd.range(-6.5, 6.5), gw = lerp(8.2, 7.0, d);
      const out = [];
      for (let u = -9.4; u <= 9.41; u += 2.75) {
        if (Math.abs(u - gapU) < gw / 2 + 0.5) continue;
        out.push(spec(rnd, s + rnd.range(-0.6, 0.6), u, 'tree'));
      }
      return out;
    },
    snowmen(rnd, d, v, s) {
      const n = 2 + (rnd() < 0.45 ? 1 : 0);
      const sg = rnd.sign(), step = rnd.range(4.8, 6.4);
      let u = rnd.range(-7, 2) * sg;
      const out = [];
      for (let i = 0; i < n; i++) {
        const sp = spec(rnd, s + i * rnd.range(1.5, 4), u, 'snowman');
        sp.sc = i === 0 ? rnd.range(1.15, 1.4) : rnd.range(0.7, 1.0);
        sp.r = 0.5 * sp.sc + 0.62;
        out.push(sp);
        u += sg * step;
        if (u > 8 || u < -8) break;
      }
      return out;
    },
    cluster(rnd, d, v, s) {
      const c = rnd.sign() * rnd.range(3.2, 6.8);
      const k = rnd() < 0.5 ? 1 : -1;
      return [
        spec(rnd, s, c, 'tree'), spec(rnd, s + 0.4, c + k * 2.8, 'tree'),
        spec(rnd, s + 3.4, c + k * 1.4, 'tree'), spec(rnd, s - 3.2, c + k * 1.4, 'tree'),
      ];
    },
    zigzag(rnd, d, v, s) {
      const u = rnd.range(-5.5, 5.5), sg = rnd.sign(), step = Math.max(9, v * 0.42);
      return [spec(rnd, s, u), spec(rnd, s + step, u + sg * rnd.range(5.2, 7))];
    },
  };
  function pickPattern(rnd, d) {
    const table = d < 0.12
      ? [['one', 5], ['pair', 3], ['snowmen', 2], ['cluster', 1], ['zigzag', 1], ['wall', 0.6]]
      : d < 0.4
        ? [['one', 2.5], ['pair', 3], ['trio', 2], ['snowmen', 2], ['cluster', 2], ['zigzag', 2], ['wall', 1.6]]
        : [['one', 1.2], ['pair', 2.5], ['trio', 3.2], ['snowmen', 2], ['cluster', 2.6], ['zigzag', 2.6], ['wall', 2.6]];
    let sum = 0;
    for (const t of table) sum += t[1];
    let r = rnd() * sum;
    for (const t of table) { r -= t[1]; if (r <= 0) return t[0]; }
    return 'one';
  }
  function genStatics(i) {
    const s0 = i * C.CHUNK;
    const rnd = G.rng(G.hash(W.seed, i * 13 + 101));
    const out = [];
    if (s0 + C.CHUNK < C.FREE_ZONE) return out;
    const zones = [];
    for (let j = i - 2; j <= i; j++) {
      for (const r of rampsOf(j)) {
        const x0 = T.center(r.s0) + r.u;
        zones.push({ s0: r.s0 - 3, s1: r.s0 + r.L + r.land, x0, hw: r.w + 1.6 });
        // something to jump over right behind the lip
        if (j === i) {
          const sj = r.s0 + r.L + rnd.range(5.5, 8);
          const sp = spec(rnd, sj, 0, 'snowman');
          sp.sc = 0.85; sp.r = 0.5 * sp.sc + 0.62;
          sp.x = x0 + rnd.range(-1.2, 1.2);
          sp.jump = true;
          out.push(sp);
        }
      }
    }
    const sk = [];
    for (let j = i - 1; j <= i; j++) for (const k of skiersOf(j)) sk.push(k);
    let s = Math.max(s0 + 5, C.FREE_ZONE + rnd() * 8);
    while (s < s0 + C.CHUNK - 6) {
      const d = clamp((s - 90) / 1700, 0, 1);
      const gap = lerp(4.8, 3.6, d);
      const specs = PATTERNS[pickPattern(rnd, d)](rnd, d, vEst(s), s);
      for (const sp of specs) {
        const ss = sp.s;
        if (ss < s0 + 4 || ss > s0 + C.CHUNK - 4) continue;
        const u = sp.u;
        if (u < -(C.HALF_W - 0.9) || u > C.HALF_W - 0.9) continue;
        const x = T.center(ss) + u;
        let ok = true;
        for (const z of zones) {
          if (ss > z.s0 && ss < z.s1 && Math.abs(x - z.x0) < z.hw) { ok = false; break; }
        }
        if (ok) {
          for (const k of sk) {
            if (ss < k.s0 - 3 || ss > k.s0 + 80) continue;
            if (Math.abs(u - skierU(k, ss)) < sp.r + 1.9) { ok = false; break; }
          }
        }
        if (ok) {
          for (const q of out) {
            if (q.jump) continue;
            if (Math.abs(q.s - ss) < 7 && Math.abs(q.u - u) < q.r + sp.r + gap) { ok = false; break; }
          }
        }
        if (ok) out.push(sp);
      }
      s += lerp(24, 13.5, d) + rnd() * 7;
    }
    return out;
  }

  // ------------------------------------------------------------------ init
  K.init = function (scene) {
    K.scene = scene;
    W.onChunkCreated = onChunk;
    W.onChunkRemoved = onChunkRemoved;
    K.rampTex = G.canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = '#bcd6ff'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff4d5e';
      g.fillRect(0, 0, 9, h); g.fillRect(w - 9, 0, 9, h);
      g.strokeStyle = '#ffffff'; g.lineWidth = 13; g.lineJoin = 'miter'; g.lineCap = 'butt';
      for (let y = 26; y < h + 40; y += 64) {
        g.beginPath(); g.moveTo(24, y + 28); g.lineTo(w / 2, y); g.lineTo(w - 24, y + 28); g.stroke();
      }
    });
    K.rampMat = G.mat.lambert(0xffffff, { map: K.rampTex });
    K.rampWallMat = G.mat.lambert(0xb9d0f2, { side: THREE.DoubleSide });
    K.flagGeo = new THREE.BufferGeometry();
    K.flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, -0.55, 0, 0.85, -0.27, 0]), 3));
    K.flagGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    K.flagMat = G.mat.lambert(0xff3b4e, { side: THREE.DoubleSide });
    K.flagPoleGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6);
    K.flagPoleGeo.translate(0, 1.2, 0);
    K.flagPoleMat = G.mat.lambert(0x232733);
    K.poleStripeGeo = (function () {
      const g = new THREE.CylinderGeometry(0.17, 0.17, 7.2, 10, 6);
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      const a = new THREE.Color(0xe8323f), b = new THREE.Color(0xffffff);
      for (let i = 0; i < n; i++) {
        const cc = (Math.floor((g.attributes.position.getY(i) + 3.6) / 1.2 + 0.001) % 2) === 0 ? a : b;
        c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.translate(0, 3.6, 0);
      return g;
    })();
    K.poleStripeMat = G.mat.lambert(0xffffff, { vertexColors: true });
    K.skiMat = G.mat.phong(0xffffff, { vertexColors: true, shininess: 60 });
    K.hatMat = G.mat.phong(0xffffff, { vertexColors: true, shininess: 12 });
  };

  K.reset = function (seed, recordS) {
    K.recordS = recordS;
    for (const b of K.bodies) if (b.mesh) K.scene.remove(b.mesh);
    K.bodies.length = 0;
    W.reset(seed);            // removes chunks (and their obstacles) through onChunkRemoved
    K.gates.length = 0;
    K.skiers.length = 0;
    K.obstacles.length = 0;
  };

  function rebuildObstacles() {
    K.obstacles.length = 0;
    W.chunks.forEach((ch) => {
      if (!ch.data) return;
      for (const ob of ch.data.obstacles) K.obstacles.push(ob);
    });
  }

  function onChunk(ch) {
    const i = ch.index;
    ch.data = { obstacles: [], extras: [], gates: [] };
    for (const r of rampsOf(i)) addRamp(ch, r);
    for (const k of skiersOf(i)) addSkier(ch, k);
    for (const st of genStatics(i)) addStatic(ch, st);
    const s0 = i * C.CHUNK;
    if (i === 0) addGate(ch, 5, 'START', false);
    if (K.recordS > 40 && K.recordS >= s0 && K.recordS < s0 + C.CHUNK) addGate(ch, K.recordS, 'RECORD  ' + Math.round(K.recordS - (K.s0 || 0)) + ' m', true);
    rebuildObstacles();
  }
  function onChunkRemoved(ch) {
    if (!ch.data) return;
    for (const m of ch.extras) {
      K.scene.remove(m);
      if (m.userData.ownGeo) m.geometry.dispose();
    }
    ch.extras.length = 0;
    for (const ob of ch.data.obstacles) if (ob.kind === 'skier') releaseSkier(ob);
    for (const g of ch.data.gates) {
      const j = K.gates.indexOf(g);
      if (j >= 0) K.gates.splice(j, 1);
      g.banner.material.map.dispose(); g.banner.material.dispose(); g.banner.geometry.dispose();
      const line = g.group.children[g.group.children.length - 1];
      line.geometry.dispose(); line.material.dispose();
    }
    ch.data = null;
    for (let k = T.ramps.length - 1; k >= 0; k--) if (T.ramps[k].chunk === ch.index) T.ramps.splice(k, 1);
    rebuildObstacles();
  }

  // ----------------------------------------------------------------- ramps
  function addRamp(ch, r) {
    const x0 = T.center(r.s0) + r.u;
    const entry = { s0: r.s0, x0, w: r.w, L: r.L, H: r.H, p: r.p, chunk: ch.index };
    T.ramps.push(entry);
    const NL = 14, NX = 10;
    const pos = [], uv = [], idx = [];
    for (let a = 0; a <= NL; a++) {
      const l = r.L * a / NL, s = r.s0 + l, t = a / NL;
      for (let b = 0; b <= NX; b++) {
        const xl = -r.w + 2 * r.w * b / NX;
        const x = x0 + xl;
        T.base(x, s, o);
        pos.push(x, o.h + r.H * Math.pow(t, r.p) * rampF(r, xl) + 0.05, -s);
        uv.push(b / NX, t);
      }
    }
    for (let a = 0; a < NL; a++) {
      for (let b = 0; b < NX; b++) {
        const p0 = a * (NX + 1) + b, p1 = p0 + 1, p2 = p0 + NX + 1, p3 = p2 + 1;
        idx.push(p0, p1, p2, p1, p3, p2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const top = new THREE.Mesh(geo, K.rampMat);
    top.receiveShadow = true; top.castShadow = true; top.customDepthMaterial = G.depthMat;
    top.frustumCulled = false;
    top.userData.ownGeo = true;
    // vertical wall under the lip
    const wpos = [], widx = [];
    const sL = r.s0 + r.L;
    for (let b = 0; b <= NX; b++) {
      const xl = -r.w + 2 * r.w * b / NX;
      const x = x0 + xl;
      T.base(x, sL, o);
      const topY = o.h + r.H * rampF(r, xl) + 0.05;
      wpos.push(x, topY, -sL, x, o.h - 0.8, -sL);
    }
    for (let b = 0; b < NX; b++) {
      const p0 = b * 2;
      widx.push(p0, p0 + 1, p0 + 2, p0 + 1, p0 + 3, p0 + 2);
    }
    const wgeo = new THREE.BufferGeometry();
    wgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wpos), 3));
    wgeo.setIndex(widx);
    wgeo.computeVertexNormals();
    const wall = new THREE.Mesh(wgeo, K.rampWallMat);
    wall.castShadow = true; wall.customDepthMaterial = G.depthMatDS;
    wall.frustumCulled = false;
    wall.userData.ownGeo = true;
    K.scene.add(top, wall);
    ch.extras.push(top, wall);
    // flags on the shoulders of the lip
    for (let side = -1; side <= 1; side += 2) {
      const xl = side * r.w * 0.74;
      const x = x0 + xl;
      T.base(x, sL, o);
      const g = new THREE.Group();
      const pole = G.shadow(new THREE.Mesh(K.flagPoleGeo, K.flagPoleMat), true, false);
      const flag = G.shadow(new THREE.Mesh(K.flagGeo, K.flagMat), true, false);
      flag.position.y = 2.35;
      g.add(pole, flag);
      g.position.set(x, o.h + r.H * rampF(r, xl), -sL);
      K.scene.add(g);
      ch.extras.push(g);
    }
    // obstacle record (never collides; used for jump detection)
    const ob = { kind: 'ramp', x: x0, y: T.height(x0, -r.s0), z: -r.s0, s: r.s0, w: r.w, L: r.L, H: r.H, alive: true, soft: true, passed: false, r: 0, rt: 0, h: 0 };
    ch.data.obstacles.push(ob);
    r.x0 = x0;
  }

  // ---------------------------------------------------------------- statics
  function addStatic(ch, st) {
    const s = st.s;
    const x = st.x !== undefined ? st.x : T.center(s) + st.u;
    T.base(x, s, o);
    const y = o.h, z = -s, sc = st.sc;
    let ob;
    if (st.kind === 'tree') {
      const m = new THREE.Mesh(W.treeGeo[st.v], W.treeMat);
      m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = G.depthMat;
      m.position.set(x, y - 0.12, z);
      m.scale.set(sc, sc * st.sy, sc);
      m.rotation.y = st.rot;
      ob = {
        kind: 'tree', x, y, z, s, r: 0.4 * sc, rt: 0.4 * sc + 0.62, h: 6.0 * sc * st.sy, fy: 1.15 * sc,
        r0: 0.36 * sc, r1: 1.3 * sc, r2: 0.2 * sc, alive: true, soft: false, passed: false, mesh: m, shake: 0, jump: false,
      };
      K.scene.add(m);
      ch.extras.push(m);
    } else if (st.kind === 'snowman') {
      const g = G.buildSnowman();
      g.position.set(x, y, z);
      g.scale.setScalar(sc);
      g.rotation.y = Math.sin(st.rot) * 0.5;
      ob = { kind: 'snowman', x, y, z, s, r: 0.5 * sc, rt: 0.5 * sc + 0.6, h: 1.95 * sc, alive: true, soft: true, passed: false, mesh: g, sc, jump: !!st.jump };
      K.scene.add(g);
      ch.extras.push(g);
    } else {
      const m = G.buildRock();
      m.position.set(x, y + 0.18 * sc, z);
      m.scale.set(sc * 1.05, sc * 0.82, sc * 0.92);
      m.rotation.y = st.rot;
      ob = { kind: 'rock', x, y, z, s, r: 0.85 * sc, rt: 0.85 * sc + 0.6, h: 1.0 * sc, alive: true, soft: false, passed: false, mesh: m, shake: 0, jump: false };
      K.scene.add(m);
      ch.extras.push(m);
    }
    ch.data.obstacles.push(ob);
  }

  // ----------------------------------------------------------------- skiers
  function makeSkier() {
    const rd = new G.Ragdoll(1);
    const rig = G.buildCharacter(G.SKIER_PALS[0], { helmet: true, poles: true });
    const skis = [0, 1].map(() => G.shadow(new THREE.Mesh(G.skiGeo, K.skiMat.clone()), true, false));
    return {
      kind: 'skier', soft: true, alive: true, state: 'ski', x: 0, y: 0, z: 0, s: 0, r: 0.36, rt: 0.96, h: 1.7, passed: false, jump: false,
      ragdoll: rd, rig, skis, pose: new Float32Array(I.N * 3), frame: new THREE.Matrix4(),
      t: 0, active: false, lean: 0, crouch: 0, v: 0, type: 'stand', s0: 0, u0: 0, amp: 0, lambda: 16, dir: 1, sc: 1, pal: 0, restTime: 0, home: null,
    };
  }
  function acquireSkier(pal) {
    let sk = null;
    for (let i = 0; i < K.pool.length; i++) {
      if (K.pool[i].pal === pal) { sk = K.pool[i]; K.pool.splice(i, 1); break; }
    }
    if (!sk) {
      sk = makeSkier();
      sk.pal = pal;
      const geos = G.charGeos(G.SKIER_PALS[pal], true);
      sk.rig.head.geometry = geos.head;
      sk.rig.torso.geometry = geos.torso;
      for (const b of sk.rig.boots) b.mesh.geometry = geos.boot;
      const c = G.SKI_COLORS[pal % G.SKI_COLORS.length];
      for (const m of sk.skis) { m.material.onBeforeCompile = G.patchBend; m.material.color.set(c); }
    }
    K.scene.add(sk.rig.group, sk.skis[0], sk.skis[1]);
    sk.rig.group.visible = true;
    return sk;
  }
  function releaseSkier(sk) {
    K.scene.remove(sk.rig.group, sk.skis[0], sk.skis[1]);
    const j = K.skiers.indexOf(sk);
    if (j >= 0) K.skiers.splice(j, 1);
    sk.home = null;
    K.pool.push(sk);
  }
  function addSkier(ch, k) {
    const sk = acquireSkier(k.pal);
    sk.type = k.type; sk.s0 = k.s0; sk.u0 = k.u0; sk.amp = k.amp || 0; sk.lambda = k.lambda || 16; sk.dir = k.dir || 1;
    sk.v = k.v; sk.sc = k.sc; sk.t = 0; sk.active = false; sk.lean = 0; sk.crouch = 0;
    sk.state = 'ski'; sk.alive = true; sk.passed = false; sk.restTime = 0; sk.home = ch;
    sk.ragdoll.setScale(k.sc);
    sk.ragdoll.kinematic = true;
    sk.ragdoll.resting = false;
    sk.ragdoll.hitObstacle = skierHit;
    sk.skis[0].visible = sk.skis[1].visible = true;
    sk.skis[0].scale.setScalar(k.sc); sk.skis[1].scale.setScalar(k.sc);
    const s = k.s0, u = skierU(k, s);
    sk.x = T.center(s) + u; sk.z = -s; sk.s = s;
    T.base(sk.x, s, o);
    sk.y = o.h;
    // settle the body on its skis right away
    updateSkierPose(sk, 0.016, true);
    sk.ragdoll.snap(sk.frame, sk.pose);
    G.updateRig(sk.rig, sk.ragdoll);
    placeSkis(sk);
    K.skiers.push(sk);
    ch.data.obstacles.push(sk);
  }
  const _n = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
  const _r2 = new THREE.Vector3(), _u2 = new THREE.Vector3(), _b = new THREE.Vector3();
  function updateSkierPose(sk, dt, snap) {
    const s = sk.s0 + sk.v * sk.t;
    const u = skierU(sk, s);
    const x = T.center(s) + u;
    T.base(x, s, o);
    const e = 0.6;
    const u2 = skierU(sk, s + e), x2 = T.center(s + e) + u2;
    T.base(x2, s + e, o2);
    const dx = (x2 - x) / e, dy = (o2.h - o.h) / e;
    const inv = 1 / Math.sqrt(1 + o.hx * o.hx + o.hs * o.hs);
    _n.set(-o.hx * inv, inv, o.hs * inv);
    _f.set(dx, dy, -1).normalize();
    _r.crossVectors(_f, _n).normalize();
    _u.crossVectors(_r, _f);
    const x1 = T.center(s - e) + skierU(sk, s - e);
    const aLat = sk.v * sk.v * (x2 - 2 * x + x1) / (e * e);
    const leanT = clamp(aLat / 15, -0.5, 0.5);
    sk.lean = snap ? leanT : G.damp(sk.lean, leanT, 7, dt);
    const c = Math.cos(sk.lean), sn = Math.sin(sk.lean);
    _r2.copy(_r).multiplyScalar(c).addScaledVector(_u, -sn);
    _u2.copy(_u).multiplyScalar(c).addScaledVector(_r, sn);
    _b.copy(_f).negate();
    sk.frame.makeBasis(_r2, _u2, _b);
    sk.frame.setPosition(x, o.h, -s);
    sk.x = x; sk.y = o.h; sk.z = -s; sk.s = s;
    const moving = sk.active && sk.v > 0;
    sk.crouch = snap ? 0 : G.damp(sk.crouch, moving ? 1 : 0, 4, dt);
    G.blendPose(sk.pose, G.poses.SKI_UP, G.poses.SKI, sk.crouch);
  }
  function placeSkis(sk) {
    const p = sk.ragdoll.p, sc = sk.sc;
    for (let i = 0; i < 2; i++) {
      const k = (i === 0 ? I.FTL : I.FTR) * 3;
      const m = sk.skis[i];
      m.position.set(p[k], p[k + 1] - 0.035 * sc, p[k + 2]);
      m.quaternion.setFromRotationMatrix(sk.frame);
    }
  }
  K.updateSkiers = function (dt, heroS) {
    for (let i = 0; i < K.skiers.length; i++) {
      const sk = K.skiers[i];
      if (sk.state !== 'ski') continue;
      if (!sk.active && heroS > sk.s0 - 200) sk.active = true;
      if (sk.active) sk.t += dt;
      updateSkierPose(sk, dt, false);
      sk.ragdoll.drive(sk.frame, sk.pose, dt, 22);
      G.updateRig(sk.rig, sk.ragdoll);
      placeSkis(sk);
    }
  };
  function skierHit(ob, pi, speed) {
    if (ob.kind === 'skier') K.knockSkier(ob, 4, 2, -4);
    else if (ob.kind === 'snowman') K.explodeSnowman(ob, 3, 1, -5);
  }
  K.knockSkier = function (sk, vx, vy, vz) {
    if (sk.state !== 'ski') return;
    sk.state = 'ragdoll';
    sk.alive = false;
    const rd = sk.ragdoll;
    rd.release();
    const c = rd.center(_f);
    const sp = Math.hypot(vx, vy, vz);
    rd.setVelocity(vx, vy + 1.5 + sp * 0.08, vz, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9, c.x, c.y, c.z);
    // yard sale: the skis come off
    for (let i = 0; i < 2; i++) {
      const m = sk.skis[i];
      const b = new G.Body({ mass: 1.4, inertia: [0.42, 0.42, 0.03], shapes: [{ x: 0, y: 0, z: -0.7, r: 0.06 }, { x: 0, y: 0, z: 0, r: 0.06 }, { x: 0, y: 0, z: 0.7, r: 0.06 }], rest: 0.25, fric: 0.6, drag: 13 });
      b.pos.copy(m.position); b.quat.copy(m.quaternion);
      b.vel.set(vx * 0.55 + (Math.random() - 0.5) * 7, vy + 3 + Math.random() * 5, vz * 0.55 + (Math.random() - 0.5) * 7);
      b.ang.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      b.boundR = 0.8;
      K.addBody(b.setMesh(m));
    }
    if (G.audio) G.audio.play('hey', { pitch: 0.85 + Math.random() * 0.5 });
    if (G.fx) {
      G.fx.popup('HEY!', sk.x, sk.y + 1.9, sk.z, 'skier');
      G.fx.burst(sk.x, sk.y + 0.9, sk.z, 12, 3.5);
    }
  };
  const _nearTmp = [];
  K.stepSkierRagdolls = function (dt) {
    const n = Math.max(1, Math.ceil(dt / C.SUB_DT)), h = dt / n;
    for (let i = 0; i < K.skiers.length; i++) {
      const sk = K.skiers[i];
      const rd = sk.ragdoll;
      if (sk.state !== 'ragdoll' || rd.resting) continue;
      const p = rd.p;
      const near = K.near(p[G.IDX.BELLY * 3], p[G.IDX.BELLY * 3 + 2], _nearTmp);
      for (let j = 0; j < n && !rd.resting; j++) rd.step(h, near);
      G.updateRig(sk.rig, rd);
      if (rd.impact > 5 && G.fx) G.fx.burst(rd.impactX, rd.impactY, rd.impactZ, 5, 2);
    }
  };

  // --------------------------------------------------------------- snowmen
  K.explodeSnowman = function (ob, vx, vy, vz) {
    if (!ob.alive) return;
    ob.alive = false;
    ob.mesh.visible = false;
    const sc = ob.sc;
    const radii = [0.5, 0.36, 0.25], ys = [0.4, 0.98, 1.44];
    for (let i = 0; i < 3; i++) {
      const rr = radii[i] * sc;
      const m = G.shadow(new THREE.Mesh(G.snowGeo, G.snowMat), true, true);
      m.scale.setScalar(rr);
      const mass = [7, 3.5, 1.6][i] * sc * sc * sc;
      const b = new G.Body({ mass, inertia: [0.4 * mass * rr * rr, 0.4 * mass * rr * rr, 0.4 * mass * rr * rr], shapes: [{ x: 0, y: 0, z: 0, r: rr }], rest: 0.28, fric: 0.7, drag: 10.5 });
      b.pos.set(ob.x, ob.y + ys[i] * sc, ob.z);
      const k = 0.3 + 0.22 * i;
      b.vel.set(vx * k + (Math.random() - 0.5) * 5, Math.max(0, vy) * 0.5 + 2.2 + i * 1.7 + Math.random() * 2, vz * k + (Math.random() - 0.5) * 5);
      b.ang.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      b.boundR = rr;
      K.addBody(b.setMesh(m));
    }
    // the hat and the carrot go their own way
    const hat = ob.mesh.userData.hat;
    const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hs = new THREE.Vector3();
    hat.updateWorldMatrix(true, false);
    hat.matrixWorld.decompose(hp, hq, hs);
    K.scene.add(hat);
    hat.position.copy(hp); hat.quaternion.copy(hq); hat.scale.copy(hs);
    const hb = new G.Body({ mass: 0.4, inertia: [0.01, 0.01, 0.01], shapes: [{ x: 0, y: 0.08 * sc, z: 0, r: 0.2 * sc }], rest: 0.2, fric: 0.8, drag: 12, angDamp: 0.6 });
    hb.pos.copy(hp); hb.quat.copy(hq);
    hb.vel.set(vx * 0.5 + (Math.random() - 0.5) * 6, 6 + Math.random() * 4, vz * 0.5 + (Math.random() - 0.5) * 6);
    hb.ang.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
    hb.boundR = 0.25 * sc;
    K.addBody(hb.setMesh(hat));
    const carrot = G.shadow(new THREE.Mesh(G.carrotGeo, G.carrotMat), true, false);
    const cb = new G.Body({ mass: 0.1, inertia: [0.002, 0.002, 0.002], shapes: [{ x: 0, y: 0, z: 0, r: 0.06 }], rest: 0.3, fric: 0.8, drag: 12, angDamp: 0.5 });
    cb.pos.set(ob.x, ob.y + 1.44 * sc, ob.z + 0.3 * sc);
    cb.vel.set(vx * 0.7 + (Math.random() - 0.5) * 8, 4 + Math.random() * 4, vz * 0.7 + Math.random() * 5);
    cb.ang.set(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    cb.boundR = 0.1;
    K.addBody(cb.setMesh(carrot));
    if (G.fx) {
      G.fx.burst(ob.x, ob.y + 1.0 * sc, ob.z, 30, 6, vx * 0.25, vz * 0.25);
      G.fx.popup('POOF!', ob.x, ob.y + 2.1 * sc, ob.z, 'snow');
    }
    if (G.audio) G.audio.play('pop');
  };

  // ----------------------------------------------------------------- gates
  function addGate(ch, s, label, record) {
    const g = new THREE.Group();
    const half = C.HALF_W + 1.7;
    const cx = T.center(s);
    for (let side = -1; side <= 1; side += 2) {
      const x = cx + side * half;
      T.base(x, s, o);
      const pole = G.shadow(new THREE.Mesh(K.poleStripeGeo, K.poleStripeMat), true, false);
      pole.position.set(x, o.h - 0.3, -s);
      g.add(pole);
    }
    const tex = G.canvasTex(1024, 128, (c, w, h) => {
      const grd = c.createLinearGradient(0, 0, 0, h);
      if (record) { grd.addColorStop(0, '#ffe066'); grd.addColorStop(1, '#ffab1a'); }
      else { grd.addColorStop(0, '#ff5a6a'); grd.addColorStop(1, '#d81f3a'); }
      c.fillStyle = grd; c.fillRect(0, 0, w, h);
      // checker ends
      const sq = 16;
      for (let y = 0; y < h; y += sq) {
        for (let x = 0; x < 96; x += sq) {
          c.fillStyle = ((x / sq + y / sq) % 2) === 0 ? '#1c2740' : '#ffffff';
          c.fillRect(x, y, sq, sq); c.fillRect(w - 96 + x, y, sq, sq);
        }
      }
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '92px "Lilita One", "Arial Black", sans-serif';
      c.lineWidth = 12; c.lineJoin = 'round';
      c.strokeStyle = '#1c2740';
      c.strokeText(label, w / 2, h / 2 + 5);
      c.fillStyle = '#ffffff';
      c.fillText(label, w / 2, h / 2 + 5);
    });
    const mat = G.mat.lambert(0xffffff, { map: tex, side: THREE.DoubleSide });
    const banner = G.shadow(new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 2.5), mat), true, false);
    T.base(cx, s, o);
    banner.position.set(cx, o.h + 6.0, -s);
    g.add(banner);
    // checkered line on the snow
    const n = 26, lp = [], luv = [], lidx = [];
    for (let a = 0; a <= n; a++) {
      const x = cx - half + 2 * half * a / n;
      for (let b = 0; b < 2; b++) {
        const ss = s + b * 1.6;
        T.base(x, ss, o);
        lp.push(x, o.h + 0.06, -ss);
        luv.push(a / n * 13, b);
      }
    }
    for (let a = 0; a < n; a++) {
      const p0 = a * 2;
      lidx.push(p0, p0 + 2, p0 + 1, p0 + 1, p0 + 2, p0 + 3);
    }
    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lp), 3));
    lgeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(luv), 2));
    lgeo.setIndex(lidx);
    lgeo.computeVertexNormals();
    const line = new THREE.Mesh(lgeo, G.mat.lambert(0xffffff, { map: checkerTex() }));
    line.receiveShadow = true;
    g.add(line);
    K.scene.add(g);
    ch.extras.push(g);
    const gate = { s, x: cx, y: o.h, z: -s, group: g, banner, record, passed: false };
    ch.data.gates.push(gate);
    K.gates.push(gate);
  }
  let _checker = null;
  function checkerTex() {
    if (_checker) return _checker;
    _checker = G.canvasTex(64, 64, (c, w, h) => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#1c2740';
      c.fillRect(0, 0, w / 2, h / 2); c.fillRect(w / 2, h / 2, w / 2, h / 2);
    }, { repeat: [1, 1] });
    _checker.magFilter = THREE.NearestFilter;
    return _checker;
  }

  // ---------------------------------------------------------------- debris
  K.addBody = function (b) {
    K.bodies.push(b);
    if (b.mesh) K.scene.add(b.mesh);
    return b;
  };
  K.spawnTubeBody = function (pos, quat, vel, ang) {
    const shapes = [{ x: 0, y: 0, z: 0, r: 0.2 }];
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * 6.2832;
      shapes.push({ x: Math.cos(a) * 0.5, y: 0, z: Math.sin(a) * 0.5, r: 0.2 });
    }
    const b = new G.Body({ mass: 5, inertia: [0.85, 1.35, 0.85], shapes, rest: 0.5, fric: 0.45, drag: 9.5, angDamp: 0.35 });
    b.pos.copy(pos); b.quat.copy(quat); b.vel.copy(vel); b.ang.copy(ang);
    b.boundR = 0.7;
    return b;
  };
  K.spawnHat = function (pos, quat, vel) {
    if (!K.hatGeo) K.hatGeo = G.hatGeo({ hat: 0x2b2f3a });
    const hat = G.shadow(new THREE.Mesh(K.hatGeo, K.hatMat), true, false);
    const b = new G.Body({ mass: 0.4, inertia: [0.012, 0.012, 0.012], shapes: [{ x: 0, y: 0.08, z: 0, r: 0.2 }], rest: 0.25, fric: 0.8, drag: 11, angDamp: 0.6 });
    b.pos.copy(pos); b.quat.copy(quat); b.vel.copy(vel);
    b.ang.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
    b.boundR = 0.25;
    return K.addBody(b.setMesh(hat));
  };
  function collideBody(b) {
    const br = b.boundR || 0.3;
    if (b.vel.lengthSq() < 2.5) return;
    const obs = K.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      if (!ob.alive || ob.kind === 'ramp') continue;
      const dx = b.pos.x - ob.x, dz = b.pos.z - ob.z;
      if (dx > 4 || dx < -4 || dz > 4 || dz < -4) continue;
      const hy = b.pos.y - ob.y;
      if (hy > ob.h + br || hy < -br) continue;
      const rad = (ob.kind === 'tree' ? (hy < ob.fy ? ob.r0 : ob.r1 * 0.8) : ob.r) + br * 0.75;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rad * rad) continue;
      if (ob.kind === 'snowman') {
        K.explodeSnowman(ob, b.vel.x, b.vel.y, b.vel.z);
        b.vel.multiplyScalar(0.78);
        continue;
      }
      if (ob.kind === 'skier') {
        K.knockSkier(ob, b.vel.x * 1.1, b.vel.y + 3, b.vel.z * 1.1);
        b.vel.multiplyScalar(0.7);
        continue;
      }
      const d = Math.sqrt(d2) || 1e-3;
      const nx = dx / d, nz = dz / d;
      const pen = rad - d;
      b.pos.x += nx * pen; b.pos.z += nz * pen;
      const vn = b.vel.x * nx + b.vel.z * nz;
      if (vn < 0) {
        b.vel.x -= 1.45 * vn * nx; b.vel.z -= 1.45 * vn * nz;
        b.vel.multiplyScalar(0.8);
        b.ang.x += (Math.random() - 0.5) * 9; b.ang.z += (Math.random() - 0.5) * 9;
      }
      if (ob.kind === 'tree') K.shakeTree(ob, 0.5);
    }
  }
  K.shakeTree = function (ob, amount) {
    if (ob.shake > 0.15) return;
    ob.shake = amount || 1;
    if (G.fx) G.fx.treeSnow(ob.x, ob.y + ob.h * 0.55, ob.z, ob.r1);
  };
  K.stepBodies = function (dt, heroZ) {
    for (let i = K.bodies.length - 1; i >= 0; i--) {
      const b = K.bodies[i];
      b.step(dt);
      if (b.alive) {
        if (!b.sleep) collideBody(b);
        if (b.impact > 5 && G.fx && !b.sleep) G.fx.burst(b.impactX, b.impactY, b.impactZ, Math.min(10, 2 + b.impact * 0.4), 2.5);
        if (b.age > 45 || b.pos.z > heroZ + 150 || b.pos.z < heroZ - 520) b.alive = false;
      }
      if (!b.alive) {
        if (b.mesh) K.scene.remove(b.mesh);
        K.bodies.splice(i, 1);
      }
    }
  };
  K.animate = function (dt) {
    // trees wobble after being hit
    for (let i = 0; i < K.obstacles.length; i++) {
      const ob = K.obstacles[i];
      if (ob.kind !== 'tree' || ob.shake <= 0) continue;
      ob.shake -= dt;
      const t = ob.shake;
      const a = Math.max(0, t) * 0.09 * Math.sin(t * 26);
      ob.mesh.rotation.z = a;
      ob.mesh.rotation.x = a * 0.6;
      if (ob.shake <= 0) { ob.mesh.rotation.z = 0; ob.mesh.rotation.x = 0; }
    }
  };
  // obstacles close to a point (for ragdoll and debris collisions)
  K.near = function (x, z, out) {
    out.length = 0;
    const obs = K.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const ob = obs[i];
      if (!ob.alive || ob.kind === 'ramp') continue;
      const dx = ob.x - x, dz = ob.z - z;
      if (dx < 7 && dx > -7 && dz < 7 && dz > -7) out.push(ob);
    }
    return out;
  };
})();
