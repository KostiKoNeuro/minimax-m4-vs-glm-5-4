// Port Sable: ground, roads, markings, every city block, street furniture, parking spots.
import * as THREE from 'three';
import * as A from './assets.js';
import {
  PITCH, ROAD_HALF, WALK, CURB, PARK, NI, NJ, roadX, roadZ, CANAL_I, CANAL_X0, CANAL_X1, BRIDGE_J, DRAWBRIDGE_J,
  HUMP_HALF, DOCK_X, BEACH_Z0, FERRY, districtOf, isSpecial, WORLD_SEED,
} from './config.js';
import { mulberry32, pick, TAU } from './util.js';
import { SURF } from './world.js';
import { signMaterial } from './materials.js';

const WHITE = 0xffffff, KERB = 0xd6d8df;
const _M = new THREE.Matrix4(), _V = new THREE.Vector3(), _tint = new THREE.Color();

export function dims(kit, name, s = A.KIT_SCALE[kit]) {
  const m = A.model(kit + '/' + name);
  return { w: (m.bbox.max[0] - m.bbox.min[0]) * s, h: (m.bbox.max[1] - m.bbox.min[1]) * s, d: (m.bbox.max[2] - m.bbox.min[2]) * s, m, s };
}

/** Places a baked model so that its bounding-box centre sits at (cx, cz).  o.collide: true | 'circle'. */
export function putModel(B, world, kit, name, cx, cz, yaw = 0, o = {}) {
  const m = A.model(kit + '/' + name);
  const s = o.scale ?? A.KIT_SCALE[kit];
  const bcx = ((m.bbox.min[0] + m.bbox.max[0]) / 2) * s, bcz = ((m.bbox.min[2] + m.bbox.max[2]) / 2) * s;
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  const y = o.y ?? CURB;
  _M.makeRotationY(yaw);
  _M.scale(_V.set(s, s, s));
  _M.setPosition(cx - (bcx * c + bcz * sn), y, cz - (-bcx * sn + bcz * c));
  B.addModel(kit, m.geometry, _M, o.seed ?? 0, o.tint || null);
  const hw = ((m.bbox.max[0] - m.bbox.min[0]) * s) / 2, hd = ((m.bbox.max[2] - m.bbox.min[2]) * s) / 2;
  const flat = Math.abs(c) > 0.7071;
  const hx = flat ? hw : hd, hz = flat ? hd : hw;
  const top = m.bbox.max[1] * s + y;
  let col = null;
  if (o.collide === 'circle') col = world.addCircle(cx, cz, o.r ?? Math.min(hx, hz), top);
  else if (o.collide) col = world.addBox(cx - hx, cz - hz, cx + hx, cz + hz, top);
  return { x: cx, z: cz, hx, hz, top, col };
}

export function makeSign(def) {
  const hpx = Math.max(64, Math.min(256, Math.round((512 * def.h) / def.w)));
  const mat = signMaterial((ctx, w, h) => {
    ctx.fillStyle = def.bg || '#1c2b4a';
    ctx.fillRect(0, 0, w, h);
    if (def.border !== false) {
      ctx.strokeStyle = def.fg || '#fff';
      ctx.lineWidth = h * 0.05;
      ctx.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
    }
    ctx.fillStyle = def.fg || '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = h * (def.sub ? 0.54 : 0.72);
    const font = (px) => `900 ${px}px Impact, "Arial Black", "Franklin Gothic Heavy", sans-serif`;
    ctx.font = font(size);
    while (ctx.measureText(def.text).width > w * 0.9 && size > 8) { size *= 0.94; ctx.font = font(size); }
    ctx.fillText(def.text, w / 2, def.sub ? h * 0.42 : h * 0.55);
    if (def.sub) {
      ctx.font = `700 ${Math.round(h * 0.17)}px Arial, sans-serif`;
      ctx.fillText(def.sub, w / 2, h * 0.8);
    }
  }, 512, hpx, def.glow ?? 0.6);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.h), mat);
  mesh.position.set(def.x, def.y, def.z);
  mesh.rotation.y = def.yaw || 0;
  mesh.name = 'sign';
  return mesh;
}

const TREES = ['tree_default', 'tree_oak', 'tree_fat', 'tree_tall', 'tree_simple', 'tree_thin', 'tree_cone', 'tree_small', 'tree_blocks'];
const FALL = ['tree_default_fall', 'tree_oak_fall', 'tree_fat_fall', 'tree_tall_fall', 'tree_simple_fall'];
const PINES = ['tree_pineTallA', 'tree_pineSmallA', 'tree_pineDefaultA', 'tree_cone', 'tree_tall'];
const PALMS = ['tree_palm', 'tree_palmBend', 'tree_palmShort', 'tree_palmTall'];

export function tree(B, world, x, z, o = {}) {
  const rng = o.rng || Math.random;
  const name = o.name || pick(rng, o.palms ? PALMS : o.pines ? PINES : o.fall ? FALL : TREES);
  const s = (o.scale ?? (o.palms ? 4.2 : 5.4)) * (0.85 + rng() * 0.35);
  return putModel(B, world, 'nature', name, x, z, rng() * TAU, { scale: s, y: o.y ?? CURB, collide: o.collide === false ? null : 'circle', r: o.palms ? 0.32 : 0.42 });
}

const HOUSES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u'].map((c) => ['suburban', 'building-type-' + c]);
const SMALL = ['a', 'b', 'c', 'd', 'f', 'g', 'h'].map((c) => ['commercial', 'building-' + c]);
const MED = ['e', 'i', 'j', 'k', 'l', 'm'].map((c) => ['commercial', 'building-' + c]);
const EDGE = [...MED, ...['a', 'b', 'c', 'd', 'e'].map((c) => ['commercial', 'building-skyscraper-' + c])];
const TALL = ['a', 'b', 'c', 'e'].map((c) => ['commercial', 'building-skyscraper-' + c]);
const TALL_CORE = ['b', 'c', 'd', 'e'].map((c) => ['commercial', 'building-skyscraper-' + c]);
const HOTELS = ['e', 'i', 'j', 'k', 'l'].map((c) => ['commercial', 'building-' + c]);
const OLD = [...SMALL, ...SMALL, ['suburban', 'building-type-k'], ['suburban', 'building-type-l'], ['suburban', 'building-type-r'], ['suburban', 'building-type-q'], ['suburban', 'building-type-h']];
const MIXED = [...SMALL, ['suburban', 'building-type-h'], ['suburban', 'building-type-g'], ['suburban', 'building-type-p'], ['suburban', 'building-type-i'], ['suburban', 'building-type-k']];
const BIG_FACTORY = ['a', 'b', 'c', 'l', 'q', 'r'].map((c) => 'building-' + c);
const MID_FACTORY = ['d', 'e', 'g', 'm', 't', 'p', 's', 'h', 'i', 'j', 'k', 'o'].map((c) => 'building-' + c);

// ------------------------------------------------------------------ ground
export function buildGround(world, B) {
  const xW = roadX(0) - ROAD_HALF, xE = roadX(NI - 1) + ROAD_HALF, zN = roadZ(0) - ROAD_HALF, zS = roadZ(NJ - 1) + ROAD_HALF;
  B.flat('asphalt', xW, zN, CANAL_X0, zS, 0, WHITE);
  B.flat('asphalt', CANAL_X1, zN, xE, zS, 0, WHITE);
  for (let r = 0; r < NJ - 1; r++) {
    for (let c = 0; c < NI - 1; c++) {
      const [x0, z0, x1, z1] = world.blockOuter(c, r);
      B.flat('walk', x0, z0, x1, z0 + WALK, CURB, WHITE, 0.25);
      B.flat('walk', x0, z1 - WALK, x1, z1, CURB, WHITE, 0.25);
      B.flat('walk', x0, z0 + WALK, x0 + WALK, z1 - WALK, CURB, WHITE, 0.25);
      B.flat('walk', x1 - WALK, z0 + WALK, x1, z1 - WALK, CURB, WHITE, 0.25);
      B.wall('walk', x1, z0, x0, z0, 0, CURB, KERB, 0.25);
      B.wall('walk', x0, z1, x1, z1, 0, CURB, KERB, 0.25);
      B.wall('walk', x0, z0, x0, z1, 0, CURB, KERB, 0.25);
      B.wall('walk', x1, z1, x1, z0, 0, CURB, KERB, 0.25);
    }
  }
}

function buildMarkings(world, B) {
  const Y = 0.03, W = 0xffffff;
  const rect = (x0, z0, x1, z1, col = W) => B.flat('paint', Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), Y, col, 0);
  const zebraX = (x, z) => { for (let k = 0; k < 10; k++) { const zc = z - 5.2 + k * 1.15; rect(x + 6.7, zc - 0.28, x + 9.1, zc + 0.28); } };
  const zebraZ = (x, z) => { for (let k = 0; k < 10; k++) { const xc = x - 5.2 + k * 1.15; rect(xc - 0.28, z + 6.7, xc + 0.28, z + 9.1); } };
  for (const n of world.nodes) {
    const { x, z } = n;
    const E = !!world.nodeAt(n.i + 1, n.j), Wd = !!world.nodeAt(n.i - 1, n.j), S = !!world.nodeAt(n.i, n.j + 1), N = !!world.nodeAt(n.i, n.j - 1);
    const deadE = E && n.i === 6, deadW = Wd && n.i === 8;
    if (E && !deadE) { zebraX(x, z); rect(x + 9.8, z - 3.5, x + 10.2, z - 0.3); }
    if (Wd && !deadW) { zebraX(x - 15.8, z); rect(x - 10.2, z + 0.3, x - 9.8, z + 3.5); }
    if (S) { zebraZ(x, z); rect(x - 3.5, z + 9.8, x - 0.3, z + 10.2); }
    if (N) { zebraZ(x, z - 15.8); rect(x + 0.3, z - 10.2, x + 3.5, z - 9.8); }
    // east segment
    if (E) {
      const a = x + 11, b = deadE ? (n.j % 2 === 1 ? CANAL_X0 - 10 : 200 - HUMP_HALF - 1) : x + PITCH - 11;
      const c = deadE ? b : 200 + HUMP_HALF + 1, d = x + PITCH - 11;
      for (let t = a; t + 3 < b; t += 7.5) rect(t, z - 0.08, t + 3, z + 0.08);
      rect(a, z - 3.56, b, z - 3.44); rect(a, z + 3.44, b, z + 3.56);
      if (!deadE) {
        for (let t = c; t + 3 < d; t += 7.5) rect(t, z - 0.08, t + 3, z + 0.08);
        rect(c, z - 3.56, d, z - 3.44); rect(c, z + 3.44, d, z + 3.56);
      }
    }
    if (S) {
      const a = z + 11, b = z + PITCH - 11;
      for (let t = a; t + 3 < b; t += 7.5) rect(x - 0.08, t, x + 0.08, t + 3);
      rect(x - 3.56, a, x - 3.44, b); rect(x + 3.44, a, x + 3.56, b);
    }
  }
}

// ------------------------------------------------------------------ block helpers
function packRow(ctx, side, pool, o = {}) {
  const { B, world, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const edge = side < 0 ? z0 : z1;
  const front = o.front ?? 0.6;
  const depth = o.depth ?? 14;
  let x = x0 + 0.5 + (o.lead ?? 0);
  let n = 0;
  while (x < x1 - 6 && n < (o.max ?? 9)) {
    const room = x1 - 0.5 - x;
    const cand = pool.filter((p) => { const d = dims(p[0], p[1]); return d.w <= room && d.d <= depth - front; });
    if (!cand.length) break;
    const [kit, name] = pick(rng, cand);
    const d = dims(kit, name);
    const cx = x + d.w / 2;
    const cz = side < 0 ? edge + front + d.d / 2 : edge - front - d.d / 2;
    putModel(B, world, kit, name, cx, cz, side < 0 ? Math.PI : 0, { seed: rng(), collide: true });
    if (o.onHouse && kit === 'suburban') o.onHouse(cx, d, edge, side);
    x += d.w + (o.gap ?? 0.6) + rng() * (o.jitter ?? 0.5);
    n++;
  }
  return n;
}

function packEdge(ctx, side, pool, zn, zs) {
  const { B, world, rng } = ctx;
  const [x0, , x1] = ctx.lot;
  let z = zn + 0.3;
  let n = 0;
  while (z < zs - 8 && n < 2) {
    const room = zs - 0.3 - z;
    const cand = pool.filter((p) => { const d = dims(p[0], p[1]); return d.w <= room && d.d <= 16.6; });
    if (!cand.length) break;
    const [kit, name] = pick(rng, cand);
    const d = dims(kit, name);
    const cx = side < 0 ? x0 + 0.6 + d.d / 2 : x1 - 0.6 - d.d / 2;
    putModel(B, world, kit, name, cx, z + d.w / 2, side < 0 ? -Math.PI / 2 : Math.PI / 2, { seed: rng(), collide: true });
    z += d.w + 0.6 + rng() * 0.8;
    n++;
  }
}

function gardens(ctx, band, n, o = {}) {
  const { B, world, rng, P } = ctx;
  const [x0, , x1] = ctx.lot;
  const placed = [];
  for (let i = 0, tries = 0; i < n && tries < n * 8; tries++) {
    const x = x0 + 3 + rng() * (x1 - x0 - 6), z = band[0] + rng() * (band[1] - band[0]);
    if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 5.5)) continue;
    placed.push([x, z]);
    i++;
    tree(B, world, x, z, { rng, ...o });
  }
  for (let i = 0; i < n; i++) {
    P.add(rng() < 0.5 ? 'bush' : 'bush2', x0 + 2 + rng() * (x1 - x0 - 4), band[0] + rng() * (band[1] - band[0]), rng() * TAU);
  }
}

function fenceLine(ctx, ax, az, bx, bz, type = 'fence') {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 1) return;
  const n = Math.max(1, Math.round(len / 5.2));
  const yaw = Math.atan2(-(bz - az), bx - ax);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    ctx.P.add(type, ax + (bx - ax) * t, az + (bz - az) * t, yaw, { scale: len / n / 5.2 });
  }
}

function houseRow(ctx, side, pool, o = {}) {
  const { B, world, rng } = ctx;
  const [x0, , x1] = ctx.lot;
  const front = o.front ?? 6.5;
  packRow(ctx, side, pool, {
    front, depth: 60, gap: o.gap ?? 1.6, jitter: o.jitter ?? 2.6, max: 6,
    onHouse: (cx, d, edge) => {
      const dir = -side;
      const pz = edge + dir * 2.4;
      putModel(B, world, 'suburban', 'path-long', cx + (rng() - 0.5) * d.w * 0.3, pz, 0, { y: CURB + 0.02 });
      const dx = cx + (rng() < 0.5 ? -1 : 1) * (d.w / 2 - 2.6);
      if (rng() < 0.8) putModel(B, world, 'suburban', 'driveway-long', dx, pz, 0, { y: CURB + 0.02 });
      if (rng() < 0.42) world.parkSpots.push({ x: dx, z: edge + dir * 2.7, yaw: side < 0 ? Math.PI : 0, p: 1, taken: null });
      if (rng() < 0.5) P_bush(ctx, dx + (rng() < 0.5 ? -4.4 : 4.4), edge + dir * 1.4);
    },
  });
}

function P_bush(ctx, x, z) { ctx.P.add(ctx.rng() < 0.5 ? 'bush' : 'bush2', x, z, ctx.rng() * TAU); }

// ------------------------------------------------------------------ districts
function suburbBlock(ctx) {
  ctx.world.blockSurf[ctx.c + ctx.r * 9] = SURF.grass;
  const [x0, z0, x1, z1] = ctx.lot;
  houseRow(ctx, -1, HOUSES);
  houseRow(ctx, 1, HOUSES);
  gardens(ctx, [z0 + 21, z1 - 21], 4);
  if (ctx.rng() < 0.7) fenceLine(ctx, x0 + 1, (z0 + z1) / 2, x1 - 1, (z0 + z1) / 2);
}

function rowBlock(ctx, pool, o = {}) {
  const [x0, z0, x1, z1] = ctx.lot;
  houseRow(ctx, -1, pool, o);
  houseRow(ctx, 1, pool, o);
  gardens(ctx, [z0 + 19, z1 - 19], o.trees ?? 2, o);
}

function downtownBlock(ctx) {
  const { B, world, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const core = ctx.r === 3 && ctx.c >= 3 && ctx.c <= 5;
  packRow(ctx, -1, SMALL, { depth: 14 });
  packRow(ctx, 1, SMALL, { depth: 14 });
  const zn = z0 + 14.2, zs = z1 - 14.2;
  packEdge(ctx, -1, EDGE, zn, zs);
  packEdge(ctx, 1, EDGE, zn, zs);
  const wAvail = x1 - x0 - 36;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (wAvail >= 15) {
    const [kit, name] = pick(rng, core ? TALL_CORE : rng() < 0.6 ? TALL : MED);
    const d = dims(kit, name);
    if (d.w <= wAvail) putModel(B, world, kit, name, cx + (rng() - 0.5) * (wAvail - d.w), cz + (rng() - 0.5) * 3, pick(rng, [0, Math.PI / 2, Math.PI, -Math.PI / 2]), { seed: rng(), collide: true });
  }
}

function factoryBlock(ctx) {
  const { B, world, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const used = [];
  const free = (cx, cz, hx, hz, m = 1.2) => {
    if (cx - hx < x0 + 0.5 || cx + hx > x1 - 0.5 || cz - hz < z0 + 0.5 || cz + hz > z1 - 0.5) return false;
    return !used.some((u) => Math.abs(u[0] - cx) < u[2] + hx + m && Math.abs(u[1] - cz) < u[3] + hz + m);
  };
  const place = (name, cx, cz, yaw, o = {}) => {
    const d = dims('industrial', name);
    const flat = Math.abs(Math.cos(yaw)) > 0.7071;
    const hx = (flat ? d.w : d.d) / 2, hz = (flat ? d.d : d.w) / 2;
    if (!free(cx, cz, hx, hz, o.margin)) return false;
    putModel(B, world, 'industrial', name, cx, cz, yaw, { seed: rng(), collide: true, scale: o.scale });
    used.push([cx, cz, hx, hz]);
    return true;
  };
  const corner = (name, qx, qz, yaw) => {
    const d = dims('industrial', name);
    const flat = Math.abs(Math.cos(yaw)) > 0.7071;
    const hx = (flat ? d.w : d.d) / 2, hz = (flat ? d.d : d.w) / 2;
    return place(name, qx < 0 ? x0 + 2 + hx : x1 - 2 - hx, qz < 0 ? z0 + 2 + hz : z1 - 2 - hz, yaw);
  };
  const big = pick(rng, BIG_FACTORY);
  corner(big, -1, -1, 0);
  const mids = MID_FACTORY.slice().sort(() => rng() - 0.5);
  corner(mids[0], 1, 1, Math.PI);
  for (let i = 1; i < 6; i++) {
    const q = pick(rng, [[1, -1, -Math.PI / 2], [-1, 1, Math.PI / 2], [0, 0, 0]]);
    if (q[0] === 0) {
      const d = dims('industrial', mids[i]);
      place(mids[i], (x0 + x1) / 2 + (rng() - 0.5) * 10, (z0 + z1) / 2 + (rng() - 0.5) * 10, q[2], { margin: 2.5 });
    } else corner(mids[i], q[0], q[1], q[2]);
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (place('chimney-medium', x0 + 8 + rng() * 40, z0 + 6, 0, { margin: 0.5 })) { /* placed */ }
  else place('chimney-small', x1 - 6, z1 - 6, 0, { margin: 0.5 });
  place('detail-tank', x0 + 9, z1 - 9, 0);
  if (rng() < 0.5) place('detail-tank-large', x1 - 12, z0 + 13, 0);
  place('solar-panel-landscape-group', cx + (rng() - 0.5) * 12, cz + 14 + rng() * 6, 0);
  if (isSpecial(ctx.c, ctx.r, 'yard3') || (ctx.c === 1 && ctx.r === 3)) place('water-tower', x0 + 9, cz, 0);
  if (ctx.c === 0 && ctx.r === 2) place('windmill', x1 - 8, z1 - 12, 0);
  if (ctx.c === 0 && ctx.r === 4) place('chimney-large', x0 + 9, z0 + 10, 0, { margin: 0.5 });
}

const BOX_TINTS = [[1, 1, 1], [1, 0.72, 0.55], [0.6, 0.8, 1], [0.75, 1, 0.72], [1, 0.95, 0.6], [0.85, 0.8, 1]];

/** One stack of containers (2 wide, n high) with a single box collider. */
function containerStack(ctx, sx, zc, n, long = 1) {
  const { B, world, rng } = ctx;
  for (let k = 0; k < n; k++) {
    for (const side of [-1, 1]) {
      for (let l = 0; l < long; l++) {
        const t = BOX_TINTS[(rng() * BOX_TINTS.length) | 0];
        putModel(B, world, 'watercraft', 'cargo-container-' + 'abc'[(rng() * 3) | 0], sx + side * 1.3, zc + (l - (long - 1) / 2) * 5.0, rng() < 0.5 ? 0 : Math.PI, {
          scale: 1.85, y: CURB + k * 2.42, tint: _tint.setRGB(t[0], t[1], t[2]).clone(),
        });
      }
    }
  }
  if (n > 0) world.addBox(sx - 2.6, zc - (long * 5.0) / 2, sx + 2.6, zc + (long * 5.0) / 2, CURB + n * 2.42);
}

function yardBlock(ctx) {
  const { rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  for (let rz = 0; rz < 5; rz++) {
    for (let i = 0; i < 6; i++) {
      const n = rng() < 0.18 ? 0 : 1 + ((rng() * 3) | 0);
      containerStack(ctx, x0 + 6 + i * 9.6, z0 + 7 + rz * 10.5, n);
    }
  }
  for (let i = 0; i < 4; i++) ctx.P.add(rng() < 0.5 ? 'crate' : 'box', x0 + 3 + rng() * (x1 - x0 - 6), z0 + 1.5 + rng() * 3, rng() * TAU);
}

function policeBlock(ctx) {
  const { B, world, P } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  world.blockSurf[ctx.c + ctx.r * 9] = SURF.road;
  const hq = putModel(B, world, 'commercial', 'building-n', cx, z0 + 1.2 + 10.9, 0, { seed: 0.37, collide: true });
  ctx.signs.push({ text: 'POLICE', sub: 'PORT SABLE  ·  9TH PRECINCT', x: cx, y: 23.5, z: hq.z + 10.9 + 0.12, yaw: 0, w: 18, h: 4.4, bg: '#14285c', fg: '#ffffff' });
  const fz = z0 + 25;
  fenceLine(ctx, x0 + 2, fz, x1 - 2, fz);
  fenceLine(ctx, x0 + 2, z1 - 2, cx - 6.5, z1 - 2);
  fenceLine(ctx, cx + 6.5, z1 - 2, x1 - 2, z1 - 2);
  fenceLine(ctx, x0 + 2, fz, x0 + 2, cz - 5.5);
  fenceLine(ctx, x0 + 2, cz + 5.5, x0 + 2, z1 - 2);
  fenceLine(ctx, x1 - 2, fz, x1 - 2, z1 - 2);
  world.spots.impound = { x: cx, z: z1 + 1.5, r: 6 };
  world.spots.comet = { x: cx, z: z1 - 13, yaw: Math.PI };
  for (const [dx, dz, yaw] of [[-19, 3, 0], [-9, 3, 0], [9, 3, 0], [19, 3, 0], [-20, 16, Math.PI / 2], [20, 16, -Math.PI / 2]]) {
    world.parkSpots.push({ x: cx + dx, z: fz + dz, yaw, p: 1, taken: null, junk: true });
  }
  for (const [dx, dz] of [[-24, -42], [24, -42], [-24, -5], [24, -5]]) P.add('lamp2', cx + dx, z0 + 25 + dz + 24, 0);
  for (const dx of [-12, 12]) P.add('cone', cx + dx, z1 - 2.5, 0);
  world.landmarks.push({ name: 'Police HQ', x: cx, z: cz, icon: 'P' });
}

function parkBlock(ctx) {
  const { B, world, P, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  world.blockSurf[ctx.c + ctx.r * 9] = SURF.grass;
  const y = CURB + 0.02;
  B.flat('walk', cx - 10, cz - 10, cx + 10, cz + 10, y, WHITE, 0.25);
  B.flat('walk', cx - 1.8, z0, cx + 1.8, cz - 10, y, WHITE, 0.25);
  B.flat('walk', cx - 1.8, cz + 10, cx + 1.8, z1, y, WHITE, 0.25);
  B.flat('walk', x0, cz - 1.8, cx - 10, cz + 1.8, y, WHITE, 0.25);
  B.flat('walk', cx + 10, cz - 1.8, x1, cz + 1.8, y, WHITE, 0.25);
  B.box('concrete', cx, CURB + 0.5, cz, 6.4, 1, 6.4, 0xb9bcc4);
  putModel(B, world, 'nature', 'statue_ring', cx, cz, 0, { scale: 9.5, y: CURB + 1 + 0.5, collide: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU + 0.17;
    tree(B, world, cx + Math.cos(a) * 25, cz + Math.sin(a) * 25, { rng, fall: i % 3 === 0 });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.4;
    tree(B, world, cx + Math.cos(a) * 15.5, cz + Math.sin(a) * 15.5, { rng, scale: 4.6 });
  }
  for (const [dx, dz, yaw] of [[-7, -7, 0.8], [7, -7, -0.8], [-7, 7, 2.4], [7, 7, -2.4]]) {
    P.add('lamp2', cx + dx, cz + dz, yaw);
    world.lamps.push({ x: cx + dx, z: cz + dz });
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39;
    P.add('bench', cx + Math.cos(a) * 8.6, cz + Math.sin(a) * 8.6, Math.atan2(-Math.cos(a), -Math.sin(a)));
  }
  for (let i = 0; i < 10; i++) P.add(rng() < 0.5 ? 'bush' : 'bush2', cx + (rng() - 0.5) * 50, cz + (rng() - 0.5) * 50, rng() * TAU);
  world.landmarks.push({ name: 'Sable Park', x: cx, z: cz, icon: '♣' });
}

function bramBlock(ctx) {
  const { B, world, P, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const g = putModel(B, world, 'industrial', 'building-s', cx, z0 + 2 + 5.5, 0, { seed: 0.71, collide: true });
  ctx.signs.push({ text: "BRAM'S BODY & PAINT", sub: 'RESPRAY  ·  NO QUESTIONS ASKED', x: cx, y: 8.2, z: g.z + 5.5 + 0.14, yaw: 0, w: 20, h: 3.6, bg: '#f2c21c', fg: '#1b1b1b', glow: 0.85 });
  // respray pad
  const px = cx, pz = z0 + 2 + 11 + 10;
  const y = CURB + 0.02;
  B.flat('asphalt', px - 5.5, pz - 8, px + 5.5, pz + 8, y, 0x9aa0ad);
  for (let i = 0; i < 8; i++) {
    B.flat('paint', px - 5.5 + i * 1.4, pz - 8, px - 5.5 + i * 1.4 + 0.7, pz - 7.5, y + 0.01, i % 2 ? 0x1b1b1b : 0xf2c21c, 0);
    B.flat('paint', px - 5.5 + i * 1.4, pz + 7.5, px - 5.5 + i * 1.4 + 0.7, pz + 8, y + 0.01, i % 2 ? 0x1b1b1b : 0xf2c21c, 0);
  }
  world.spots.respray = { x: px, z: pz, r: 5 };
  world.spots.bram = { x: cx - 9, z: pz - 3, yaw: 0.6 };
  putModel(B, world, 'roads', 'dumpster', x1 - 4, z0 + 7, 0, { collide: true });
  for (let i = 0; i < 5; i++) P.add(i % 2 ? 'box' : 'boxopen', cx + 9 + rng() * 8, z0 + 4 + rng() * 5, rng() * TAU);
  for (const dx of [-7, 7]) P.add('lamp2', px + dx, pz - 9, 0);
  for (const dx of [-16, -4, 8, 20]) world.parkSpots.push({ x: cx + dx, z: z1 - 7, yaw: Math.PI, p: 0.75, taken: null });
  world.landmarks.push({ name: "Bram's", x: cx, z: cz, icon: 'B' });
}

function hospitalBlock(ctx) {
  const { B, world, P } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const cx = (x0 + x1) / 2;
  const h = putModel(B, world, 'commercial', 'building-n', cx, z0 + 2 + 10.9, 0, { seed: 0.13, collide: true });
  ctx.signs.push({ text: 'HOSPITAL', sub: 'ST. ELMO GENERAL  ·  EMERGENCY', x: cx, y: 23.5, z: h.z + 10.9 + 0.12, yaw: 0, w: 18, h: 4.4, bg: '#f4f4f4', fg: '#c8202a', glow: 0.9 });
  putModel(B, world, 'commercial', 'building-g', x0 + 2 + 5.8, z1 - 2 - 5.6, Math.PI, { seed: 0.5, collide: true });
  putModel(B, world, 'commercial', 'building-h', x1 - 2 - 5.3, z1 - 2 - 6, Math.PI, { seed: 0.6, collide: true });
  world.spots.hospital = { x: cx, z: z0 + 32 };
  for (const dx of [-9, 9]) world.parkSpots.push({ x: cx + dx, z: z0 + 30, yaw: Math.PI, p: 1, taken: null, model: 'ambulance' });
  P.add('lamp2', cx - 14, z0 + 26, 0);
  P.add('lamp2', cx + 14, z0 + 26, 0);
  world.landmarks.push({ name: 'Hospital', x: cx, z: z0 + 20, icon: 'H' });
}

function pier9Block(ctx) {
  const { B, world, P, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  const cx = (x0 + x1) / 2;
  const w = putModel(B, world, 'industrial', 'building-r', cx, z0 + 2 + 7.65, 0, { seed: 0.29, collide: true });
  ctx.signs.push({ text: 'PIER 9', sub: 'IMPORT  ·  EXPORT  ·  STORAGE', x: cx, y: 12.5, z: w.z + 7.65 + 0.14, yaw: 0, w: 16, h: 4, bg: '#20343a', fg: '#f4d35e', glow: 0.8 });
  for (const sx of [x0 + 5, x0 + 13, x1 - 5, x1 - 13]) {
    for (const zc of [z0 + 25, z0 + 35, z0 + 45]) containerStack(ctx, sx, zc, 1 + ((rng() * 3) | 0));
  }
  fenceLine(ctx, x0 + 2, z1 - 2, cx - 8, z1 - 2);
  fenceLine(ctx, cx + 8, z1 - 2, x1 - 2, z1 - 2);
  world.spots.pier9 = { x: cx, z: z0 + 34, r: 5 };
  for (const dx of [-16, 16]) P.add('lamp2', cx + dx, z0 + 22, 0);
  for (const dx of [-8.5, 8.5]) P.add('cone', cx + dx, z1 - 2.5, 0);
  for (let i = 0; i < 5; i++) P.add(rng() < 0.5 ? 'crate' : 'box', cx - 10 + rng() * 20, z0 + 19 + rng() * 3, rng() * TAU);
  world.landmarks.push({ name: 'Pier 9', x: cx, z: z0 + 30, icon: '9' });
}

function beachBlock(ctx) {
  const { B, world, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  world.blockSurf[ctx.c + ctx.r * 9] = SURF.grass;
  houseRow(ctx, -1, MIXED, { front: 5.5 });
  packRow(ctx, 1, HOTELS, { front: 8, depth: 60, gap: 2, jitter: 2 });
  for (let x = x0 + 4; x < x1 - 2; x += 11) tree(B, world, x, z1 - 3.4, { rng, palms: true });
}

function canalParkBlock(ctx) {
  const { B, world, P, rng } = ctx;
  const [x0, z0, x1, z1] = ctx.lot;
  world.blockSurf[ctx.c + ctx.r * 9] = SURF.grass;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  B.flat('walk', cx - 2, z0, cx + 2, z1, CURB + 0.02, WHITE, 0.25);
  B.flat('walk', x0, cz - 2, x1, cz + 2, CURB + 0.02, WHITE, 0.25);
  putModel(B, world, 'nature', 'statue_obelisk', cx, cz, 0, { scale: 13, y: CURB + 0.5, collide: 'circle', r: 1.8 });
  B.box('concrete', cx, CURB + 0.3, cz, 5, 0.6, 5, 0xb9bcc4);
  for (let i = 0; i < 14; i++) {
    const x = x0 + 4 + rng() * (x1 - x0 - 8), z = z0 + 4 + rng() * (z1 - z0 - 8);
    if (Math.abs(x - cx) < 5 || Math.abs(z - cz) < 5) continue;
    tree(B, world, x, z, { rng, fall: rng() < 0.4 });
  }
  for (let i = 0; i < 6; i++) P.add('bench', cx - 3.2, z0 + 8 + i * 9, -Math.PI / 2);
  for (let i = 0; i < 8; i++) P.add('bush', x0 + 3 + rng() * (x1 - x0 - 6), z0 + 3 + rng() * (z1 - z0 - 6), rng() * TAU);
}

// ------------------------------------------------------------------ signals
export class SignalLamps {
  constructor() {
    this.parent = new THREE.Group();
    this.parent.name = 'signals';
    const geo = new THREE.CircleGeometry(0.2, 12);
    geo.rotateY(-Math.PI / 2);
    this.meshes = {};
    for (const k of ['r', 'y', 'g']) {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), 600);
      m.count = 0;
      m.frustumCulled = false;
      m.name = 'signal-' + k;
      this.parent.add(m);
      this.meshes[k] = m;
    }
    this.c = { r: new THREE.Color(), y: new THREE.Color(), g: new THREE.Color() };
    this.on = { r: new THREE.Color(3.2, 0.12, 0.08), y: new THREE.Color(3.0, 2.0, 0.2), g: new THREE.Color(0.2, 3.2, 0.9) };
    this.off = { r: new THREE.Color(0.16, 0.02, 0.02), y: new THREE.Color(0.16, 0.11, 0.02), g: new THREE.Color(0.02, 0.14, 0.06) };
    this.state = '';
  }

  /** Registers a signal head; returns the head record stored in world.signals. */
  add(world, P, px, pz, yaw, node, axis) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const head = { node, axis, prop: null, state: '' };
    for (const [k, y] of [['r', 0.472], ['y', 0.431], ['g', 0.39]]) {
      const mx = -0.0545 * 13, mz = -0.226 * 13;
      _M.makeRotationY(yaw);
      _M.setPosition(px + mx * c + mz * s, CURB + y * 13, pz - mx * s + mz * c);
      const m = this.meshes[k];
      m.setMatrixAt(m.count, _M);
      m.setColorAt(m.count, this.off[k]);
      head[k] = m.count++;
    }
    head.prop = P.add('signal', px, pz, yaw);
    head.prop.onSmash = () => {
      for (const k of ['r', 'y', 'g']) {
        _M.makeScale(0, 0, 0);
        this.meshes[k].setMatrixAt(head[k], _M);
        this.meshes[k].instanceMatrix.needsUpdate = true;
      }
      head.dead = true;
    };
    world.signals.push(head);
  }

  update(world) {
    for (const k of ['r', 'y', 'g']) this.meshes[k].instanceMatrix.needsUpdate = true;
    for (const h of world.signals) {
      if (h.dead) continue;
      const st = world.lightState(h.node, h.axis);
      if (st === h.state) continue;
      h.state = st;
      for (const k of ['r', 'y', 'g']) {
        this.meshes[k].setColorAt(h[k], st === k ? this.on[k] : this.off[k]);
        this.meshes[k].instanceColor.needsUpdate = true;
      }
    }
  }
}

// ------------------------------------------------------------------ street furniture
const PARK_P = { downtown: 0.55, old: 0.5, suburb: 0.3, port: 0.35, beachfront: 0.5, mixed: 0.4 };

function lampAt(ctx, x, z, dx, dz) {
  const yaw = Math.atan2(-dx, -dz);
  const it = ctx.P.add('lamp', x, z, yaw);
  const lamp = { x: x + dx * 1.7, z: z + dz * 1.7 };
  it.lamp = lamp;
  ctx.world.lamps.push(lamp);
}

function furnish(ctx, c, r) {
  const { world, P, rng } = ctx;
  const [x0, z0, x1, z1] = world.blockOuter(c, r);
  const d = districtOf(c, r);
  const canalE = c === 6, canalW = c === 7;
  const sides = [
    { ax: x0, az: z0, bx: x1, bz: z0, nx: 0, nz: -1, skip: false },
    { ax: x0, az: z1, bx: x1, bz: z1, nx: 0, nz: 1, skip: false },
    { ax: x0, az: z0, bx: x0, bz: z1, nx: -1, nz: 0, skip: canalW },
    { ax: x1, az: z0, bx: x1, bz: z1, nx: 1, nz: 0, skip: canalE },
  ];
  for (const s of sides) {
    if (s.skip) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const at = (t, inset) => [s.ax + ((s.bx - s.ax) * t) - s.nx * inset, s.az + ((s.bz - s.az) * t) - s.nz * inset];
    for (const t of [0.24, 0.76]) { const [x, z] = at(t, 0.8); lampAt(ctx, x, z, s.nx, s.nz); }
    if (d === 'downtown' || d === 'old' || d === 'mixed') {
      const [x, z] = at(0.5, 1.3);
      tree(ctx.B, world, x, z, { rng, scale: d === 'mixed' ? 4.6 : 5.2, name: 'tree_small' });
    }
    if (d === 'downtown' || d === 'old') {
      const [bx, bz] = at(0.62, 3.35);
      P.add('bench', bx, bz, Math.atan2(s.nx, s.nz));
      const [tx, tz] = at(0.36, 3.4);
      P.add('trashcan', tx, tz, rng() * TAU);
    }
    // kerbside parking
    const p = PARK_P[d];
    // parked cars sit in the kerb lane (PARK from the centre line) and face along the right-hand lane
    const yaw = Math.atan2(-s.nz, s.nx);
    for (let k = 0; k < 5; k++) {
      const t = (12 + k * 13) / len;
      const [x, z] = at(t, ROAD_HALF - PARK);
      if (rng() < p) world.parkSpots.push({ x, z, yaw, p: 1, taken: null, kerb: true });
    }
  }
}

function outerFurniture(ctx) {
  const { world, P, rng, B } = ctx;
  const xW = roadX(0) - ROAD_HALF, xE = roadX(NI - 1) + ROAD_HALF, zN = roadZ(0) - ROAD_HALF, zS = roadZ(NJ - 1) + ROAD_HALF;
  for (let c = 0; c < NI - 1; c++) {
    if (c === 6) continue;
    const xa = roadX(c);
    for (const t of [20, 60]) {
      lampAt(ctx, xa + t, zN - 0.8, 0, 1);
      lampAt(ctx, xa + t, zS + 0.8, 0, -1);
    }
  }
  for (let r = 0; r < NJ - 1; r++) {
    const za = roadZ(r);
    for (const t of [20, 60]) {
      lampAt(ctx, xW - 0.8, za + t, 1, 0);
      lampAt(ctx, xE + 0.8, za + t, -1, 0);
    }
  }
  // traffic lights
  const lamps = ctx.signals;
  for (const n of world.nodes) {
    if (n.links.length < 3 || n.i === CANAL_I) continue;
    const { x, z } = n;
    lamps.add(world, P, x + 7.5, z + 7, 0, n, 'ew');
    lamps.add(world, P, x - 7.5, z - 7, Math.PI, n, 'ew');
    lamps.add(world, P, x - 7, z + 7.5, -Math.PI / 2, n, 'ns');
    lamps.add(world, P, x + 7, z - 7.5, Math.PI / 2, n, 'ns');
  }
  // dead-end signs where the streets run into the canal
  for (const j of [1, 3, 5, 7]) {
    const z = roadZ(j);
    if (j !== 3) P.add('warn', CANAL_X0 - 9, z - 5.4, Math.PI);
    if (j !== 5) P.add('warn', CANAL_X1 + 9, z + 5.4, 0);
  }
  for (let i = 0; i < 6; i++) {
    P.add('cone', roadX(6) + 20 + i * 2.2, roadZ(7) + (i % 2 ? 3.2 : -3.2), 0);
  }
  void rng; void B;
}

// ------------------------------------------------------------------ entry point
export function buildCity(world, B, P) {
  const signs = [];
  const signals = new SignalLamps();
  const ctx = { B, world, P, signs, signals };
  buildGround(world, B);
  buildMarkings(world, B);
  for (let r = 0; r < NJ - 1; r++) {
    for (let c = 0; c < NI - 1; c++) {
      const o = world.blockOuter(c, r);
      ctx.c = c; ctx.r = r;
      ctx.lot = [o[0] + WALK, o[1] + WALK, o[2] - WALK, o[3] - WALK];
      ctx.rng = mulberry32(WORLD_SEED + c * 131 + r * 17);
      const d = districtOf(c, r);
      world.blockSurf[c + r * 9] = SURF.walk;
      if (isSpecial(c, r, 'police')) policeBlock(ctx);
      else if (isSpecial(c, r, 'park')) parkBlock(ctx);
      else if (isSpecial(c, r, 'bram')) bramBlock(ctx);
      else if (isSpecial(c, r, 'hospital')) hospitalBlock(ctx);
      else if (isSpecial(c, r, 'pier9')) pier9Block(ctx);
      else if (isSpecial(c, r, 'yard') || isSpecial(c, r, 'yard2') || isSpecial(c, r, 'yard3') || isSpecial(c, r, 'yard4')) yardBlock(ctx);
      else if (d === 'suburb') suburbBlock(ctx);
      else if (d === 'downtown') downtownBlock(ctx);
      else if (d === 'port') factoryBlock(ctx);
      else if (d === 'old') { if (c === 7 && r === 3) canalParkBlock(ctx); else rowBlock(ctx, OLD, { front: 4.5, gap: 0.8, jitter: 1.2, trees: 1 }); }
      else if (d === 'beachfront') beachBlock(ctx);
      else rowBlock(ctx, MIXED, { front: 5.5, gap: 1.2, jitter: 2 });
      furnish(ctx, c, r);
    }
  }
  outerFurniture(ctx);
  return { signs, signals };
}
