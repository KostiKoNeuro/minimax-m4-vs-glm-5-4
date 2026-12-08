// Everything outside the street grid: canal, bridges, drawbridge, docks, beach, pier, ferry, hill, forest, lighthouse.
import * as THREE from 'three';
import {
  ROAD_HALF, WALK, CURB, NI, NJ, roadX, roadZ, CANAL_X0, CANAL_X1, BRIDGE_J, DRAWBRIDGE_J, HUMP_HALF,
  DOCK_X, BEACH_Z0, BEACH_Z1, PIER, FERRY, WATER_Y, WORLD_SEED,
} from './config.js';
import { mulberry32, TAU, smooth } from './util.js';
import { CANAL_FLOOR, SEA_FLOOR } from './world.js';
import { StaticBuilder } from './builder.js';
import { putModel, tree, dims } from './city.js';

const WHITE = 0xffffff, KERB = 0xd6d8df;
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _P = new THREE.Vector3(), _S = new THREE.Vector3(1, 1, 1), _E = new THREE.Euler();

const FONT = {
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
};

function rampMesh(B, r) {
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
  const P3 = (a, b, y) => [r.x + a * s - b * c, y, r.z + a * c + b * s];
  const hw = r.wid / 2, y0 = r.base, y1 = r.base + r.h;
  const bucket = [r.x + (r.len / 2) * s, r.z + (r.len / 2) * c];
  const q = (mat, a, b, cc, d, col, uv = 0) => B.quad(mat, a, b, cc, d, col, uv, 0, bucket);
  q('wood', P3(0, -hw, y0), P3(0, hw, y0), P3(r.len, hw, y1), P3(r.len, -hw, y1), 0xd9c2a0, 0.3);
  q('flat', P3(r.len, hw, y0), P3(r.len, -hw, y0), P3(r.len, -hw, y1), P3(r.len, hw, y1), 0x3a3d45);
  q('flat', P3(r.len, -hw, y0), P3(0, -hw, y0), P3(r.len, -hw, y1), P3(r.len, -hw, y1), 0x4a4e58);
  q('flat', P3(0, hw, y0), P3(r.len, hw, y0), P3(r.len, hw, y1), P3(r.len, hw, y1), 0x4a4e58);
  // hazard stripes near the lip
  const n = Math.floor(r.wid / 1.0);
  for (let i = 0; i < n; i++) {
    const b0 = -hw + (i * r.wid) / n, b1 = -hw + ((i + 1) * r.wid) / n, a0 = r.len - 1.1, a1 = r.len - 0.1;
    const ya = y0 + (r.h * a0) / r.len + 0.02, yb = y0 + (r.h * a1) / r.len + 0.02;
    q('paint', P3(a0, b0, ya), P3(a0, b1, ya), P3(a1, b1, yb), P3(a1, b0, yb), i % 2 ? 0x1b1b1b : 0xf2c21c);
  }
}

function humpBridge(world, B, j) {
  const z = roadZ(j), N = 32, xa = 200 - HUMP_HALF, xb = 200 + HUMP_HALF;
  const h = (x) => world.bridgeHeight(x, j);
  const RC = 0xc9ccd4;
  for (let k = 0; k < N; k++) {
    const x0 = xa + ((xb - xa) * k) / N, x1 = xa + ((xb - xa) * (k + 1)) / N;
    const y0 = h(x0), y1 = h(x1);
    const wet = x0 >= CANAL_X0 - 1e-6 && x1 <= CANAL_X1 + 1e-6;
    const yb0 = wet ? y0 - 1.4 : 0, yb1 = wet ? y1 - 1.4 : 0;
    B.quad('asphalt', [x0, y0, z + 6], [x1, y1, z + 6], [x1, y1, z - 6], [x0, y0, z - 6], WHITE, 0.125);
    for (const sgn of [-1, 1]) {
      const zi = z + sgn * 6, zo = z + sgn * 8;
      B.quad('walk', [x0, y0 + CURB, zi], [x1, y1 + CURB, zi], [x1, y1 + CURB, zo], [x0, y0 + CURB, zo], WHITE, 0.25);
      // kerb + outer face + railing
      if (sgn > 0) {
        B.quad('walk', [x0, y0, zi], [x1, y1, zi], [x1, y1 + CURB, zi], [x0, y0 + CURB, zi], KERB, 0.25);
        B.quad('concrete', [x0, yb0, zo], [x1, yb1, zo], [x1, y1 + CURB + 0.9, zo], [x0, y0 + CURB + 0.9, zo], RC, 0.125);
        B.quad('concrete', [x1, yb1, zo - 0.3], [x0, yb0, zo - 0.3], [x0, y0 + CURB + 0.9, zo - 0.3], [x1, y1 + CURB + 0.9, zo - 0.3], RC, 0.125);
        B.quad('concrete', [x0, y0 + CURB + 0.9, zo], [x1, y1 + CURB + 0.9, zo], [x1, y1 + CURB + 0.9, zo - 0.3], [x0, y0 + CURB + 0.9, zo - 0.3], RC, 0.125);
      } else {
        B.quad('walk', [x1, y1, zi], [x0, y0, zi], [x0, y0 + CURB, zi], [x1, y1 + CURB, zi], KERB, 0.25);
        B.quad('concrete', [x1, yb1, zo], [x0, yb0, zo], [x0, y0 + CURB + 0.9, zo], [x1, y1 + CURB + 0.9, zo], RC, 0.125);
        B.quad('concrete', [x0, yb0, zo + 0.3], [x1, yb1, zo + 0.3], [x1, y1 + CURB + 0.9, zo + 0.3], [x0, y0 + CURB + 0.9, zo + 0.3], RC, 0.125);
        B.quad('concrete', [x0, y0 + CURB + 0.9, zo + 0.3], [x1, y1 + CURB + 0.9, zo + 0.3], [x1, y1 + CURB + 0.9, zo], [x0, y0 + CURB + 0.9, zo], RC, 0.125);
      }
    }
    if (wet) B.quad('concrete', [x0, y0 - 1.4, z - 8], [x1, y1 - 1.4, z - 8], [x1, y1 - 1.4, z + 8], [x0, y0 - 1.4, z + 8], 0x6f737d, 0.125);
    // edge lines
    for (const sgn of [-1, 1]) {
      const zl = z + sgn * 3.5;
      B.quad('paint', [x0, y0 + 0.03, zl + 0.06], [x1, y1 + 0.03, zl + 0.06], [x1, y1 + 0.03, zl - 0.06], [x0, y0 + 0.03, zl - 0.06], WHITE);
    }
  }
  // centre dashes
  for (let t = xa + 3; t + 3 < xb; t += 7.5) {
    const xm = t + 1.5;
    B.quad('paint', [t, h(t) + 0.03, z + 0.08], [xm, h(xm) + 0.03, z + 0.08], [xm, h(xm) + 0.03, z - 0.08], [t, h(t) + 0.03, z - 0.08], WHITE);
    B.quad('paint', [xm, h(xm) + 0.03, z + 0.08], [t + 3, h(t + 3) + 0.03, z + 0.08], [t + 3, h(t + 3) + 0.03, z - 0.08], [xm, h(xm) + 0.03, z - 0.08], WHITE);
  }
  world.addBox(xa, z - 8.25, xb, z - 7.75, 60);
  world.addBox(xa, z + 7.75, xb, z + 8.25, 60);
  // abutments
  for (const x of [CANAL_X0 - 1.5, CANAL_X1 + 1.5]) {
    for (const sgn of [-1, 1]) {
      putModel(B, world, 'roads', 'bridge-pillar-wide', x, z + sgn * 7, 0, { y: -5 });
    }
  }
}

function drawbridge(world, B, dyn, mats) {
  const z = roadZ(DRAWBRIDGE_J);
  const mk = (dir) => {
    const g = new THREE.Group();
    const b = new StaticBuilder();
    b.box('flat', dir * 6, -0.3, 0, 12, 0.6, 16, 0x4a4f5c, 0, 0, false);
    b.flat('asphalt', Math.min(0, dir * 12), -6, Math.max(0, dir * 12), 6, 0.001, WHITE);
    for (const sgn of [-1, 1]) {
      const zi = sgn * 6, zo = sgn * 8;
      b.box('walk', dir * 6, 0.075, (zi + zo) / 2, 12, 0.15, 2, WHITE, 0, 0.25, false);
      b.box('flat', dir * 6, 0.65, sgn * 7.85, 12, 1, 0.3, 0xd9dce3, 0, 0, false);
      b.box('flat', dir * 3, 0.4, sgn * 7.85, 0.3, 0.8, 0.3, 0xd9dce3, 0, 0, false);
    }
    for (let i = 0; i < 12; i++) {
      b.flat('paint', Math.min(dir * 11.1, dir * 12), -6 + i, Math.max(dir * 11.1, dir * 12), -5 + i, 0.02, i % 2 ? 0xd43a2f : WHITE, 0);
    }
    for (const t of [1.5, 5.5, 9.2]) b.flat('paint', dir * t, -0.08, dir * (t + 1.6), 0.08, 0.02, WHITE, 0);
    for (const sgn of [-1, 1]) b.flat('paint', Math.min(0, dir * 11), sgn * 3.5 - 0.06, Math.max(0, dir * 11), sgn * 3.5 + 0.06, 0.02, 0xf2c21c, 0);
    // counterweight tail
    b.box('flat', -dir * 2.4, -1.6, 0, 4.8, 2.2, 15.4, 0x5a5f6b, 0, 0, false);
    for (const m of b.build(mats)) g.add(m);
    return g;
  };
  const w = mk(1), e = mk(-1);
  w.position.set(CANAL_X0, 0, z);
  e.position.set(CANAL_X1, 0, z);
  dyn.add(w, e);
  world.bridge.leafW = w;
  world.bridge.leafE = e;
  // towers
  const beacon = new THREE.Group();
  const bmat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.2, 0.1), toneMapped: false });
  for (const x of [CANAL_X0 - 2.2, CANAL_X1 + 2.2]) {
    for (const sgn of [-1, 1]) {
      const tz = z + sgn * 9.9;
      B.box('flat', x, 5.5, tz, 2.8, 11, 2.8, 0x7d828d);
      B.box('flat', x, 11.3, tz, 3.4, 0.6, 3.4, 0x5c606a);
      B.box('paint', x, 1.2, tz + 1.41, 2.8, 1.2, 0.02, 0xf2c21c, 0, 0);
      world.addBox(x - 1.4, tz - 1.4, x + 1.4, tz + 1.4, 11);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), bmat);
      lamp.position.set(x, 12.1, tz);
      beacon.add(lamp);
    }
  }
  beacon.visible = false;
  dyn.add(beacon);
  world.bridge.beacon = beacon;
  for (const sgn of [-1, 1]) {
    B.box('flat', 200, 0.5, z + sgn * 8.1, 24, 1.0, 0.4, 0xd9dce3);
    world.addBox(CANAL_X0, z + sgn * 8.1 - 0.25, CANAL_X1, z + sgn * 8.1 + 0.25, 60);
  }
  world.landmarks.push({ name: 'Drawbridge', x: 200, z, icon: '≈' });
}

function crane(B, world, cx, cz, col) {
  const H = 24;
  for (const dx of [-9, 9]) {
    for (const dz of [-7, 7]) {
      B.box('metal', cx + dx, CURB + H / 2, cz + dz, 1.4, H, 1.4, col);
      world.addBox(cx + dx - 0.8, cz + dz - 0.8, cx + dx + 0.8, cz + dz + 0.8, H);
    }
    B.box('metal', cx + dx, CURB + 12, cz, 1, 1, 14, col);
  }
  for (const dz of [-7, 7]) B.box('metal', cx, CURB + H - 1, cz + dz, 18, 1.2, 1.2, col);
  B.box('metal', cx - 14, CURB + H + 1.5, cz, 46, 2.2, 3, col);
  B.box('flat', cx - 22, CURB + H - 1.2, cz, 4, 3, 4, 0xe8e8ee);
  B.box('metal', cx - 22, CURB + H - 8, cz, 0.3, 11, 0.3, 0x222222);
  B.box('metal', cx - 22, CURB + H - 14, cz, 6, 0.6, 2.6, 0x555555);
  B.box('metal', cx - 4, CURB + H + 7, cz, 1, 10, 1, col);
  B.box('metal', cx - 20, CURB + H + 9, cz, 32, 0.5, 0.5, 0x333333);
  B.box('glow', cx - 4, CURB + H + 12.4, cz, 0.6, 0.6, 0.6, 0xff3020);
}

function slantedBox(B, mat, ax, ay, az, bx, by, bz, w, d, col) {
  const len = Math.hypot(bx - ax, by - ay, bz - az);
  _P.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  _E.set(Math.atan2(bz - az, by - ay), 0, -Math.atan2(bx - ax, Math.hypot(by - ay, bz - az)));
  _Q.setFromEuler(_E);
  _M.compose(_P, _Q, _S);
  B.addGeometry(mat, new THREE.BoxGeometry(w, len, d), _M, col);
}

export function buildOutskirts(world, B, P, mats) {
  const rng = mulberry32(WORLD_SEED + 7);
  const dyn = new THREE.Group();
  dyn.name = 'dynamic';
  const xW = roadX(0) - ROAD_HALF, xE = roadX(NI - 1) + ROAD_HALF, zN = roadZ(0) - ROAD_HALF, zS = roadZ(NJ - 1) + ROAD_HALF;

  // ---------------------------------------------------------------- canal
  B.wall('concrete', CANAL_X0, BEACH_Z0, CANAL_X0, -400, CANAL_FLOOR - 3, CURB, 0xa9acb4);
  B.wall('concrete', CANAL_X1, -400, CANAL_X1, BEACH_Z0, CANAL_FLOOR - 3, CURB, 0xa9acb4);
  const rail = (x, z0, z1) => {
    if (z1 - z0 < 0.6) return;
    B.box('concrete', x, CURB + 0.45, (z0 + z1) / 2, 0.4, 0.9, z1 - z0, 0xc8cbd3);
    world.addBox(x - 0.25, z0, x + 0.25, z1, CURB + 0.9);
  };
  for (const x of [CANAL_X0 - 0.3, CANAL_X1 + 0.3]) {
    const gaps = BRIDGE_J.map((j) => [roadZ(j) - 9.6, roadZ(j) + 9.6]);
    if (x < 200) gaps.push([roadZ(3) - 4, roadZ(3) + 4]);
    else gaps.push([roadZ(5) - 4, roadZ(5) + 4]);
    gaps.sort((a, b) => a[0] - b[0]);
    let z = -400;
    for (const [a, b] of gaps) { rail(x, z, a); z = b; }
    rail(x, z, BEACH_Z0);
  }
  for (const j of BRIDGE_J) {
    if (j === DRAWBRIDGE_J) drawbridge(world, B, dyn, mats);
    else humpBridge(world, B, j);
  }
  putModel(B, world, 'watercraft', 'boat-speed-a', 200, -120, 0, { y: WATER_Y - 0.5 });
  putModel(B, world, 'watercraft', 'boat-row-small', 196, 40, 0.4, { y: WATER_Y - 0.2, scale: 3.5 });
  putModel(B, world, 'watercraft', 'boat-sail-a', 203, 205, 0.25, { y: WATER_Y - 0.6, scale: 4.5 });
  putModel(B, world, 'watercraft', 'boat-house-a', 200, -280, 0, { y: WATER_Y - 0.6, scale: 5 });

  // ---------------------------------------------------------------- outer sidewalks and land
  B.slab('walk', xW - WALK, zN - WALK, CANAL_X0, zN, CURB, WHITE, 's', 0.25, KERB);
  B.slab('walk', CANAL_X1, zN - WALK, xE + WALK, zN, CURB, WHITE, 's', 0.25, KERB);
  B.slab('walk', xW - WALK, zN, xW, zS, CURB, WHITE, 'e', 0.25, KERB);
  B.slab('walk', xE, zN, xE + WALK, zS, CURB, WHITE, 'w', 0.25, KERB);
  B.flat('grass', DOCK_X, -620, CANAL_X0, zN - WALK, CURB, WHITE, 0.1);
  B.flat('grass', CANAL_X1, -620, 540, zN - WALK, CURB, WHITE, 0.1);
  B.flat('grass', xE + WALK, zN - WALK, 540, BEACH_Z0, CURB, WHITE, 0.1);
  // boardwalk
  for (const [xa, xb] of [[xW - WALK, CANAL_X0], [CANAL_X1, xE + WALK]]) {
    B.slab('wood', xa, zS, xb, BEACH_Z0, CURB, WHITE, 'n', 0.25, KERB, 'walk');
  }

  // ---------------------------------------------------------------- west docks
  B.flat('concrete', DOCK_X, -400, xW - WALK, BEACH_Z0, CURB, WHITE);
  B.wall('concrete', DOCK_X, -400, DOCK_X, BEACH_Z0, SEA_FLOOR - 0.5, CURB, 0x8f929a);
  crane(B, world, -386, -230, 0xd9542b);
  crane(B, world, -386, -90, 0xe0b020);
  crane(B, world, -386, 60, 0xd9542b);
  const ships = [['ship-cargo-a', -414, -230, 0], ['ship-cargo-b', -414, -90, 0], ['ship-small', -417.5, 60, 0], ['boat-tug-a', -407, 196, 0], ['boat-tug-b', -407, 220, 0], ['boat-fishing-small', -407, 262, 0]];
  for (const [name, x, z, yaw] of ships) putModel(B, world, 'watercraft', name, x, z, yaw, { y: WATER_Y - 1.1 });
  putModel(B, world, 'watercraft', 'ship-ocean-liner-small', 760, -60, 0.5, { y: WATER_Y - 1.4 });
  putModel(B, world, 'watercraft', 'ship-cargo-c', 240, 760, 1.3, { y: WATER_Y - 1.1 });
  for (let z = -390; z < 330; z += 24) B.box('flat', DOCK_X + 1.2, CURB + 0.3, z, 0.7, 0.6, 0.7, 0x2a2c31);
  for (let i = 0; i < 9; i++) {
    const z = 110 + i * 24;
    if (Math.abs(z - 140) < 9 || Math.abs(z - 250) < 9) continue;
    for (let k = 0; k < 1 + ((rng() * 3) | 0); k++) {
      putModel(B, world, 'watercraft', 'cargo-container-' + 'abc'[(rng() * 3) | 0], -392, z, rng() < 0.5 ? 0 : Math.PI, { scale: 1.85, y: CURB + k * 2.42 });
    }
    world.addBox(-394.6, z - 2.6, -389.4, z + 2.6, CURB + 4.8);
  }
  for (let z = -330; z < 330; z += 54) P.add('lamp2', -372.5, z, Math.atan2(1, 0));
  // stunt: container leap
  world.ramps.push({ x: -385, z: -14, yaw: Math.PI, len: 10, wid: 6, h: 3.0, base: CURB, name: 'Container Leap' });
  for (let k = 0; k < 2; k++) {
    for (let l = 0; l < 2; l++) {
      putModel(B, world, 'watercraft', 'cargo-container-' + 'abc'[(k + l) % 3], -385, -33.5 - l * 5, 0, { scale: 1.85, y: CURB + k * 2.42 });
    }
  }
  world.addBox(-387.6, -41, -382.4, -31, CURB + 4.84);
  for (const dx of [-4.5, 4.5]) P.add('cone', -385 + dx, -12, 0);

  // ---------------------------------------------------------------- beach
  const yb1 = CURB - 1.9;
  for (let x = DOCK_X; x < 540; x += 20) {
    if (x >= CANAL_X0 - 0.01 && x < CANAL_X1 - 0.01) continue;
    const x1 = Math.min(x + 20, 540);
    B.quad('sand', [x, yb1, BEACH_Z1], [x1, yb1, BEACH_Z1], [x1, CURB, BEACH_Z0], [x, CURB, BEACH_Z0], WHITE, 0.1);
    B.quad('sand', [x, -5.83, 400], [x1, -5.83, 400], [x1, yb1, BEACH_Z1], [x, yb1, BEACH_Z1], WHITE, 0.1);
    B.quad('sand', [x, SEA_FLOOR - 0.1, 470], [x1, SEA_FLOOR - 0.1, 470], [x1, -5.83, 400], [x, -5.83, 400], WHITE, 0.1);
  }
  B.flat('flat', -1500, -1500, 1500, 1500, SEA_FLOOR - 0.25, 0x1d4c5e, 0);
  for (let x = -352; x < 366; x += 17) {
    if (x > CANAL_X0 - 8 && x < CANAL_X1 + 8) continue;
    if (x > PIER.x0 - 4 && x < PIER.x1 + 4) continue;
    tree(B, world, x + rng() * 4, BEACH_Z0 + 1.6 + rng(), { rng, palms: true, scale: 4.6 });
  }
  const towel = [0xe85d4a, 0x3fa7d6, 0xf2c21c, 0x59c9a5, 0xf08fc0];
  for (let i = 0; i < 46; i++) {
    const x = -350 + rng() * 700;
    if ((x > CANAL_X0 - 6 && x < CANAL_X1 + 6) || (x > PIER.x0 - 3 && x < PIER.x1 + 3) || (x > 296 && x < 372)) continue;
    const z = BEACH_Z0 + 3.5 + rng() * 5;
    P.add(rng() < 0.5 ? 'parasol' : 'parasol2', x, z, rng() * TAU, { y: world.heightAt(x, z) });
    const tx = x + 1.2 + rng(), tz = z + 0.6;
    B.flat('paint', tx - 0.45, tz - 0.95, tx + 0.45, tz + 0.95, world.heightAt(tx, tz) + 0.03, towel[i % towel.length], 0);
  }
  for (let x = -340; x < 360; x += 37) {
    if (x > CANAL_X0 - 6 && x < CANAL_X1 + 6) continue;
    P.add('bench', x, zS + 6.2, Math.PI);
    P.add('trashcan', x + 3, zS + 6.4, rng() * TAU);
  }
  for (const x of [-150, 120]) {
    const z = BEACH_Z0 + 9, y = world.heightAt(x, z);
    for (const dx of [-1.4, 1.4]) for (const dz of [-1.4, 1.4]) B.box('flat', x + dx, y + 1.2, z + dz, 0.25, 2.4, 0.25, 0xf4f4f4);
    B.box('flat', x, y + 2.5, z, 3.6, 0.25, 3.6, 0xf4f4f4);
    B.box('flat', x, y + 3.7, z - 0.4, 3.2, 2.2, 2.4, 0xe8553f);
    B.box('flat', x, y + 4.95, z, 3.8, 0.2, 3.4, 0xf4f4f4);
    world.addBox(x - 1.8, z - 1.8, x + 1.8, z + 1.8, 5);
  }

  // ---------------------------------------------------------------- pier + ferris wheel
  const px0 = PIER.x0, px1 = PIER.x1, pz1 = PIER.z1;
  B.flat('wood', px0, BEACH_Z0, px1, pz1, CURB, WHITE, 0.25);
  B.wall('wood', px0, BEACH_Z0, px0, pz1, -4, CURB, 0x8a6a4a, 0.25);
  B.wall('wood', px1, pz1, px1, BEACH_Z0, -4, CURB, 0x8a6a4a, 0.25);
  B.wall('wood', px0, pz1, px1, pz1, -4, CURB, 0x8a6a4a, 0.25);
  const pierRail = (x0, z0, x1, z1) => {
    const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    B.box('flat', (x0 + x1) / 2, CURB + 0.5, (z0 + z1) / 2, horiz ? Math.abs(x1 - x0) : 0.3, 1.0, horiz ? 0.3 : Math.abs(z1 - z0), 0xf2f2f2);
    world.addBox(Math.min(x0, x1) - 0.2, Math.min(z0, z1) - 0.2, Math.max(x0, x1) + 0.2, Math.max(z0, z1) + 0.2, CURB + 1.0);
  };
  pierRail(px0 + 0.25, BEACH_Z0 + 1, px0 + 0.25, pz1);
  pierRail(px1 - 0.25, BEACH_Z0 + 1, px1 - 0.25, pz1);
  pierRail(px0, pz1 - 0.25, 33, pz1 - 0.25);
  pierRail(43, pz1 - 0.25, px1, pz1 - 0.25);
  for (let z = 344; z <= 404; z += 12) {
    putModel(B, world, 'roads', 'bridge-pillar', px0 + 2.5, z, 0, { y: CURB - 0.03 - 6.5 });
    putModel(B, world, 'roads', 'bridge-pillar', px1 - 2.5, z, 0, { y: CURB - 0.03 - 6.5 });
  }
  for (const z of [346, 374, 404]) {
    for (const [x, d] of [[px0 + 1.2, 1], [px1 - 1.2, -1]]) {
      const it = P.add('lamp2', x, z, Math.atan2(-d, 0));
      const lamp = { x: x + d * 2.3, z };
      it.lamp = lamp;
      world.lamps.push(lamp);
    }
    P.add('bench', px0 + 2.6, z + 5, Math.PI / 2);
    P.add('bench', px1 - 2.6, z + 5, -Math.PI / 2);
  }
  world.ramps.push({ x: 38, z: 398, yaw: 0, len: 14, wid: 8, h: 4.5, base: CURB, name: 'Pier Dive' });
  for (const dx of [-5, 5]) P.add('cone', 38 + dx, 396.5, 0);
  // ferris wheel
  const wc = { x: 38, y: 20.5, z: 390, r: 14 };
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f8, roughness: 0.5, metalness: 0.3, emissive: 0xff3fa4, emissiveIntensity: 0 });
  const wheel = new THREE.Group();
  wheel.position.set(wc.x, wc.y, wc.z);
  for (const dz of [-1.2, 1.2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(wc.r, 0.2, 6, 56), rimMat);
    rim.position.z = dz;
    rim.castShadow = true;
    wheel.add(rim);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.14, wc.r, 0.14), rimMat);
      sp.position.set(Math.sin(a) * wc.r / 2, Math.cos(a) * wc.r / 2, dz);
      sp.rotation.z = -a;
      wheel.add(sp);
    }
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.4, 12), rimMat);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  dyn.add(wheel);
  const gondolas = [];
  const gcols = [0xe8553f, 0xf2c21c, 0x3fa7d6, 0x59c9a5, 0xf08fc0, 0xf4f4f4];
  for (let i = 0; i < 12; i++) {
    const g = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.9, 2.2), new THREE.MeshStandardMaterial({ color: gcols[i % 6], roughness: 0.6 }));
    cab.position.y = -1.3;
    cab.castShadow = true;
    const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 2.3), rimMat);
    hanger.position.y = -0.2;
    g.add(cab, hanger);
    dyn.add(g);
    gondolas.push(g);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const fx = wc.x + sx * 7, fz = wc.z + sz * 2.4;
      slantedBox(B, 'metal', fx, CURB, fz, wc.x, wc.y, wc.z + sz * 1.7, 0.7, 0.7, 0xe9ebf0);
      world.addBox(fx - 0.6, fz - 0.6, fx + 0.6, fz + 0.6, 6);
    }
  }
  world.landmarks.push({ name: 'Sable Pier', x: 38, z: 372, icon: '★' });

  // ---------------------------------------------------------------- ferry
  const fx = FERRY.x, fw = FERRY.wid / 2, fz0 = FERRY.z0, fz1 = FERRY.z1, fy = FERRY.deckY;
  B.box('flat', fx, (fy - 2.6) / 2 - 0.02, (fz0 + fz1 + 6) / 2, FERRY.wid, fy + 2.6 - 0.04, fz1 + 6 - fz0, 0x1f4e79, 0, 0, false);
  B.quad('flat', [fx + fw, CURB, fz0], [fx - fw, CURB, fz0], [fx - fw, fy, fz0 + FERRY.ramp], [fx + fw, fy, fz0 + FERRY.ramp], 0x7c8794);
  B.flat('flat', fx - fw, fz0 + FERRY.ramp, fx + fw, fz1, fy + 0.005, 0x7c8794);
  B.quad('flat', [fx + fw, CURB - 1.5, fz0], [fx - fw, CURB - 1.5, fz0], [fx - fw, CURB, fz0], [fx + fw, CURB, fz0], 0x1f4e79);
  for (let i = 0; i < 10; i++) B.flat('paint', fx - fw + 0.75 + i * 1.5, fz0 + FERRY.ramp + 0.5, fx - fw + 1.5 + i * 1.5, fz0 + FERRY.ramp + 1.1, fy + 0.02, 0xf2c21c, 0);
  for (const sgn of [-1, 1]) {
    B.box('flat', fx + sgn * (fw - 0.2), fy + 0.55, (fz0 + FERRY.ramp + fz1) / 2, 0.25, 1.1, fz1 - fz0 - FERRY.ramp, 0xf4f4f4);
    world.addBox(fx + sgn * (fw - 0.2) - 0.2, fz0 + FERRY.ramp, fx + sgn * (fw - 0.2) + 0.2, fz1, fy + 1.1);
    world.addBox(fx + sgn * (fw + 0.15) - 0.15, fz0, fx + sgn * (fw + 0.15) + 0.15, fz1 + 6, fy - 0.05);
  }
  B.box('flat', fx, fy + 3, fz1 + 3, FERRY.wid - 1, 6, 6, 0xf4f4f4);
  B.box('flat', fx, fy + 3.4, fz1 + 3, FERRY.wid - 0.9, 1.0, 6.1, 0x1f4e79);
  B.box('flat', fx, fy + 7.5, fz1 + 3.4, 2.6, 4.2, 2.6, 0xd43a2f);
  B.box('metal', fx, fy + 8.5, fz1 + 1.2, 0.25, 7, 0.25, 0xdddddd);
  world.addBox(fx - fw + 0.5, fz1, fx + fw - 0.5, fz1 + 6, 30);
  B.flat('concrete', 300, BEACH_Z0, xE + WALK, fz0, CURB, WHITE);
  for (const x of [303, 314, 325]) for (const z of [331.5, 339]) B.box('metal', x, CURB + 2.4, z, 0.4, 4.8, 0.4, 0xe9ebf0);
  B.box('flat', 314, CURB + 5.0, 335.2, 25, 0.5, 9.2, 0x2a5d8f);
  B.box('flat', 308, CURB + 1.6, 337.5, 3.2, 3.2, 3, 0xf4f4f4);
  B.box('flat', 308, CURB + 1.9, 339.02, 2.2, 1.2, 0.04, 0x9fd3ee);
  world.addBox(306.4, 336, 309.6, 339, 3.5);
  world.spots.ferry = { x: fx, z: 361, r: 5 };
  world.spots.terminal = { x: fx, z: 332 };
  world.landmarks.push({ name: 'Ferry', x: fx, z: 362, icon: 'F' });

  // ---------------------------------------------------------------- stunt ramps at the canal
  world.ramps.push({ x: 178, z: roadZ(3), yaw: Math.PI / 2, len: 10, wid: 7, h: 3.0, base: 0, name: 'Canal Hop' });
  world.ramps.push({ x: 222, z: roadZ(5), yaw: -Math.PI / 2, len: 10, wid: 7, h: 3.0, base: 0, name: 'Canal Hop' });
  for (const r of world.ramps) rampMesh(B, r);

  // ---------------------------------------------------------------- north hill with the city sign
  const hill = (x, z) => {
    const rise = smooth((-402 - z) / 70);
    const ridge = Math.abs(x) < 330 ? 0.45 + 0.55 * Math.cos((x * Math.PI) / 330) : 0;
    return 46 * rise * ridge;
  };
  for (let x = -340; x < 340; x += 17) {
    for (let z = -402; z > -600; z -= 18) {
      const h00 = hill(x, z), h10 = hill(x + 17, z), h11 = hill(x + 17, z - 18), h01 = hill(x, z - 18);
      if (h00 + h10 + h11 + h01 < 0.01) continue;
      B.quad('grass', [x, h01, z - 18], [x + 17, h11, z - 18], [x + 17, h10, z], [x, h00, z], WHITE, 0.08);
    }
  }
  for (let i = 0; i < 150; i++) {
    const x = -420 + rng() * 900, z = -410 - rng() * 180;
    const y = hill(x, z);
    if (y < 1) continue;
    if (Math.abs(x) < 62 && z > -470) continue;
    tree(B, world, x, z, { rng, pines: rng() < 0.5, scale: 6 + rng() * 3, y: y - 0.3, collide: false });
  }
  const word = 'PORT SABLE', px = 1.7;
  let lx = -((word.length * 6 - 1) * px) / 2;
  for (const ch of word) {
    if (ch !== ' ') {
      const g = FONT[ch], bz = -452, by = hill(lx + 2.5 * px, bz) + 2;
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (g[row][col] !== '1') continue;
          B.box('glow', lx + (col + 0.5) * px, by + (6 - row + 0.5) * px, bz, px, px, 1.4, 0xf6f6f6, 0, 0, false);
        }
      }
      for (const dx of [0.5, 4.5]) B.box('metal', lx + dx * px, by - 1.5, bz, 0.3, 4, 0.3, 0x555555);
    }
    lx += 6 * px;
  }

  // ---------------------------------------------------------------- north strip + east forest
  for (let i = 0; i < 90; i++) {
    const x = -366 + rng() * 730, z = -396 + rng() * 62;
    if (x > CANAL_X0 - 4 && x < CANAL_X1 + 4) continue;
    tree(B, world, x, z, { rng, scale: 5 + rng() * 2.5 });
  }
  for (let i = 0; i < 24; i++) P.add(rng() < 0.5 ? 'bush' : 'bush2', -366 + rng() * 730, -394 + rng() * 60, rng() * TAU);
  for (let i = 0; i < 560; i++) {
    const x = 373 + rng() * 70, z = -326 + rng() * 650;
    if (z > 300 && x < 400) continue;
    tree(B, world, x, z, { rng, pines: rng() < 0.55, scale: 5.2 + rng() * 2.6, collide: x < 446 });
  }
  for (let i = 0; i < 50; i++) P.add(rng() < 0.5 ? 'bush' : 'bush2', 374 + rng() * 60, -326 + rng() * 650, rng() * TAU);
  for (let i = 0; i < 26; i++) {
    const name = ['rock_tallA', 'rock_tallB', 'rock_tallC', 'rock_largeB', 'rock_largeD'][(rng() * 5) | 0];
    const x = 376 + rng() * 56, z = -326 + rng() * 650, s = 5 + rng() * 4;
    putModel(B, world, 'nature', name, x, z, rng() * TAU, { scale: s, collide: 'circle', r: 2.2 * (s / 6) });
  }
  for (let z = -340; z < 340; z += 13) {
    const name = ['cliff_block_rock', 'cliff_steps_rock', 'cliff_half_rock', 'cliff_block_rock'][(rng() * 4) | 0];
    putModel(B, world, 'nature', name, 458 + rng() * 6, z, rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2, { scale: 2.2 + rng() * 0.8, y: CURB - 2 });
  }
  world.addBox(DOCK_X - 30, -430, 470, -396, 60);
  world.addBox(436, -430, 470, 470, 60);

  // ---------------------------------------------------------------- lighthouse
  const lh = { x: 412, z: 356 };
  const lhy = world.heightAt(lh.x, lh.z);
  for (let k = 0; k < 5; k++) {
    const g = new THREE.CylinderGeometry(4.2 - (k + 1) * 0.42, 4.2 - k * 0.42, 4.6, 14);
    _M.makeTranslation(lh.x, lhy + 2.3 + k * 4.6, lh.z);
    B.addGeometry('flat', g, _M, k % 2 ? 0xd43a2f : 0xf4f4f4);
  }
  const topY = lhy + 23;
  B.box('flat', lh.x, topY + 0.2, lh.z, 6.4, 0.4, 6.4, 0x2a2c31);
  const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.6, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.8, 1.6), toneMapped: false }));
  lampRoom.position.set(lh.x, topY + 1.7, lh.z);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 2.2, 12), new THREE.MeshStandardMaterial({ color: 0xd43a2f, roughness: 0.6 }));
  roof.position.set(lh.x, topY + 4.1, lh.z);
  const beam = new THREE.Group();
  beam.position.set(lh.x, topY + 1.7, lh.z);
  const bmat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const sgn of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(9, 150, 12, 1, true), bmat);
    cone.rotation.z = sgn * Math.PI / 2;
    cone.position.x = -sgn * 75;
    beam.add(cone);
  }
  beam.visible = false;
  dyn.add(lampRoom, roof, beam);
  world.addCircle(lh.x, lh.z, 4.4, 30);
  world.landmarks.push({ name: 'Lighthouse', x: lh.x, z: lh.z, icon: '▲' });

  // ---------------------------------------------------------------- water
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), mats.water);
  water.rotation.x = -Math.PI / 2;
  water.position.set(40, WATER_Y, 20);
  water.receiveShadow = true;
  water.name = 'water';

  let t = 0;
  const update = (dt, night) => {
    t += dt;
    wheel.rotation.z = t * 0.11;
    for (let i = 0; i < 12; i++) {
      const a = wheel.rotation.z + (i / 12) * TAU;
      gondolas[i].position.set(wc.x - Math.sin(a) * wc.r, wc.y + Math.cos(a) * wc.r, wc.z);
    }
    rimMat.emissiveIntensity = night * 1.5;
    beam.visible = night > 0.25;
    beam.rotation.y = t * 0.55;
    bmat.opacity = 0.11 * night;
    mats.water.normalMap.offset.set(t * 0.012, t * 0.007);
  };
  update(0, 0);
  return { dyn, water, update };
}
