/* TUBE RUSH — characters: hero, snow tube, skiers, snowmen, rocks and the poses
   that drive the ragdolls while they are still under control. */
(function () {
  'use strict';
  const G = window.G;
  const I = G.IDX;
  const mat = G.mat;
  const TR = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const RX = (a) => new THREE.Matrix4().makeRotationX(a);
  const RY = (a) => new THREE.Matrix4().makeRotationY(a);
  const RZ = (a) => new THREE.Matrix4().makeRotationZ(a);
  const SC = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);
  const col = (h) => new THREE.Color(h);

  // ------------------------------------------------------------------- poses
  function pose(arr) {
    const f = new Float32Array(I.N * 3);
    for (let i = 0; i < I.N; i++) { f[i * 3] = arr[i][0]; f[i * 3 + 1] = arr[i][1]; f[i * 3 + 2] = arr[i][2]; }
    return f;
  }
  // make every limb exactly as long as its bone so nothing snaps when a pose is released
  function fitPose(f) {
    const bones = [[I.SHL, I.ELL], [I.ELL, I.HAL], [I.SHR, I.ELR], [I.ELR, I.HAR], [I.HIPL, I.KNL], [I.KNL, I.FTL], [I.HIPR, I.KNR], [I.KNR, I.FTR]];
    for (const [a, b] of bones) {
      const rest = G.REST_POSE, d = Math.hypot(rest[a][0] - rest[b][0], rest[a][1] - rest[b][1], rest[a][2] - rest[b][2]);
      const dx = f[b * 3] - f[a * 3], dy = f[b * 3 + 1] - f[a * 3 + 1], dz = f[b * 3 + 2] - f[a * 3 + 2];
      const l = Math.hypot(dx, dy, dz) || 1;
      f[b * 3] = f[a * 3] + dx / l * d; f[b * 3 + 1] = f[a * 3 + 1] + dy / l * d; f[b * 3 + 2] = f[a * 3 + 2] + dz / l * d;
    }
    return f;
  }
  const P = G.poses = {};
  P.STAND = fitPose(pose(G.REST_POSE));
  // sitting in the tube: origin = centre of the tube, facing -z
  P.SIT = fitPose(pose([
    [0, 0.83, 0.10],
    [-0.19, 0.58, 0.14], [0.19, 0.58, 0.14],
    [-0.11, 0.10, 0.10], [0.11, 0.10, 0.10],
    [-0.40, 0.40, 0.08], [-0.52, 0.27, -0.13],
    [0.40, 0.40, 0.08], [0.52, 0.27, -0.13],
    [-0.14, 0.33, -0.25], [-0.17, 0.30, -0.66],
    [0.14, 0.33, -0.25], [0.17, 0.30, -0.66],
    [0, 0.57, 0.14],
    [0, 0.31, 0.11],
  ]));
  // arms in the air ("wheee")
  P.SIT_UP = fitPose(pose([
    [0, 0.85, 0.10],
    [-0.19, 0.60, 0.13], [0.19, 0.60, 0.13],
    [-0.11, 0.10, 0.10], [0.11, 0.10, 0.10],
    [-0.43, 0.76, 0.10], [-0.52, 1.02, 0.04],
    [0.43, 0.76, 0.10], [0.52, 1.02, 0.04],
    [-0.14, 0.33, -0.25], [-0.17, 0.30, -0.66],
    [0.14, 0.33, -0.25], [0.17, 0.30, -0.66],
    [0, 0.59, 0.13],
    [0, 0.31, 0.11],
  ]));
  // tucked forward for speed
  P.SIT_TUCK = fitPose(pose([
    [0, 0.70, -0.14],
    [-0.19, 0.50, -0.02], [0.19, 0.50, -0.02],
    [-0.11, 0.10, 0.10], [0.11, 0.10, 0.10],
    [-0.38, 0.34, -0.08], [-0.50, 0.27, -0.22],
    [0.38, 0.34, -0.08], [0.50, 0.27, -0.22],
    [-0.14, 0.33, -0.25], [-0.17, 0.30, -0.66],
    [0.14, 0.33, -0.25], [0.17, 0.30, -0.66],
    [0, 0.49, -0.02],
    [0, 0.28, 0.05],
  ]));
  // skiing crouch: origin = snow under the boots
  P.SKI = fitPose(pose([
    [0, 1.50, -0.28],
    [-0.19, 1.28, -0.20], [0.19, 1.28, -0.20],
    [-0.11, 0.84, 0.06], [0.11, 0.84, 0.06],
    [-0.33, 1.02, -0.22], [-0.36, 0.84, -0.44],
    [0.33, 1.02, -0.22], [0.36, 0.84, -0.44],
    [-0.14, 0.50, -0.22], [-0.14, 0.07, 0.0],
    [0.14, 0.50, -0.22], [0.14, 0.07, 0.0],
    [0, 1.27, -0.20],
    [0, 1.03, -0.07],
  ]));
  // upright on skis (gliding)
  P.SKI_UP = fitPose(pose([
    [0, 1.60, -0.10],
    [-0.19, 1.36, -0.05], [0.19, 1.36, -0.05],
    [-0.11, 0.90, 0.02], [0.11, 0.90, 0.02],
    [-0.31, 1.10, -0.10], [-0.34, 0.92, -0.32],
    [0.31, 1.10, -0.10], [0.34, 0.92, -0.32],
    [-0.14, 0.50, -0.12], [-0.14, 0.07, 0.0],
    [0.14, 0.50, -0.12], [0.14, 0.07, 0.0],
    [0, 1.35, -0.05],
    [0, 1.10, -0.02],
  ]));
  G.blendPose = function (out, a, b, t) {
    for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    return out;
  };

  // ---------------------------------------------------------------- geometry
  function headGeo(pal, helmet, bare) {
    const parts = [];
    const skin = col(pal.skin), hat = col(pal.hat), white = col(0xffffff), dark = col(0x1c2029), lens = col(pal.lens || 0xff7a1a), cheek = col(0xff8c8c);
    parts.push({ geo: new THREE.SphereGeometry(0.2, 16, 12), color: skin });
    const tilt = 0.22;
    const cap = helmet ? 0.6 : 0.47;
    if (bare) {
      // hair: shows once the hat has flown off
      parts.push({ geo: new THREE.SphereGeometry(0.207, 16, 7, 0, Math.PI * 2, 0, Math.PI * 0.52), matrix: RX(tilt), color: col(pal.hair || 0x5a3a22) });
    } else {
      parts.push({ geo: new THREE.SphereGeometry(0.22, 16, 7, 0, Math.PI * 2, 0, Math.PI * cap), matrix: RX(tilt), color: hat });
      parts.push({ geo: new THREE.TorusGeometry(0.214, 0.042, 6, 18), matrix: RX(tilt).multiply(RX(Math.PI / 2)).multiply(TR(0, 0.03, 0)), color: helmet ? dark : white });
      if (!helmet) parts.push({ geo: new THREE.SphereGeometry(0.078, 10, 8), matrix: TR(0, 0.27, 0.04), color: white });
    }
    // goggles
    parts.push({ geo: new THREE.SphereGeometry(0.214, 12, 4, Math.PI * 1.5 - 0.95, 1.9, 1.16, 0.44), color: lens });
    parts.push({ geo: new THREE.TorusGeometry(0.206, 0.022, 5, 18), matrix: RX(Math.PI / 2).multiply(TR(0, 0.03, 0)), color: dark });
    parts.push({ geo: new THREE.SphereGeometry(0.034, 8, 6), matrix: TR(0, -0.035, -0.2), color: skin });
    parts.push({ geo: new THREE.SphereGeometry(0.036, 8, 6), matrix: SC(1, 0.7, 0.5).multiply(TR(0.118, -0.075, -0.158)), color: cheek });
    parts.push({ geo: new THREE.SphereGeometry(0.036, 8, 6), matrix: SC(1, 0.7, 0.5).multiply(TR(-0.118, -0.075, -0.158)), color: cheek });
    parts.push({ geo: new THREE.TorusGeometry(0.05, 0.009, 4, 8, Math.PI), matrix: RZ(Math.PI).multiply(TR(0, -0.085, -0.186)), color: dark });
    return G.mergeParts(parts);
  }
  function hatGeo(pal) {
    const hat = col(pal.hat), white = col(0xffffff);
    const parts = [];
    parts.push({ geo: new THREE.SphereGeometry(0.22, 16, 7, 0, Math.PI * 2, 0, Math.PI * 0.47), color: hat });
    parts.push({ geo: new THREE.TorusGeometry(0.214, 0.042, 6, 18), matrix: RX(Math.PI / 2).multiply(TR(0, 0.03, 0)), color: white });
    parts.push({ geo: new THREE.SphereGeometry(0.078, 10, 8), matrix: TR(0, 0.24, 0), color: white });
    const g = G.mergeParts(parts);
    g.translate(0, -0.1, 0);
    return g;
  }
  function torsoGeo(pal) {
    const parts = [];
    const jacket = col(pal.jacket), white = col(0xffffff), pants = col(pal.pants), scarf = col(pal.scarf);
    parts.push({ geo: new THREE.CapsuleGeometry(0.165, 0.25, 4, 12), matrix: SC(1.28, 1, 0.86), color: jacket });
    parts.push({ geo: new THREE.CapsuleGeometry(0.173, 0.05, 3, 12), matrix: SC(1.28, 1, 0.86).multiply(TR(0, 0.07, 0)), color: white });
    parts.push({ geo: new THREE.SphereGeometry(0.168, 12, 8), matrix: SC(1.12, 0.82, 0.92).multiply(TR(0, -0.25, 0)), color: pants });
    parts.push({ geo: new THREE.TorusGeometry(0.12, 0.052, 6, 14), matrix: RX(Math.PI / 2).multiply(TR(0, 0.285, 0)), color: scarf });
    return G.mergeParts(parts);
  }
  function bootGeo(pal) {
    const parts = [];
    const boot = col(pal.boot), sole = col(0xe8edf5);
    parts.push({ geo: new THREE.BoxGeometry(0.14, 0.14, 0.28), matrix: TR(0, 0.0, -0.07), color: boot });
    parts.push({ geo: new THREE.BoxGeometry(0.15, 0.035, 0.29), matrix: TR(0, -0.07, -0.07), color: sole });
    return G.mergeParts(parts);
  }
  const LIMBS = {
    uarm: [0.07, 0.29, 'jacket'], farm: [0.062, 0.29, 'jacket'],
    thigh: [0.092, 0.42, 'pants'], shin: [0.08, 0.42, 'pants'],
  };
  const limbGeo = {};
  for (const k in LIMBS) limbGeo[k] = new THREE.CapsuleGeometry(LIMBS[k][0], LIMBS[k][1], 3, 8);
  const mittGeo = new THREE.SphereGeometry(0.086, 10, 8);
  mittGeo.scale(1, 1.2, 1);
  const skiGeo = (function () {
    const parts = [];
    const c = col(0xffffff), c2 = col(0x22252e);
    parts.push({ geo: new THREE.BoxGeometry(0.1, 0.026, 1.62), matrix: TR(0, 0, -0.05), color: c });
    parts.push({ geo: new THREE.BoxGeometry(0.1, 0.026, 0.2), matrix: RX(0.5).multiply(TR(0, 0, -0.95)), color: c });
    parts.push({ geo: new THREE.BoxGeometry(0.085, 0.05, 0.3), matrix: TR(0, 0.04, 0.05), color: c2 });
    return G.mergeParts(parts);
  })();
  const poleGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.15, 5);
  poleGeo.translate(0, -0.45, 0);
  const basketGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 8);
  basketGeo.translate(0, -0.95, 0);

  const HERO_PAL = { skin: 0xffcf9f, jacket: 0xffc21a, pants: 0x2b55b8, hat: 0xe8323f, scarf: 0x13b8a6, mitt: 0xe8323f, boot: 0x232733, lens: 0xff7a1a };
  G.HERO_PAL = HERO_PAL;
  const SKIER_PALS = [
    { skin: 0xf2c49b, jacket: 0xff4f9a, pants: 0x232733, hat: 0xf4f7ff, scarf: 0xffffff, mitt: 0x232733, boot: 0x3a3f4d, lens: 0x35d0ff },
    { skin: 0xd9a47a, jacket: 0x8bd32f, pants: 0x1f2f5c, hat: 0xff8a1f, scarf: 0x232733, mitt: 0x1f2f5c, boot: 0x232733, lens: 0xffd23f },
    { skin: 0xffd9b8, jacket: 0x8e5cf0, pants: 0x4a5163, hat: 0xffd23f, scarf: 0xffffff, mitt: 0xffd23f, boot: 0x232733, lens: 0xff5a8a },
    { skin: 0xc68e63, jacket: 0x27c4e8, pants: 0x232733, hat: 0xe8323f, scarf: 0xffffff, mitt: 0xe8323f, boot: 0x3a3f4d, lens: 0xffa23f },
    { skin: 0xf2c49b, jacket: 0xff7a1a, pants: 0x1f2f5c, hat: 0xf4f7ff, scarf: 0x232733, mitt: 0x1f2f5c, boot: 0x232733, lens: 0x6cf0ff },
    { skin: 0xffcf9f, jacket: 0xe8323f, pants: 0xf4f7ff, hat: 0x232733, scarf: 0xffffff, mitt: 0x232733, boot: 0x232733, lens: 0xffd23f },
  ];
  G.SKIER_PALS = SKIER_PALS;
  const SKI_COLORS = [0xff4f9a, 0x8bd32f, 0x8e5cf0, 0x27c4e8, 0xff7a1a, 0xe8323f, 0xffd23f];

  const geoCache = new Map();
  function charGeos(pal, helmet, bare) {
    const key = JSON.stringify(pal) + (helmet ? 'H' : 'B') + (bare ? 'N' : '');
    let g = geoCache.get(key);
    if (!g) { g = { head: headGeo(pal, helmet, bare), torso: torsoGeo(pal), boot: bootGeo(pal) }; geoCache.set(key, g); }
    return g;
  }
  G.charGeos = charGeos;
  // build a character: returns a rig whose parts are placed from ragdoll particles
  G.buildCharacter = function (pal, opts) {
    opts = opts || {};
    const helmet = !!opts.helmet;
    const bare = !!opts.bare;
    const geos = charGeos(pal, helmet, bare);
    const group = new THREE.Group();
    const body = mat.phong(0xffffff, { vertexColors: true, shininess: 18, specular: 0x333333 });
    const limbMat = {
      jacket: mat.phong(pal.jacket, { shininess: 14, specular: 0x222222 }),
      pants: mat.phong(pal.pants, { shininess: 10, specular: 0x222222 }),
    };
    const mittMat = mat.phong(pal.mitt, { shininess: 8 });
    const rig = { group, limbs: [], scale: 1, pal, body };
    rig.torso = G.shadow(new THREE.Mesh(geos.torso, body), true, false);
    rig.head = G.shadow(new THREE.Mesh(geos.head, body), true, false);
    group.add(rig.torso, rig.head);
    if (bare) {
      // the hero's hat is its own mesh so it can fly off in a crash
      const hg = hatGeo(pal);
      hg.translate(0, 0.1, 0);
      hg.rotateX(0.22);
      rig.hat = G.shadow(new THREE.Mesh(hg, mat.phong(0xffffff, { vertexColors: true, shininess: 12 })), true, false);
      rig.head.add(rig.hat);
    }
    const addLimb = (key, a, b) => {
      const m = G.shadow(new THREE.Mesh(limbGeo[key], limbMat[LIMBS[key][2]]), true, false);
      rig.limbs.push({ mesh: m, a, b, len: LIMBS[key][1] });
      group.add(m);
    };
    addLimb('uarm', I.SHL, I.ELL); addLimb('farm', I.ELL, I.HAL);
    addLimb('uarm', I.SHR, I.ELR); addLimb('farm', I.ELR, I.HAR);
    addLimb('thigh', I.HIPL, I.KNL); addLimb('shin', I.KNL, I.FTL);
    addLimb('thigh', I.HIPR, I.KNR); addLimb('shin', I.KNR, I.FTR);
    rig.mitts = [I.HAL, I.HAR].map((i) => {
      const m = G.shadow(new THREE.Mesh(mittGeo, mittMat), true, false);
      group.add(m);
      return { mesh: m, i };
    });
    rig.boots = [I.FTL, I.FTR].map((i, n) => {
      const m = G.shadow(new THREE.Mesh(geos.boot, body), true, false);
      group.add(m);
      return { mesh: m, i, knee: n === 0 ? I.KNL : I.KNR };
    });
    if (opts.poles) {
      const pm = mat.phong(0xdfe5ee, { shininess: 60 });
      rig.poles = rig.mitts.map((mm) => {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(poleGeo, pm), new THREE.Mesh(basketGeo, pm));
        g.rotation.x = 0.55;
        mm.mesh.add(g);
        return g;
      });
    }
    return rig;
  };

  const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _c = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
  const _bz = new THREE.Vector3();

  // place all parts of a rig from the ragdoll's particle positions
  G.updateRig = function (rig, rd) {
    const p = rd.p, sc = rd.scale;
    const k = (i) => i * 3;
    // torso frame
    _x.set((p[k(I.SHR)] - p[k(I.SHL)]) + (p[k(I.HIPR)] - p[k(I.HIPL)]),
      (p[k(I.SHR) + 1] - p[k(I.SHL) + 1]) + (p[k(I.HIPR) + 1] - p[k(I.HIPL) + 1]),
      (p[k(I.SHR) + 2] - p[k(I.SHL) + 2]) + (p[k(I.HIPR) + 2] - p[k(I.HIPL) + 2]));
    _y.set((p[k(I.SHL)] + p[k(I.SHR)]) - (p[k(I.HIPL)] + p[k(I.HIPR)]),
      (p[k(I.SHL) + 1] + p[k(I.SHR) + 1]) - (p[k(I.HIPL) + 1] + p[k(I.HIPR) + 1]),
      (p[k(I.SHL) + 2] + p[k(I.SHR) + 2]) - (p[k(I.HIPL) + 2] + p[k(I.HIPR) + 2]));
    _y.normalize();
    _z.crossVectors(_x, _y).normalize();
    _x.crossVectors(_y, _z);
    _c.set((p[k(I.SHL)] + p[k(I.SHR)] + p[k(I.HIPL)] + p[k(I.HIPR)]) * 0.25,
      (p[k(I.SHL) + 1] + p[k(I.SHR) + 1] + p[k(I.HIPL) + 1] + p[k(I.HIPR) + 1]) * 0.25,
      (p[k(I.SHL) + 2] + p[k(I.SHR) + 2] + p[k(I.HIPL) + 2] + p[k(I.HIPR) + 2]) * 0.25);
    _m.makeBasis(_x, _y, _z);
    rig.torso.quaternion.setFromRotationMatrix(_m);
    rig.torso.position.copy(_c);
    rig.torso.scale.setScalar(sc);
    // head: up along the neck, facing the way the torso faces
    _y.set(p[k(I.HEAD)] - p[k(I.CHEST)], p[k(I.HEAD) + 1] - p[k(I.CHEST) + 1], p[k(I.HEAD) + 2] - p[k(I.CHEST) + 2]).normalize();
    _bz.copy(_z).addScaledVector(_y, -_z.dot(_y));
    if (_bz.lengthSq() < 1e-6) _bz.copy(_x).cross(_y);
    _bz.normalize();
    _x.crossVectors(_y, _bz);
    _m.makeBasis(_x, _y, _bz);
    rig.head.quaternion.setFromRotationMatrix(_m);
    rig.head.position.set(p[k(I.HEAD)], p[k(I.HEAD) + 1], p[k(I.HEAD) + 2]);
    rig.head.scale.setScalar(sc);
    // limbs
    for (let i = 0; i < rig.limbs.length; i++) {
      const l = rig.limbs[i], m = l.mesh, a = k(l.a), b = k(l.b);
      _d.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]);
      const dist = _d.length() || 1e-4;
      _d.multiplyScalar(1 / dist);
      m.position.set((p[a] + p[b]) * 0.5, (p[a + 1] + p[b + 1]) * 0.5, (p[a + 2] + p[b + 2]) * 0.5);
      m.quaternion.setFromUnitVectors(G.UP, _d);
      m.scale.set(sc, sc * G.clamp(dist / (l.len * sc), 0.6, 1.5), sc);
    }
    for (let i = 0; i < 2; i++) {
      const mm = rig.mitts[i], a = k(mm.i);
      mm.mesh.position.set(p[a], p[a + 1], p[a + 2]);
      mm.mesh.scale.setScalar(sc);
      const bt = rig.boots[i], f = k(bt.i), kn = k(bt.knee);
      _y.set(p[kn] - p[f], p[kn + 1] - p[f + 1], p[kn + 2] - p[f + 2]).normalize();
      _bz.copy(_z).addScaledVector(_y, -_z.dot(_y));
      if (_bz.lengthSq() < 1e-6) _bz.copy(_x).cross(_y);
      _bz.normalize();
      _x.crossVectors(_y, _bz);
      _m.makeBasis(_x, _y, _bz);
      bt.mesh.quaternion.setFromRotationMatrix(_m);
      bt.mesh.position.set(p[f], p[f + 1], p[f + 2]);
      bt.mesh.scale.setScalar(sc);
    }
  };

  // --------------------------------------------------------------- snow tube
  G.buildTube = function () {
    const g = new THREE.Group();
    let geo = new THREE.TorusGeometry(0.5, 0.2, 14, 36);
    geo.rotateX(Math.PI / 2);
    geo = geo.toNonIndexed();
    const n = geo.attributes.position.count;
    const colors = new Float32Array(n * 3);
    const a = col(0xf03a47), b = col(0xffffff);
    for (let i = 0; i < n; i += 3) {
      let cx = 0, cz = 0;
      for (let j = 0; j < 3; j++) { cx += geo.attributes.position.getX(i + j); cz += geo.attributes.position.getZ(i + j); }
      let ang = Math.atan2(cz, cx);
      if (ang < 0) ang += Math.PI * 2;
      const c = (Math.floor(ang / (Math.PI * 2) * 12) % 2) === 0 ? a : b;
      for (let j = 0; j < 3; j++) { colors[(i + j) * 3] = c.r; colors[(i + j) * 3 + 1] = c.g; colors[(i + j) * 3 + 2] = c.b; }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const ring = G.shadow(new THREE.Mesh(geo, mat.phong(0xffffff, { vertexColors: true, shininess: 90, specular: 0x777777 })), true, false);
    const floor = G.shadow(new THREE.Mesh(new THREE.CircleGeometry(0.52, 24), mat.lambert(0x22304f)), false, true);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.11;
    const handleMat = mat.phong(0x20242e, { shininess: 30 });
    for (let side = -1; side <= 1; side += 2) {
      const h = G.shadow(new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 6, 10, Math.PI), handleMat), true, false);
      h.position.set(side * 0.5, 0.19, -0.13);
      h.rotation.y = Math.PI / 2;
      g.add(h);
    }
    g.add(ring, floor);
    return g;
  };

  // scarf: a little ribbon that streams behind the hero
  const SCARF_N = 9;
  G.buildScarf = function (color) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(SCARF_N * 2 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const idx = [];
    for (let i = 0; i < SCARF_N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat.lambert(color, { side: THREE.DoubleSide }));
    m.frustumCulled = false;
    m.castShadow = true;
    m.customDepthMaterial = G.depthMatDS;
    const pts = new Float32Array(SCARF_N * 3);
    return { mesh: m, pts, pos, n: SCARF_N, inited: false };
  };
  const _sv = new THREE.Vector3(), _sw = new THREE.Vector3(), _sd = new THREE.Vector3();
  // anchor: world position of the neck, wind: velocity of the air relative to the hero
  G.updateScarf = function (sc, anchor, wind, time, dt) {
    const pts = sc.pts, n = sc.n, seg = 0.13;
    if (!sc.inited) {
      for (let i = 0; i < n; i++) { pts[i * 3] = anchor.x; pts[i * 3 + 1] = anchor.y - i * seg; pts[i * 3 + 2] = anchor.z; }
      sc.inited = true;
    }
    pts[0] = anchor.x; pts[1] = anchor.y; pts[2] = anchor.z;
    const wl = wind.length();
    const flutter = Math.min(1, wl / 14);
    for (let i = 1; i < n; i++) {
      const ph = time * (9 + wl * 0.5) - i * 0.9;
      // direction: blown by the wind, drooping when slow
      _sd.set(wind.x / (wl + 4), wind.y / (wl + 4) - 0.9 / (1 + wl * 0.25), wind.z / (wl + 4));
      _sd.x += Math.sin(ph) * 0.35 * flutter;
      _sd.y += Math.cos(ph * 1.3) * 0.3 * flutter + 0.12 * flutter;
      _sd.normalize();
      const k = i * 3;
      const tx = pts[k - 3] + _sd.x * seg, ty = pts[k - 2] + _sd.y * seg, tz = pts[k - 1] + _sd.z * seg;
      const f = 1 - Math.exp(-(18 + wl) * dt);
      pts[k] += (tx - pts[k]) * f; pts[k + 1] += (ty - pts[k + 1]) * f; pts[k + 2] += (tz - pts[k + 2]) * f;
      // keep segment length
      let dx = pts[k] - pts[k - 3], dy = pts[k + 1] - pts[k - 2], dz = pts[k + 2] - pts[k - 1];
      const l = Math.hypot(dx, dy, dz) || 1e-4;
      const s = seg / l;
      pts[k] = pts[k - 3] + dx * s; pts[k + 1] = pts[k - 2] + dy * s; pts[k + 2] = pts[k - 1] + dz * s;
    }
    const pos = sc.pos;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const j = i < n - 1 ? i + 1 : i, h = i < n - 1 ? i : i - 1;
      _sv.set(pts[j * 3] - pts[h * 3], pts[j * 3 + 1] - pts[h * 3 + 1], pts[j * 3 + 2] - pts[h * 3 + 2]);
      _sw.set(0.25, 1, 0.1).cross(_sv);
      if (_sw.lengthSq() < 1e-6) _sw.set(1, 0, 0);
      _sw.normalize().multiplyScalar(0.055 * (1 - i / n * 0.35));
      pos[i * 6] = pts[k] - _sw.x; pos[i * 6 + 1] = pts[k + 1] - _sw.y; pos[i * 6 + 2] = pts[k + 2] - _sw.z;
      pos[i * 6 + 3] = pts[k] + _sw.x; pos[i * 6 + 4] = pts[k + 1] + _sw.y; pos[i * 6 + 5] = pts[k + 2] + _sw.z;
    }
    sc.mesh.geometry.attributes.position.needsUpdate = true;
    sc.mesh.geometry.computeVertexNormals();
  };

  // ----------------------------------------------------------------- snowman
  const snowGeo = new THREE.SphereGeometry(1, 14, 10);
  const snowMat = mat.lambert(0xf6f9ff);
  G.snowMat = snowMat;
  G.snowGeo = snowGeo;
  let snowmanParts = null, snowmanMat = null;
  function getSnowmanParts() {
    if (snowmanParts) return snowmanParts;
    const black = col(0x1c1f27), orange = col(0xff7a1a), red = col(0xe8323f), brown = col(0x6b4a2e), white = col(0xf6f9ff), coal = col(0x2a2d36);
    // head with face, hat, scarf and arms are merged per snowman so each one is a few draw calls
    snowmanParts = {
      face: () => G.mergeParts([
        { geo: new THREE.SphereGeometry(0.035, 6, 5), matrix: TR(0.09, 0.06, 0.225), color: black },
        { geo: new THREE.SphereGeometry(0.035, 6, 5), matrix: TR(-0.09, 0.06, 0.225), color: black },
        { geo: new THREE.ConeGeometry(0.05, 0.26, 7), matrix: RX(Math.PI / 2).multiply(TR(0, 0, 0.36)), color: orange },
        { geo: new THREE.TorusGeometry(0.06, 0.012, 4, 8, Math.PI), matrix: RZ(Math.PI).multiply(TR(0, -0.07, 0.238)), color: black },
        { geo: new THREE.CylinderGeometry(0.15, 0.17, 0.2, 12), matrix: TR(0, 0.3, 0), color: black },
        { geo: new THREE.CylinderGeometry(0.25, 0.25, 0.03, 14), matrix: TR(0, 0.2, 0), color: black },
        { geo: new THREE.CylinderGeometry(0.172, 0.172, 0.05, 12), matrix: TR(0, 0.24, 0), color: red },
        { geo: new THREE.TorusGeometry(0.2, 0.055, 6, 14), matrix: RX(Math.PI / 2).multiply(TR(0, -0.21, 0)), color: red },
        { geo: new THREE.BoxGeometry(0.09, 0.26, 0.04), matrix: RZ(0.25).multiply(TR(0.15, -0.36, 0.17)), color: red },
      ]),
      body: () => G.mergeParts([
        { geo: new THREE.SphereGeometry(0.04, 6, 5), matrix: TR(0, 0.12, 0.345), color: coal },
        { geo: new THREE.SphereGeometry(0.04, 6, 5), matrix: TR(0, 0.0, 0.36), color: coal },
        { geo: new THREE.SphereGeometry(0.04, 6, 5), matrix: TR(0, -0.12, 0.345), color: coal },
        { geo: new THREE.CylinderGeometry(0.02, 0.025, 0.62, 5), matrix: RZ(-1.0).multiply(TR(0, 0.56, 0)), color: brown },
        { geo: new THREE.CylinderGeometry(0.02, 0.025, 0.62, 5), matrix: RZ(1.0).multiply(TR(0, 0.56, 0)), color: brown },
      ]),
      headGeo: null, bodyGeo: null,
    };
    snowmanParts.headGeo = snowmanParts.face();
    snowmanParts.bodyGeo = snowmanParts.body();
    return snowmanParts;
  }
  let snowHatGeo = null, snowHatMat = null;
  G.buildSnowman = function () {
    const sp = getSnowmanParts();
    const g = new THREE.Group();
    if (!snowmanMat) snowmanMat = mat.lambert(0xffffff, { vertexColors: true });
    const vm = snowmanMat;
    const b1 = G.shadow(new THREE.Mesh(snowGeo, snowMat), true, true); b1.scale.setScalar(0.5); b1.position.y = 0.4;
    const b2 = G.shadow(new THREE.Mesh(snowGeo, snowMat), true, true); b2.scale.setScalar(0.36); b2.position.y = 0.98;
    const b3 = G.shadow(new THREE.Mesh(snowGeo, snowMat), true, true); b3.scale.setScalar(0.25); b3.position.y = 1.44;
    const face = G.shadow(new THREE.Mesh(sp.headGeo, vm), true, false); face.position.y = 1.44;
    const body = G.shadow(new THREE.Mesh(sp.bodyGeo, vm), true, false); body.position.y = 0.98;
    if (!snowHatGeo) {
      snowHatGeo = hatGeo({ hat: 0x2b2f3a });
      snowHatMat = mat.phong(0xffffff, { vertexColors: true, shininess: 12 });
    }
    const hat = G.shadow(new THREE.Mesh(snowHatGeo, snowHatMat), true, false);
    hat.position.y = 1.6; hat.rotation.z = 0.14;
    g.add(b1, b2, b3, face, body, hat);
    g.userData.balls = [b1, b2, b3];
    g.userData.hat = hat;
    return g;
  };
  G.hatGeo = hatGeo;
  G.carrotGeo = (function () {
    const g = new THREE.ConeGeometry(0.05, 0.26, 7);
    g.rotateX(Math.PI / 2);
    return g;
  })();
  G.carrotMat = mat.lambert(0xff7a1a);
  G.skiGeo = skiGeo;
  G.SKI_COLORS = SKI_COLORS;

  // -------------------------------------------------------------------- rock
  let rockGeo = null, rockMat = null;
  G.buildRock = function (rnd) {
    if (!rockGeo) {
      let g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.attributes.position;
      const r = G.rng(77);
      // displace shared vertices consistently
      const map = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
        let s = map.get(key);
        if (s === undefined) { s = 0.82 + r() * 0.36; map.set(key, s); }
        p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
      }
      g.computeVertexNormals();
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      const grey = col(0x6d7789), dark = col(0x4c5566), snow = col(0xf4f8ff);
      for (let i = 0; i < n; i += 3) {
        const ny = (g.attributes.normal.getY(i) + g.attributes.normal.getY(i + 1) + g.attributes.normal.getY(i + 2)) / 3;
        const cc = ny > 0.55 ? snow : (ny < -0.2 ? dark : grey);
        for (let j = 0; j < 3; j++) { c[(i + j) * 3] = cc.r; c[(i + j) * 3 + 1] = cc.g; c[(i + j) * 3 + 2] = cc.b; }
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.computeVertexNormals();
      rockGeo = g;
      rockMat = mat.lambert(0xffffff, { vertexColors: true, flatShading: true });
    }
    const m = G.shadow(new THREE.Mesh(rockGeo, rockMat), true, true);
    return m;
  };
})();
