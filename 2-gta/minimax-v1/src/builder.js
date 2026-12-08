// Static geometry accumulator: every building, road and prop that never moves is appended here and
// merged into one mesh per (material, 160 m chunk), which keeps the draw-call count low.
import * as THREE from 'three';

export const CHUNK = 160;
const _c = new THREE.Color();
const _nm = new THREE.Matrix3();

class Bucket {
  constructor(mat) { this.mat = mat; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.seed = []; this.idx = []; this.n = 0; }
}

function rgb(color) {
  if (color && color.isColor) return color;
  return _c.set(color ?? 0xffffff);
}

export class StaticBuilder {
  constructor() {
    this.buckets = new Map();
    this.tris = 0;
  }

  _b(mat, x, z) {
    const key = mat + '|' + Math.floor(x / CHUNK) + '|' + Math.floor(z / CHUNK);
    let b = this.buckets.get(key);
    if (!b) { b = new Bucket(mat); this.buckets.set(key, b); }
    return b;
  }

  /** Baked model (position / normal / uv / color attributes) placed with a matrix. */
  addModel(mat, geo, matrix, seed = 0, tint = null) {
    const e = matrix.elements;
    const b = this._b(mat, e[12], e[14]);
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, C = geo.attributes.color;
    const base = b.n;
    const tr = tint ? tint.r : 1, tg = tint ? tint.g : 1, tb = tint ? tint.b : 1;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      b.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      b.nor.push(e[0] * nx + e[4] * ny + e[8] * nz, e[1] * nx + e[5] * ny + e[9] * nz, e[2] * nx + e[6] * ny + e[10] * nz);
      b.uv.push(U.getX(i), U.getY(i));
      b.col.push(C.getX(i) * tr, C.getY(i) * tg, C.getZ(i) * tb);
      b.seed.push(seed);
    }
    const I = geo.index.array;
    for (let i = 0; i < I.length; i++) b.idx.push(I[i] + base);
    b.n += P.count;
    this.tris += I.length / 3;
  }

  /** Any THREE.BufferGeometry placed with a matrix; flat colour, planar world UVs when uvScale > 0. */
  addGeometry(mat, geo, matrix, color = null, seed = 0, uvScale = 0) {
    const e = matrix.elements;
    const b = this._b(mat, e[12], e[14]);
    _nm.getNormalMatrix(matrix);
    const ne = _nm.elements;
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    const c = rgb(color);
    const base = b.n;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      b.pos.push(wx, wy, wz);
      const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      const mx = ne[0] * nx + ne[3] * ny + ne[6] * nz, my = ne[1] * nx + ne[4] * ny + ne[7] * nz, mz = ne[2] * nx + ne[5] * ny + ne[8] * nz;
      const l = Math.hypot(mx, my, mz) || 1;
      b.nor.push(mx / l, my / l, mz / l);
      if (uvScale > 0) {
        const ax = Math.abs(mx / l), ay = Math.abs(my / l), az = Math.abs(mz / l);
        if (ay >= ax && ay >= az) b.uv.push(wx * uvScale, wz * uvScale);
        else if (ax >= az) b.uv.push(wz * uvScale, wy * uvScale);
        else b.uv.push(wx * uvScale, wy * uvScale);
      } else if (U) b.uv.push(U.getX(i), U.getY(i));
      else b.uv.push(0, 0);
      b.col.push(c.r, c.g, c.b);
      b.seed.push(seed);
    }
    if (geo.index) {
      const I = geo.index.array;
      for (let i = 0; i < I.length; i++) b.idx.push(I[i] + base);
      this.tris += I.length / 3;
    } else {
      for (let i = 0; i < P.count; i++) b.idx.push(base + i);
      this.tris += P.count / 3;
    }
    b.n += P.count;
  }

  /** Quad from four corners (counter-clockwise seen from the front), flat-shaded. */
  quad(mat, a, b, c, d, color, uvScale = 0, seed = 0, bucketAt = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const bk = this._b(mat, bucketAt ? bucketAt[0] : (a[0] + c[0]) / 2, bucketAt ? bucketAt[1] : (a[2] + c[2]) / 2);
    const col = rgb(color);
    const base = bk.n;
    for (const p of [a, b, c, d]) {
      bk.pos.push(p[0], p[1], p[2]);
      bk.nor.push(nx, ny, nz);
      if (uvScale > 0) {
        const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        if (ay >= ax && ay >= az) bk.uv.push(p[0] * uvScale, p[2] * uvScale);
        else if (ax >= az) bk.uv.push(p[2] * uvScale, p[1] * uvScale);
        else bk.uv.push(p[0] * uvScale, p[1] * uvScale);
      } else bk.uv.push(0, 0);
      bk.col.push(col.r, col.g, col.b);
      bk.seed.push(seed);
    }
    bk.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    bk.n += 4;
    this.tris += 2;
  }

  /** Horizontal rectangle facing up. */
  flat(mat, x0, z0, x1, z1, y, color, uvScale = 0.125) {
    this.quad(mat, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, uvScale);
  }

  /** Vertical wall from (x0,z0) to (x1,z1); its front is on the right-hand side of that direction. */
  wall(mat, x0, z0, x1, z1, y0, y1, color, uvScale = 0.125) {
    this.quad(mat, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], color, uvScale);
  }

  /** Box centred at (cx, cy, cz) with full sizes sx, sy, sz, optionally yawed; bottom face is skipped when `noBottom`. */
  box(mat, cx, cy, cz, sx, sy, sz, color, yaw = 0, uvScale = 0, noBottom = true, topColor = null) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const p = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), P(-hx, hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), P(-hx, hy, hz)];
    this.quad(mat, p[3], p[2], p[6], p[7], color, uvScale);   // +z
    this.quad(mat, p[1], p[0], p[4], p[5], color, uvScale);   // -z
    this.quad(mat, p[2], p[1], p[5], p[6], color, uvScale);   // +x
    this.quad(mat, p[0], p[3], p[7], p[4], color, uvScale);   // -x
    this.quad(mat, p[7], p[6], p[5], p[4], topColor ?? color, uvScale);   // top
    if (!noBottom) this.quad(mat, p[0], p[1], p[2], p[3], color, uvScale);
  }

  /** Raised slab: top rectangle plus the four kerb faces. `sides` selects faces: n, s, w, e. */
  slab(mat, x0, z0, x1, z1, y, color, sides = 'nswe', uvScale = 0.125, kerbColor = null, kerbMat = null) {
    this.flat(mat, x0, z0, x1, z1, y, color, uvScale);
    const kc = kerbColor ?? color, km = kerbMat ?? mat;
    if (sides.includes('n')) this.wall(km, x1, z0, x0, z0, 0, y, kc, uvScale);
    if (sides.includes('s')) this.wall(km, x0, z1, x1, z1, 0, y, kc, uvScale);
    if (sides.includes('w')) this.wall(km, x0, z0, x0, z1, 0, y, kc, uvScale);
    if (sides.includes('e')) this.wall(km, x1, z1, x1, z0, 0, y, kc, uvScale);
  }

  build(materials) {
    const meshes = [];
    for (const b of this.buckets.values()) {
      if (!b.n) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.nor), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(b.col), 3));
      g.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(b.seed), 1));
      g.setIndex(b.n > 65535 ? new THREE.BufferAttribute(new Uint32Array(b.idx), 1) : new THREE.BufferAttribute(new Uint16Array(b.idx), 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const m = new THREE.Mesh(g, materials[b.mat]);
      m.castShadow = !b.mat.startsWith('paint') && b.mat !== 'water';
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.name = b.mat;
      meshes.push(m);
    }
    this.buckets.clear();
    return meshes;
  }
}
