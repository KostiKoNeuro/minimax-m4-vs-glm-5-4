/* TUBE RUSH — terrain: analytic height field, ramps, chunk meshes, forest, signs. */
(function () {
  'use strict';
  const G = window.G, C = G.cfg;
  const T = G.terrain = {};

  // ------------------------------------------------------------ height field
  let P = [0, 0, 0, 0, 0, 0, 0, 0];
  T.setSeed = function (seed) {
    const r = G.rng(seed ^ 0x51ED270B);
    P = [];
    for (let i = 0; i < 8; i++) P.push(r() * 6.2832);
    // start the run on a straight-ish stretch
    P[0] = -0.35; P[1] = 1.2;
  };
  // lateral position of the middle of the run at distance s
  T.center = function (s) {
    return 8.5 * Math.sin(s * 0.0093 + P[0]) + 3.5 * Math.sin(s * 0.0221 + P[1]);
  };
  T.dCenter = function (s) {
    return 8.5 * 0.0093 * Math.cos(s * 0.0093 + P[0]) + 3.5 * 0.0221 * Math.cos(s * 0.0221 + P[1]);
  };
  // base terrain (no ramps): height and partial derivatives d/dx, d/ds
  T.base = function (x, s, o) {
    const cx = T.center(s), dcx = T.dCenter(s);
    const dx = x - cx, u = dx < 0 ? -dx : dx;
    const a1 = s * 0.058 + P[2], a2 = s * 0.127 + P[3];
    let h = -C.SLOPE * s + 0.8 * Math.sin(a1) + 0.3 * Math.sin(a2);
    let hs = -C.SLOPE + 0.8 * 0.058 * Math.cos(a1) + 0.3 * 0.127 * Math.cos(a2);
    let hx = 0;
    // small moguls so the snow is not a perfect plane
    const b1 = x * 0.83 + s * 0.37 + P[4], b2 = s * 0.21 - x * 0.19 + P[5];
    const s1 = Math.sin(b1), c1 = Math.cos(b1), s2 = Math.sin(b2), c2 = Math.cos(b2);
    h += 0.06 * s1 * s2;
    hx += 0.06 * (0.83 * c1 * s2 - 0.19 * s1 * c2);
    hs += 0.06 * (0.37 * c1 * s2 + 0.21 * s1 * c2);
    if (u > C.HALF_W) {
      const d = u - C.HALF_W;
      const t = d < C.BANK_W ? d / C.BANK_W : 1;
      const sm = t * t * (3 - 2 * t);
      const dsm = d < C.BANK_W ? 6 * t * (1 - t) / C.BANK_W : 0;
      const sg = dx < 0 ? -1 : 1;
      const far = d > C.BANK_W ? d - C.BANK_W : 0;
      const k = d < 14 ? d / 14 : 1;
      const nb = k * k * (3 - 2 * k);
      const dnb = d < 14 ? 6 * k * (1 - k) / 14 : 0;
      const n1 = x * 0.045 + s * 0.031 + P[6], n2 = x * 0.11 - s * 0.083 + P[7];
      const n = 1.5 * Math.sin(n1) + 0.8 * Math.sin(n2);
      h += C.BANK_H * sm + 0.2 * far + n * nb;
      const dhdu = C.BANK_H * dsm + (far > 0 ? 0.2 : 0) + n * dnb;
      hx += sg * dhdu;
      hs += -dcx * dhdu + nb * (1.5 * 0.031 * Math.cos(n1) - 0.8 * 0.083 * Math.cos(n2));
    }
    o.h = h; o.hx = hx; o.hs = hs;
    return o;
  };

  // ramps are wedge-shaped kickers that are part of the height field
  T.ramps = [];
  T.sample = function (x, z, o) {
    const s = -z;
    T.base(x, s, o);
    const ramps = T.ramps;
    for (let i = 0; i < ramps.length; i++) {
      const r = ramps[i];
      const l = s - r.s0;
      if (l < 0 || l > r.L) continue;
      const dx = x - r.x0, ax = dx < 0 ? -dx : dx;
      if (ax >= r.w) continue;
      const t = l / r.L;
      let f = 1, fl = 0;
      const e0 = r.w * 0.72;
      if (ax > e0) {
        const tt = (ax - e0) / (r.w - e0);
        f = 1 - tt * tt * (3 - 2 * tt);
        fl = -(6 * tt * (1 - tt) / (r.w - e0)) * (dx < 0 ? -1 : 1);
      }
      const prof = r.H * Math.pow(t, r.p);
      o.h += prof * f;
      o.hx += prof * fl;
      o.hs += r.H * r.p * Math.pow(t, r.p - 1) / r.L * f;
    }
    return o;
  };
  const _h = { h: 0, hx: 0, hs: 0 };
  T.height = function (x, z) { return T.sample(x, z, _h).h; };
  // unit normal of the ground
  T.normal = function (x, z, out) {
    T.sample(x, z, _h);
    const inv = 1 / Math.sqrt(1 + _h.hx * _h.hx + _h.hs * _h.hs);
    out.x = -_h.hx * inv; out.y = inv; out.z = _h.hs * inv;
    return out;
  };
  T.setSeed(1);

  // ---------------------------------------------------------------- textures
  function snowTexture() {
    return G.canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#f7faff';
      g.fillRect(0, 0, w, h);
      const r = G.rng(4242);
      for (let i = 0; i < 300; i++) {
        const x = r() * w, y = r() * h, rad = 8 + r() * 28;
        const grd = g.createRadialGradient(x, y, 0, x, y, rad);
        grd.addColorStop(0, r() < 0.55 ? 'rgba(190,210,240,0.22)' : 'rgba(255,255,255,0.55)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        for (let dx = -w; dx <= w; dx += w) {
          for (let dy = -h; dy <= h; dy += h) {
            g.beginPath(); g.arc(x + dx, y + dy, rad, 0, 6.2832); g.fill();
          }
        }
      }
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = 'rgba(' + ((195 + r() * 45) | 0) + ',' + ((212 + r() * 30) | 0) + ',246,0.28)';
        g.fillRect(r() * w, r() * h, 1.6, 1.6);
      }
    }, { repeat: [1, 1] });
  }

  // -------------------------------------------------------- geometry helpers
  // merge indexed geometries into one vertex-coloured geometry
  G.mergeParts = function (parts) {
    let vCount = 0, iCount = 0;
    for (const p of parts) {
      vCount += p.geo.attributes.position.count;
      iCount += p.geo.index.count;
    }
    const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), col = new Float32Array(vCount * 3);
    const idx = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
    let vo = 0, io = 0;
    for (const p of parts) {
      const g = p.geo;
      if (p.matrix) g.applyMatrix4(p.matrix);
      const gp = g.attributes.position.array, gn = g.attributes.normal.array;
      pos.set(gp, vo * 3); nor.set(gn, vo * 3);
      const n = g.attributes.position.count;
      const c0 = p.color, c1 = p.color2 || p.color;
      for (let i = 0; i < n; i++) {
        let t = 0;
        if (p.y0 !== undefined) t = G.clamp((gp[i * 3 + 1] - p.y0) / (p.y1 - p.y0), 0, 1);
        col[(vo + i) * 3] = c0.r + (c1.r - c0.r) * t;
        col[(vo + i) * 3 + 1] = c0.g + (c1.g - c0.g) * t;
        col[(vo + i) * 3 + 2] = c0.b + (c1.b - c0.b) * t;
      }
      const gi = g.index.array;
      for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
      vo += n; io += gi.length;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  };
  const TR = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

  // low-poly fir with snow on every tier
  function makeTreeGeo(variant) {
    const parts = [];
    const green = new THREE.Color(0x2a8a55), dark = new THREE.Color(0x13553c), snow = new THREE.Color(0xf4f8ff), bark = new THREE.Color(0x5d3d26);
    parts.push({ geo: new THREE.CylinderGeometry(0.17, 0.25, 1.3, 6), matrix: TR(0, 0.65, 0), color: bark });
    const tiers = variant === 0
      ? [[1.45, 2.3, 1.15], [1.15, 2.0, 2.45], [0.85, 1.75, 3.6], [0.52, 1.35, 4.65]]
      : [[1.75, 2.0, 0.95], [1.32, 1.8, 2.1], [0.92, 1.6, 3.2], [0.5, 1.2, 4.2]];
    for (const [r, h, y] of tiers) {
      parts.push({ geo: new THREE.ConeGeometry(r, h, 8), matrix: TR(0, y + h / 2, 0), color: dark, color2: green, y0: y, y1: y + h });
      parts.push({ geo: new THREE.ConeGeometry(r * 0.68, h * 0.62, 8), matrix: TR(0, y + h - h * 0.31 + 0.05, 0), color: snow });
    }
    return G.mergeParts(parts);
  }
  T.treeHeight = 6.0; // unit tree

  function makePoleGeo() {
    const orange = new THREE.Color(0xff6a1a), black = new THREE.Color(0x1b1b22);
    const g = new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6, 3);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = g.attributes.position.getY(i) + 0.85;
      const band = (y > 1.25 && y < 1.45) || y < 0.3;
      const c = band ? black : orange;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.translate(0, 0.85, 0);
    return g;
  }

  // ------------------------------------------------------------------ chunks
  const COLS = [];
  for (let i = 0; i <= 14; i++) COLS.push(i * 1.25);
  COLS.push(19.6, 22.4, 26, 30.5, 36, 43, 52, 63, 77, 94, 115, 141, 172, 210, 256, 310);
  const FULL = [];
  for (let i = COLS.length - 1; i > 0; i--) FULL.push(-COLS[i]);
  for (let i = 0; i < COLS.length; i++) FULL.push(COLS[i]);
  const NCOL = FULL.length, ROWS = Math.round(C.CHUNK / C.CHUNK_STEP) + 1;
  const TREE_CAP = 104, POLE_CAP = 8;

  const W = G.world = {
    chunks: new Map(), free: [], seed: 1, group: null,
    onChunkCreated: null, onChunkRemoved: null,
    signTex: new Map(),
  };
  const o = { h: 0, hx: 0, hs: 0 };

  W.init = function (scene) {
    W.group = new THREE.Group();
    scene.add(W.group);
    W.snowTex = snowTexture();
    W.snowMat = G.mat.lambert(0xeef3fb, { map: W.snowTex, vertexColors: true });
    W.treeMat = G.mat.lambert(0xffffff, { vertexColors: true, flatShading: true });
    W.treeGeo = [makeTreeGeo(0), makeTreeGeo(1)];
    W.poleGeo = makePoleGeo();
    W.poleMat = G.mat.lambert(0xffffff, { vertexColors: true });
    W.signGeo = new THREE.BoxGeometry(2.6, 1.3, 0.14);
    W.signPostGeo = new THREE.CylinderGeometry(0.09, 0.11, 2.2, 6);
    W.signPostMat = G.mat.lambert(0x6b4a2e);
    W.signSideMat = G.mat.lambert(0x23324f);
  };

  function makeChunk() {
    const geo = new THREE.BufferGeometry();
    const nv = NCOL * ROWS;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
    const idx = new Uint16Array((NCOL - 1) * (ROWS - 1) * 6);
    let k = 0;
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < NCOL - 1; c++) {
        const a = r * NCOL + c, b = a + 1, d = a + NCOL, e = d + 1;
        idx[k++] = a; idx[k++] = b; idx[k++] = d;
        idx[k++] = b; idx[k++] = e; idx[k++] = d;
      }
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, W.snowMat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const trees = [0, 1].map((v) => {
      const im = new THREE.InstancedMesh(W.treeGeo[v], W.treeMat, TREE_CAP);
      im.castShadow = true; im.receiveShadow = true;
      im.customDepthMaterial = G.depthMat;
      im.frustumCulled = false;
      return im;
    });
    const poles = new THREE.InstancedMesh(W.poleGeo, W.poleMat, POLE_CAP);
    poles.castShadow = true;
    poles.customDepthMaterial = G.depthMat;
    poles.frustumCulled = false;
    const group = new THREE.Group();
    group.add(mesh, trees[0], trees[1], poles);
    return { geo, mesh, trees, poles, group, signs: [], index: null, extras: [], data: null };
  }

  function signTexture(dist) {
    let t = W.signTex.get(dist);
    if (t) return t;
    t = G.canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#ffcf2e';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#1c2740'; g.lineWidth = 10;
      g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = '#1c2740';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '76px "Lilita One", "Arial Black", sans-serif';
      g.fillText(String(dist), w / 2, h / 2 + 4);
    });
    W.signTex.set(dist, t);
    return t;
  }

  function fillChunk(ch, index) {
    ch.index = index;
    const pos = ch.geo.attributes.position.array, nor = ch.geo.attributes.normal.array;
    const col = ch.geo.attributes.color.array, uv = ch.geo.attributes.uv.array;
    const s0 = index * C.CHUNK;
    let k = 0, ku = 0;
    for (let r = 0; r < ROWS; r++) {
      const s = s0 + r * C.CHUNK_STEP;
      const cx = T.center(s);
      for (let c = 0; c < NCOL; c++) {
        const off = FULL[c];
        const x = cx + off;
        T.base(x, s, o);
        pos[k] = x; pos[k + 1] = o.h; pos[k + 2] = -s;
        const inv = 1 / Math.sqrt(1 + o.hx * o.hx + o.hs * o.hs);
        nor[k] = -o.hx * inv; nor[k + 1] = inv; nor[k + 2] = o.hs * inv;
        const u = off < 0 ? -off : off;
        let t;
        if (u <= C.HALF_W) t = 0;
        else if (u < C.HALF_W + C.BANK_W) t = (u - C.HALF_W) / C.BANK_W * 0.55;
        else t = 0.55 + Math.min(0.45, (u - C.HALF_W - C.BANK_W) / 70 * 0.45);
        const nz = 0.5 + 0.5 * Math.sin(x * 0.05 + s * 0.043) * Math.sin(x * 0.021 - s * 0.017);
        col[k] = 1 - 0.11 * t - 0.05 * t * nz;
        col[k + 1] = 1 - 0.05 * t - 0.03 * t * nz;
        col[k + 2] = 1;
        uv[ku] = x * 0.11; uv[ku + 1] = s * 0.11;
        k += 3; ku += 2;
      }
    }
    ch.geo.attributes.position.needsUpdate = true;
    ch.geo.attributes.normal.needsUpdate = true;
    ch.geo.attributes.color.needsUpdate = true;
    ch.geo.attributes.uv.needsUpdate = true;

    // forest on both flanks
    const rnd = G.rng(G.hash(W.seed, index * 7 + 3));
    const m = G.tmp.m1, q = G.tmp.q1, p = G.tmp.v1, sc = G.tmp.v2;
    const counts = [0, 0];
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 46; i++) {
        const s = s0 + rnd() * C.CHUNK;
        const d = 3.2 + Math.pow(rnd(), 1.8) * 105;
        const x = T.center(s) + side * (C.HALF_W + d);
        T.base(x, s, o);
        const v = rnd() < 0.6 ? 0 : 1;
        if (counts[v] >= TREE_CAP) continue;
        const sxy = 0.72 + rnd() * 0.9;
        p.set(x, o.h - 0.12, -s);
        q.setFromAxisAngle(G.UP, rnd() * 6.2832);
        sc.set(sxy, sxy * (0.9 + rnd() * 0.3), sxy);
        m.compose(p, q, sc);
        ch.trees[v].setMatrixAt(counts[v]++, m);
      }
    }
    for (let v = 0; v < 2; v++) {
      ch.trees[v].count = counts[v];
      ch.trees[v].instanceMatrix.needsUpdate = true;
    }
    // edge marker poles
    let np = 0;
    for (let i = 0; i < 3; i++) {
      const s = s0 + 8 + i * 16;
      for (let side = -1; side <= 1; side += 2) {
        const x = T.center(s) + side * (C.HALF_W + 0.7);
        T.base(x, s, o);
        p.set(x, o.h - 0.05, -s);
        q.identity();
        sc.set(1, 1, 1);
        m.compose(p, q, sc);
        ch.poles.setMatrixAt(np++, m);
      }
    }
    ch.poles.count = np;
    ch.poles.instanceMatrix.needsUpdate = true;

    // distance signs every 100 m
    for (let i = 0; i < ch.signs.length; i++) ch.group.remove(ch.signs[i]);
    ch.signs.length = 0;
    const first = Math.ceil(s0 / 100) * 100;
    for (let dist = first; dist < s0 + C.CHUNK; dist += 100) {
      if (dist <= 0) continue;
      const s = dist + 1.5;
      const x = T.center(s) - (C.HALF_W + 2.6);
      T.base(x, s, o);
      const g = new THREE.Group();
      const post = G.shadow(new THREE.Mesh(W.signPostGeo, W.signPostMat), true, false);
      post.position.y = 1.1;
      const face = G.mat.lambert(0xffffff, { map: signTexture(dist) });
      const board = G.shadow(new THREE.Mesh(W.signGeo, [W.signSideMat, W.signSideMat, W.signSideMat, W.signSideMat, face, W.signSideMat]), true, false);
      board.position.y = 2.5;
      board.rotation.x = -0.22;
      g.add(post, board);
      g.position.set(x, o.h, -s);
      g.rotation.y = 0.25;
      ch.group.add(g);
      ch.signs.push(g);
    }
  }

  W.reset = function (seed) {
    W.seed = seed >>> 0;
    T.setSeed(W.seed);
    T.ramps.length = 0;
    W.chunks.forEach((ch) => removeChunk(ch));
    W.chunks.clear();
  };
  function removeChunk(ch) {
    if (W.onChunkRemoved) W.onChunkRemoved(ch);
    for (let i = 0; i < ch.signs.length; i++) {
      const g = ch.signs[i];
      g.children[1].material[4].dispose();
    }
    ch.signs.length = 0;
    W.group.remove(ch.group);
    ch.index = null;
    W.free.push(ch);
  }
  W.update = function (focusS) {
    const i0 = Math.floor((focusS - C.VIEW_BEHIND) / C.CHUNK);
    const i1 = Math.floor((focusS + C.VIEW_AHEAD) / C.CHUNK);
    W.chunks.forEach((ch, i) => { if (i < i0 || i > i1) { removeChunk(ch); W.chunks.delete(i); } });
    for (let i = i0; i <= i1; i++) {
      if (W.chunks.has(i)) continue;
      const ch = W.free.pop() || makeChunk();
      fillChunk(ch, i);
      W.chunks.set(i, ch);
      W.group.add(ch.group);
      if (W.onChunkCreated) W.onChunkCreated(ch);
    }
  };
})();
