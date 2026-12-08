/* TUBE RUSH — effects: snow particles, snowfall, speed lines, the groove the tube
   leaves in the snow, comic popups, confetti, dizzy stars and camera shake. */
(function () {
  'use strict';
  const G = window.G, C = G.cfg;
  const F = G.fx = {};
  const MAXP = 1600, FLAKES = 520, LINES = 46, TRAIL_N = 110, TRAIL_LIFE = 2.6;
  const rnd = Math.random;
  let scene, camera, renderer;
  let pts, pPos, pCol, pSize, pVel, pLife, pMax, pA0, pS0, pGrow, pGrav, pDrag, cur = 0, pMat;
  let flakes, fPos, fSeed;
  let lines, lPos, lSeed, linesMat;
  let trail, tPos, tCol, tPts = [];
  let starGroup = null;
  const stars = [];
  let trauma = 0, time = 0;
  let popLayer, flashEl;
  const pops = [];
  const _v = new THREE.Vector3();

  const VERT = [
    'attribute vec4 aColor; attribute float aSize;',
    'uniform vec3 uBend; uniform float uBendZ; uniform float uScale;',
    'varying vec4 vColor;',
    'void main(){',
    '  vec4 wB = modelMatrix * vec4(position, 1.0);',
    '  float bd = wB.z - uBendZ;',
    '  wB.x += uBend.x * bd * bd; wB.y += uBend.y * bd * bd;',
    '  vec4 mv = viewMatrix * wB;',
    '  gl_Position = projectionMatrix * mv;',
    '  gl_PointSize = min(aSize * uScale / max(0.5, -mv.z), 240.0);',
    '  vColor = aColor;',
    '}',
  ].join('\n');
  const FRAG = [
    'varying vec4 vColor;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5;',
    '  float d = dot(c, c);',
    '  if (d > 0.25) discard;',
    '  float a = smoothstep(0.25, 0.1, d);',
    '  gl_FragColor = vec4(vColor.rgb, vColor.a * a);',
    '  #include <colorspace_fragment>',
    '}',
  ].join('\n');

  F.init = function (sc, cam, rend) {
    scene = sc; camera = cam; renderer = rend;
    popLayer = document.getElementById('pops');
    flashEl = document.getElementById('flash');
    pMat = new THREE.ShaderMaterial({
      uniforms: { uBend: G.bend.uBend, uBendZ: G.bend.uBendZ, uScale: { value: 600 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    });

    // pooled particles
    const geo = new THREE.BufferGeometry();
    pPos = new Float32Array(MAXP * 3); pCol = new Float32Array(MAXP * 4); pSize = new Float32Array(MAXP);
    pVel = new Float32Array(MAXP * 3); pLife = new Float32Array(MAXP); pMax = new Float32Array(MAXP);
    pA0 = new Float32Array(MAXP); pS0 = new Float32Array(MAXP); pGrow = new Float32Array(MAXP);
    pGrav = new Float32Array(MAXP); pDrag = new Float32Array(MAXP);
    geo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 4));
    geo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
    pts = new THREE.Points(geo, pMat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    pts.visible = false;
    scene.add(pts);

    // snowfall around the camera
    const fg = new THREE.BufferGeometry();
    fPos = new Float32Array(FLAKES * 3); fSeed = new Float32Array(FLAKES);
    const fCol = new Float32Array(FLAKES * 4), fSize = new Float32Array(FLAKES);
    for (let i = 0; i < FLAKES; i++) {
      fPos[i * 3] = (rnd() - 0.5) * 56; fPos[i * 3 + 1] = (rnd() - 0.5) * 56; fPos[i * 3 + 2] = (rnd() - 0.5) * 56;
      fSeed[i] = rnd();
      fCol[i * 4] = 1; fCol[i * 4 + 1] = 1; fCol[i * 4 + 2] = 1; fCol[i * 4 + 3] = 0.55 + rnd() * 0.4;
      fSize[i] = 0.05 + rnd() * 0.08;
    }
    fg.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fg.setAttribute('aColor', new THREE.BufferAttribute(fCol, 4));
    fg.setAttribute('aSize', new THREE.BufferAttribute(fSize, 1));
    flakes = new THREE.Points(fg, pMat);
    flakes.frustumCulled = false;
    flakes.renderOrder = 7;
    scene.add(flakes);

    // speed lines, drawn in camera space
    const lg = new THREE.BufferGeometry();
    lPos = new Float32Array(LINES * 6);
    lSeed = new Float32Array(LINES * 4);
    for (let i = 0; i < LINES; i++) {
      lSeed[i * 4] = rnd() * 6.2832; lSeed[i * 4 + 1] = 0.4 + rnd() * 0.8;
      lSeed[i * 4 + 2] = -rnd() * 70; lSeed[i * 4 + 3] = 0.6 + rnd() * 0.8;
    }
    lg.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    linesMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
    lines = new THREE.LineSegments(lg, linesMat);
    lines.frustumCulled = false;
    lines.renderOrder = 8;
    camera.add(lines);

    // groove left in the snow
    const tg = new THREE.BufferGeometry();
    tPos = new Float32Array(TRAIL_N * 18);
    tCol = new Float32Array(TRAIL_N * 24);
    tg.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
    tg.setAttribute('color', new THREE.BufferAttribute(tCol, 4));
    const tm = G.mat.basic(0xffffff, { vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    tm.polygonOffset = true; tm.polygonOffsetFactor = -2; tm.polygonOffsetUnits = -4;
    trail = new THREE.Mesh(tg, tm);
    trail.frustumCulled = false;
    trail.renderOrder = 1;
    scene.add(trail);

    // dizzy stars
    const tex = G.canvasTex(64, 64, (g, w) => {
      g.translate(w / 2, w / 2);
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 10 : 24, a = i * Math.PI / 5 - Math.PI / 2;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = '#1c2740'; g.stroke();
      g.fillStyle = '#ffd92e'; g.fill();
    });
    starGroup = new THREE.Group();
    starGroup.visible = false;
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      s.scale.setScalar(0.36);
      s.renderOrder = 20;
      starGroup.add(s);
      stars.push(s);
    }
    scene.add(starGroup);
  };

  function spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, grav, drag, grow) {
    const i = cur; cur = (cur + 1) % MAXP;
    const k = i * 3;
    pPos[k] = x; pPos[k + 1] = y; pPos[k + 2] = z;
    pVel[k] = vx; pVel[k + 1] = vy; pVel[k + 2] = vz;
    pLife[i] = life; pMax[i] = life; pS0[i] = size; pA0[i] = a; pGrow[i] = grow || 0; pGrav[i] = grav; pDrag[i] = drag;
    const c = i * 4;
    pCol[c] = r; pCol[c + 1] = g; pCol[c + 2] = b; pCol[c + 3] = a;
    pSize[i] = size;
  }

  // chunks of snow thrown into the air
  F.burst = function (x, y, z, n, speed, vx, vz) {
    vx = vx || 0; vz = vz || 0;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.2832, e = rnd() * 1.25, sp = speed * (0.35 + rnd() * 0.75), ce = Math.cos(e);
      spawn(x + (rnd() - 0.5) * 0.5, y + (rnd() - 0.5) * 0.3, z + (rnd() - 0.5) * 0.5,
        Math.cos(a) * ce * sp + vx, Math.sin(e) * sp + 1, Math.sin(a) * ce * sp + vz,
        0.45 + rnd() * 0.65, 0.2 + rnd() * 0.3, 0.9, 0.94, 1.0, 0.95, 16, 1.3, 0.9);
    }
  };
  // fine powder (rooster tail behind the tube)
  F.spray = function (x, y, z, vx, vy, vz, n, size) {
    for (let i = 0; i < n; i++) {
      spawn(x + (rnd() - 0.5) * 0.3, y + rnd() * 0.15, z + (rnd() - 0.5) * 0.3,
        vx + (rnd() - 0.5) * 1.8, vy + rnd() * 1.4, vz + (rnd() - 0.5) * 1.8,
        0.45 + rnd() * 0.5, (size || 0.4) * (0.7 + rnd() * 0.6), 0.86, 0.91, 1.0, 0.5, 3.5, 2.2, 2.8);
    }
  };
  // snow shaken loose from a tree
  F.treeSnow = function (x, y, z, r) {
    for (let i = 0; i < 32; i++) {
      const a = rnd() * 6.2832, d = rnd() * r * 0.9;
      spawn(x + Math.cos(a) * d, y + rnd() * 2.4 - 0.8, z + Math.sin(a) * d,
        Math.cos(a) * (0.4 + rnd()), -0.4 - rnd() * 1.6, Math.sin(a) * (0.4 + rnd()) - 1.4,
        1.0 + rnd() * 0.9, 0.28 + rnd() * 0.34, 0.92, 0.96, 1.0, 0.9, 6.5, 1.0, 0.9);
    }
  };
  F.confetti = function (x, y, z, n) {
    const cols = [[1, 0.2, 0.3], [1, 0.78, 0.08], [0.15, 0.8, 0.4], [0.2, 0.55, 1], [0.72, 0.36, 1], [1, 1, 1]];
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.2832, sp = 2 + rnd() * 8, c = cols[(rnd() * cols.length) | 0];
      spawn(x, y, z, Math.cos(a) * sp, 4 + rnd() * 10, Math.sin(a) * sp - 5, 1.6 + rnd() * 1.5, 0.16 + rnd() * 0.14, c[0], c[1], c[2], 1, 7, 1.5, 0);
    }
  };

  // ------------------------------------------------------------------ trail
  F.trailPush = function (x, z, rx, rz, on) {
    const last = tPts[tPts.length - 1];
    if (last && !last.brk && !on) last.brk = true;
    if (!on) return;
    if (last && !last.brk && Math.abs(last.z - z) + Math.abs(last.x - x) < 0.55) return;
    tPts.push({ x, z, rx, rz, t: 0, brk: false });
    if (tPts.length > TRAIL_N) tPts.shift();
  };
  function updateTrail(dt) {
    const T = G.terrain, w = 0.33;
    let n = 0;
    for (let i = 0; i < tPts.length; i++) {
      const p = tPts[i];
      p.t += dt;
      if (p.t > TRAIL_LIFE) continue;
      const q = tPts[i + 1];
      if (!q || p.brk) continue;
      const a = 0.3 * (1 - p.t / TRAIL_LIFE), b = 0.3 * (1 - q.t / TRAIL_LIFE);
      const ax = p.x - p.rx * w, az = p.z - p.rz * w, bx = p.x + p.rx * w, bz = p.z + p.rz * w;
      const cx = q.x - q.rx * w, cz = q.z - q.rz * w, dx = q.x + q.rx * w, dz = q.z + q.rz * w;
      const ay = T.height(ax, az) + 0.035, by = T.height(bx, bz) + 0.035;
      const cy = T.height(cx, cz) + 0.035, dy = T.height(dx, dz) + 0.035;
      const o = n * 18;
      tPos[o] = ax; tPos[o + 1] = ay; tPos[o + 2] = az;
      tPos[o + 3] = bx; tPos[o + 4] = by; tPos[o + 5] = bz;
      tPos[o + 6] = cx; tPos[o + 7] = cy; tPos[o + 8] = cz;
      tPos[o + 9] = bx; tPos[o + 10] = by; tPos[o + 11] = bz;
      tPos[o + 12] = dx; tPos[o + 13] = dy; tPos[o + 14] = dz;
      tPos[o + 15] = cx; tPos[o + 16] = cy; tPos[o + 17] = cz;
      const c = n * 24;
      for (let v = 0; v < 6; v++) {
        const al = v === 0 || v === 1 || v === 3 ? a : b;
        tCol[c + v * 4] = 0.56; tCol[c + v * 4 + 1] = 0.68; tCol[c + v * 4 + 2] = 0.9; tCol[c + v * 4 + 3] = al;
      }
      n++;
    }
    trail.geometry.setDrawRange(0, n * 6);
    trail.visible = n > 0;
    if (n > 0) {
      trail.geometry.attributes.position.needsUpdate = true;
      trail.geometry.attributes.color.needsUpdate = true;
    }
    while (tPts.length && tPts[0].t > TRAIL_LIFE) tPts.shift();
  }

  // ----------------------------------------------------------------- popups
  F.popup = function (text, x, y, z, type) {
    if (pops.length > 9) { pops[0].el.remove(); pops.shift(); }
    const el = document.createElement('div');
    el.className = 'pop pop-' + (type || 'crash');
    el.textContent = text;
    el.style.setProperty('--rot', ((rnd() - 0.5) * 24).toFixed(1) + 'deg');
    popLayer.appendChild(el);
    pops.push({ el, x, y, z, t: 0, dur: type === 'crash' || type === 'snow' ? 1.0 : 0.85, world: true, jx: (rnd() - 0.5) * 30 });
  };
  F.center = function (text, type) {
    const el = document.createElement('div');
    el.className = 'pop pop-' + (type || 'bonus') + ' pop-center';
    el.textContent = text;
    el.style.setProperty('--rot', '-4deg');
    popLayer.appendChild(el);
    pops.push({ el, x: 0, y: 0, z: 0, t: 0, dur: 1.5, world: false, jx: 0 });
  };
  function easeOutBack(t) {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  function updatePops(rdt) {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i];
      p.t += rdt;
      const k = p.t / p.dur;
      if (k >= 1) { p.el.remove(); pops.splice(i, 1); continue; }
      let sx, sy;
      if (p.world) {
        _v.set(p.x, p.y, p.z).project(camera);
        if (_v.z > 1 || _v.z < -1) { p.el.style.opacity = '0'; continue; }
        sx = (_v.x * 0.5 + 0.5) * w; sy = (-_v.y * 0.5 + 0.5) * h;
      } else { sx = w / 2; sy = h * 0.36; }
      const sc = k < 0.16 ? 0.3 + 0.7 * easeOutBack(k / 0.16) : 1.12 - 0.12 * Math.min(1, (k - 0.16) / 0.25);
      const op = k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1;
      p.el.style.transform = 'translate(-50%,-50%) translate(' + (sx + p.jx).toFixed(1) + 'px,' + (sy - k * 44).toFixed(1) +
        'px) rotate(var(--rot)) scale(' + sc.toFixed(3) + ')';
      p.el.style.opacity = op.toFixed(2);
    }
  }

  // -------------------------------------------------------- shake and flash
  F.shake = function (a) { trauma = Math.min(1, trauma + a); };
  F.shakeNow = function () { return trauma * trauma; };
  F.flash = function (color, alpha, dur) {
    if (!flashEl) return;
    flashEl.style.transition = 'none';
    flashEl.style.background = color;
    flashEl.style.opacity = String(alpha);
    void flashEl.offsetWidth;
    flashEl.style.transition = 'opacity ' + dur + 's ease-out';
    flashEl.style.opacity = '0';
  };
  F.starsOn = function (x, y, z) { starGroup.visible = true; starGroup.position.set(x, y, z); };
  F.starsOff = function () { starGroup.visible = false; };

  F.reset = function () {
    pLife.fill(0); pSize.fill(0);
    tPts.length = 0;
    trauma = 0;
    for (const p of pops) p.el.remove();
    pops.length = 0;
    starGroup.visible = false;
  };

  F.update = function (dt, rdt, speed) {
    time += dt;
    // particles
    let any = false;
    for (let i = 0; i < MAXP; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      if (pLife[i] <= 0) { pSize[i] = 0; pCol[i * 4 + 3] = 0; continue; }
      any = true;
      const k = i * 3;
      const dr = Math.max(0, 1 - pDrag[i] * dt);
      pVel[k] *= dr; pVel[k + 1] = pVel[k + 1] * dr - pGrav[i] * dt; pVel[k + 2] *= dr;
      pPos[k] += pVel[k] * dt; pPos[k + 1] += pVel[k + 1] * dt; pPos[k + 2] += pVel[k + 2] * dt;
      const t = 1 - pLife[i] / pMax[i];
      pSize[i] = pS0[i] * (1 + pGrow[i] * t);
      pCol[i * 4 + 3] = pA0[i] * (1 - t * t);
    }
    pts.visible = any;
    if (any) {
      const a = pts.geometry.attributes;
      a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
    }
    // snowfall: a box of flakes that wraps around the camera
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, R = 28;
    for (let i = 0; i < FLAKES; i++) {
      const k = i * 3, s = fSeed[i];
      let x = fPos[k] + (0.5 + s * 1.1) * dt, y = fPos[k + 1] - (1.1 + s * 1.5) * dt, z = fPos[k + 2] + Math.sin(time * 0.7 + s * 40) * 0.4 * dt;
      if (x - cx > R) x -= 2 * R; else if (x - cx < -R) x += 2 * R;
      if (y - cy > R) y -= 2 * R; else if (y - cy < -R) y += 2 * R;
      if (z - cz > R) z -= 2 * R; else if (z - cz < -R) z += 2 * R;
      fPos[k] = x; fPos[k + 1] = y; fPos[k + 2] = z;
    }
    flakes.geometry.attributes.position.needsUpdate = true;
    // speed lines
    const op = G.smoothstep(24, 44, speed) * 0.5;
    linesMat.opacity = op;
    lines.visible = op > 0.01;
    if (lines.visible) {
      const len = speed * 0.05, th = Math.tan(camera.fov * Math.PI / 360), asp = camera.aspect;
      for (let i = 0; i < LINES; i++) {
        const k = i * 4;
        let z = lSeed[k + 2] + speed * lSeed[k + 3] * dt;
        if (z > -0.8) { z = -55 - rnd() * 25; lSeed[k] = rnd() * 6.2832; lSeed[k + 1] = 0.4 + rnd() * 0.8; }
        lSeed[k + 2] = z;
        const a = lSeed[k], r = lSeed[k + 1] * th;
        const ux = Math.cos(a) * r * asp, uy = Math.sin(a) * r, z2 = z - len, o = i * 6;
        lPos[o] = ux * -z; lPos[o + 1] = uy * -z; lPos[o + 2] = z;
        lPos[o + 3] = ux * -z2; lPos[o + 4] = uy * -z2; lPos[o + 5] = z2;
      }
      lines.geometry.attributes.position.needsUpdate = true;
    }
    updateTrail(dt);
    updatePops(rdt);
    trauma = Math.max(0, trauma - rdt * 1.7);
    if (starGroup.visible) {
      for (let i = 0; i < stars.length; i++) {
        const a = time * 4.4 + i * Math.PI / 2;
        stars[i].position.set(Math.cos(a) * 0.44, 0.07 * Math.sin(time * 3 + i * 1.7), Math.sin(a) * 0.44);
      }
    }
    const hpx = renderer.domElement.height;
    pMat.uniforms.uScale.value = hpx * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  };
})();
