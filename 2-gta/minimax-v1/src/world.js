// The static world: collision grid, ground height function, road graph, traffic signals, drawbridge.
// The visible geometry is generated in city.js / outskirts.js with the StaticBuilder.
import {
  PITCH, ROAD_HALF, CURB, NI, NJ, roadX, roadZ, CANAL_I, CANAL_X0, CANAL_X1, BRIDGE_J, DRAWBRIDGE_J,
  HUMP_HALF, HUMP_H, DOCK_X, BEACH_Z0, BEACH_Z1, PIER, FERRY, WATER_Y, districtOf, isSpecial,
} from './config.js';
import { clamp } from './util.js';

const CELL = 16;
const cellKey = (cx, cz) => (cx + 64) * 128 + (cz + 64);
export const SURF = { road: 0, walk: 1, grass: 2, sand: 3, wood: 4, water: 5 };
const CANAL_FLOOR = -3.2;
const SEA_FLOOR = -6;

export class World {
  constructor() {
    this.colliders = [];
    this.grid = new Map();
    this.stamp = 0;
    this.nodes = [];          // road graph
    this.props = [];
    this.lamps = [];          // street lamp heads (light pools)
    this.ramps = [];          // stunt ramps
    this.parkSpots = [];      // kerbside / lot parking spots for the traffic system
    this.platforms = [];      // extra walkable decks {x0,x1,z0,z1,y} (mission barge)
    this.signals = [];        // traffic light heads
    this.spots = {};          // named mission locations
    this.npcs = [];           // fixed characters
    this.landmarks = [];      // { name, x, z, icon } for the big map
    this.blockSurf = new Array(9 * 8).fill(SURF.walk);
    this.bridge = { angle: 0, target: 0, rate: 0.22, armed: true, leafW: null, leafE: null, beacon: null, x: 200, z: roadZ(DRAWBRIDGE_J) };
    this.time = 0;
    this._buildGraph();
  }

  // ------------------------------------------------------------------ colliders
  addBox(x0, z0, x1, z1, h = 60, extra = null) {
    const c = { kind: 0, x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), h, prop: null, dead: false, stamp: 0, ...extra };
    this._insert(c);
    return c;
  }

  addCircle(x, z, r, h = 60, extra = null) {
    const c = { kind: 1, x, z, r, x0: x - r, z0: z - r, x1: x + r, z1: z + r, h, prop: null, dead: false, stamp: 0, ...extra };
    this._insert(c);
    return c;
  }

  _insert(c) {
    c.id = this.colliders.length;
    this.colliders.push(c);
    const cx0 = Math.floor(c.x0 / CELL), cx1 = Math.floor(c.x1 / CELL), cz0 = Math.floor(c.z0 / CELL), cz1 = Math.floor(c.z1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = cellKey(cx, cz);
        let a = this.grid.get(k);
        if (!a) { a = []; this.grid.set(k, a); }
        a.push(c);
      }
    }
  }

  removeCollider(c) { c.dead = true; }

  /** Collects live colliders whose cells overlap the rectangle. */
  query(x0, z0, x1, z1, out) {
    out.length = 0;
    const st = ++this.stamp;
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL), cz0 = Math.floor(z0 / CELL), cz1 = Math.floor(z1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const a = this.grid.get(cellKey(cx, cz));
        if (!a) continue;
        for (let i = 0; i < a.length; i++) {
          const c = a[i];
          if (c.stamp === st || c.dead) continue;
          c.stamp = st;
          out.push(c);
        }
      }
    }
    return out;
  }

  /** True when the straight segment a->b is blocked by a tall collider (2D test). */
  segmentBlocked(ax, az, bx, bz, minH = 2.2) {
    const out = this._tmp || (this._tmp = []);
    this.query(Math.min(ax, bx) - 0.1, Math.min(az, bz) - 0.1, Math.max(ax, bx) + 0.1, Math.max(az, bz) + 0.1, out);
    const dx = bx - ax, dz = bz - az;
    for (let i = 0; i < out.length; i++) {
      const c = out[i];
      if (c.h < minH || c.prop) continue;
      if (c.kind === 0) {
        let t0 = 0, t1 = 1;
        if (Math.abs(dx) < 1e-9) { if (ax < c.x0 || ax > c.x1) continue; } else {
          let a = (c.x0 - ax) / dx, b = (c.x1 - ax) / dx;
          if (a > b) { const t = a; a = b; b = t; }
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          if (t0 > t1) continue;
        }
        if (Math.abs(dz) < 1e-9) { if (az < c.z0 || az > c.z1) continue; } else {
          let a = (c.z0 - az) / dz, b = (c.z1 - az) / dz;
          if (a > b) { const t = a; a = b; b = t; }
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          if (t0 > t1) continue;
        }
        return true;
      } else {
        const l2 = dx * dx + dz * dz || 1;
        const t = clamp(((c.x - ax) * dx + (c.z - az) * dz) / l2, 0, 1);
        const px = ax + dx * t - c.x, pz = az + dz * t - c.z;
        if (px * px + pz * pz < c.r * c.r) return true;
      }
    }
    return false;
  }

  /** Pushes a walker (circle radius r) out of every static collider taller than minH.  Writes the fixed x/z to `out`. */
  resolveCircle(x, z, r, minH, out) {
    const tmp = this._tmp2 || (this._tmp2 = []);
    this.query(x - r, z - r, x + r, z + r, tmp);
    let hit = false;
    for (let i = 0; i < tmp.length; i++) {
      const c = tmp[i];
      if (c.dead || c.h < minH) continue;
      if (c.prop && c.prop.t.breakSpeed < 1) continue;       // cones, boxes: walkers step over them
      if (c.kind === 0) {
        const qx = clamp(x, c.x0, c.x1), qz = clamp(z, c.z0, c.z1);
        const dx = x - qx, dz = z - qz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          x += (dx / d) * (r - d); z += (dz / d) * (r - d);
        } else {
          const l = x - c.x0, rr = c.x1 - x, t = z - c.z0, b = c.z1 - z;
          const m = Math.min(l, rr, t, b);
          if (m === l) x = c.x0 - r; else if (m === rr) x = c.x1 + r; else if (m === t) z = c.z0 - r; else z = c.z1 + r;
        }
        hit = true;
      } else {
        const dx = x - c.x, dz = z - c.z, rr = r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4;
        x += (dx / d) * (rr - d); z += (dz / d) * (rr - d);
        hit = true;
      }
    }
    out.x = x; out.z = z;
    return hit;
  }

  // ------------------------------------------------------------------ ground
  /** Block column/row containing the point, or null when it is on a road or outside the grid. */
  blockAt(x, z) {
    if (x <= roadX(0) + ROAD_HALF || x >= roadX(NI - 1) - ROAD_HALF || z <= roadZ(0) + ROAD_HALF || z >= roadZ(NJ - 1) - ROAD_HALF) return null;
    const fx = (x - roadX(0)) / PITCH, fz = (z - roadZ(0)) / PITCH;
    const c = Math.floor(fx), r = Math.floor(fz);
    if (c < 0 || c > 8 || r < 0 || r > 7) return null;
    const lx = (fx - c) * PITCH, lz = (fz - r) * PITCH;
    if (lx < ROAD_HALF || lz < ROAD_HALF || lz > PITCH - ROAD_HALF) return null;
    if (c === 6 && lx > CANAL_X0 - roadX(6)) return null;
    if (c === 7 && lx < CANAL_X1 - roadX(7)) return null;
    return [c, r];
  }

  bridgeHeight(x, j) {
    if (j === DRAWBRIDGE_J) {
      const a = this.bridge.angle;
      if (a < 0.0005) return 0;
      const half = 12 * Math.cos(a), t = Math.tan(a);
      if (x <= CANAL_X0 + half) return (x - CANAL_X0) * t;
      if (x >= CANAL_X1 - half) return (CANAL_X1 - x) * t;
      return CANAL_FLOOR;
    }
    const c = Math.cos((Math.PI * (x - 200)) / (2 * HUMP_HALF));
    return HUMP_H * c * c;
  }

  rampHeight(x, z) {
    const rs = this.ramps;
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i];
      const dx = x - r.x, dz = z - r.z;
      if (dx * dx + dz * dz > r.len * r.len + r.wid * r.wid) continue;
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      const a = dx * s + dz * c;
      const b = -dx * c + dz * s;
      if (a >= 0 && a <= r.len && Math.abs(b) <= r.wid / 2) return r.base + (r.h * a) / r.len;
    }
    return -Infinity;
  }

  heightAt(x, z) {
    const pl = this.platforms;
    for (let k = 0; k < pl.length; k++) {
      const p = pl[k];
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return p.y;
    }
    const rh = this.rampHeight(x, z);
    if (rh > -1e8) return rh;
    if (x < DOCK_X) return SEA_FLOOR;
    if (z >= BEACH_Z0) {
      if (x >= PIER.x0 && x <= PIER.x1 && z <= PIER.z1) return CURB;
      if (x >= FERRY.x - FERRY.wid / 2 && x <= FERRY.x + FERRY.wid / 2 && z >= FERRY.z0 && z <= FERRY.z1) {
        return z < FERRY.z0 + FERRY.ramp ? CURB + ((z - FERRY.z0) / FERRY.ramp) * (FERRY.deckY - CURB) : FERRY.deckY;
      }
      if (x > CANAL_X0 && x < CANAL_X1) return CANAL_FLOOR;
      if (z < BEACH_Z1) return CURB - ((z - BEACH_Z0) * 1.9) / (BEACH_Z1 - BEACH_Z0);
      return Math.max(SEA_FLOOR, -1.75 - (z - BEACH_Z1) * 0.12);
    }
    if (x > CANAL_X0 && x < CANAL_X1) {
      for (let k = 0; k < BRIDGE_J.length; k++) {
        if (Math.abs(z - roadZ(BRIDGE_J[k])) <= 8) return this.bridgeHeight(x, BRIDGE_J[k]);
      }
      return CANAL_FLOOR;
    }
    if (x > 200 - HUMP_HALF && x < 200 + HUMP_HALF) {
      for (let k = 0; k < BRIDGE_J.length - 1; k++) {
        if (Math.abs(z - roadZ(BRIDGE_J[k])) <= 8) return this.bridgeHeight(x, BRIDGE_J[k]);
      }
    }
    if (x >= roadX(0) + ROAD_HALF && x <= roadX(NI - 1) - ROAD_HALF && z >= roadZ(0) + ROAD_HALF && z <= roadZ(NJ - 1) - ROAD_HALF) {
      return this.blockAt(x, z) ? CURB : 0;
    }
    return CURB;
  }

  isWater(x, z) {
    return this.heightAt(x, z) < WATER_Y - 0.35;
  }

  surfaceAt(x, z) {
    const h = this.heightAt(x, z);
    if (h < WATER_Y - 0.35) return SURF.water;
    if (z >= BEACH_Z0) {
      if (x >= PIER.x0 && x <= PIER.x1 && z <= PIER.z1) return SURF.wood;
      if (z < BEACH_Z0 + 2.5) return SURF.wood;
      return SURF.sand;
    }
    const b = this.blockAt(x, z);
    if (b) return this.blockSurf[b[0] + b[1] * 9];
    if (x > roadX(0) + ROAD_HALF && x < roadX(NI - 1) - ROAD_HALF && z > roadZ(0) + ROAD_HALF && z < roadZ(NJ - 1) - ROAD_HALF) return SURF.road;
    if (x < roadX(0) + ROAD_HALF) return SURF.walk;      // dock apron
    return SURF.grass;
  }

  /** Height of the walkable sidewalk ring of block (c, r): [x0, z0, x1, z1] including the sidewalk. */
  blockOuter(c, r) {
    let x0 = roadX(c) + ROAD_HALF, x1 = roadX(c + 1) - ROAD_HALF;
    if (c === 6) x1 = CANAL_X0;
    if (c === 7) x0 = CANAL_X1;
    return [x0, roadZ(r) + ROAD_HALF, x1, roadZ(r + 1) - ROAD_HALF];
  }

  // ------------------------------------------------------------------ road graph
  _buildGraph() {
    const nodes = this.nodes;
    // nodes is a dense list for iteration; byId is indexed by id (= j * NI + i) and has holes at the canal
    this.byId = new Array(NI * NJ).fill(null);
    for (let j = 0; j < NJ; j++) {
      for (let i = 0; i < NI; i++) {
        if (i === CANAL_I && j % 2 !== 0) continue;
        const n = { id: j * NI + i, i, j, x: roadX(i), z: roadZ(j), links: [], phase: ((i * 7 + j * 13) % 5) * 2.4 };
        nodes.push(n);
        this.byId[n.id] = n;
      }
    }
    for (const n of nodes) {
      const r = this.nodeAt(n.i + 1, n.j);
      if (r) { n.links.push(r.id); r.links.push(n.id); }
      const d = this.nodeAt(n.i, n.j + 1);
      if (d) { n.links.push(d.id); d.links.push(n.id); }
    }
  }

  /** Road node at grid (i, j), or null. */
  nodeAt(i, j) {
    if (i < 0 || j < 0 || i >= NI || j >= NJ) return null;
    return this.byId[j * NI + i];
  }

  nearestNode(x, z) {
    let best = null, bd = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** Dijkstra over the (tiny) road graph. `blocked(a, b)` may veto an edge. Returns node ids or null. */
  findPath(from, to, blocked = null) {
    if (from === to) return [from];
    const N = this.byId.length;
    const dist = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    dist[from] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < N; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0 || u === to) break;
      done[u] = 1;
      const n = this.byId[u];
      for (const v of n.links) {
        if (done[v]) continue;
        if (blocked && blocked(u, v)) continue;
        const m = this.byId[v];
        const w = Math.hypot(m.x - n.x, m.z - n.z);
        if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
      }
    }
    if (dist[to] === Infinity) return null;
    const path = [to];
    for (let u = to; u !== from;) { u = prev[u]; path.push(u); }
    return path.reverse();
  }

  /** Is the edge between two nodes the drawbridge? */
  isDrawbridge(a, b) {
    const na = this.byId[a], nb = this.byId[b];
    return na.j === DRAWBRIDGE_J && nb.j === DRAWBRIDGE_J && Math.min(na.i, nb.i) === 6 && Math.max(na.i, nb.i) === 8;
  }

  /** 'g' | 'y' | 'r' for traffic arriving on the given axis ('ns' | 'ew'). */
  lightState(node, axis, t = this.time) {
    if (node.links.length < 3) return 'g';
    const GREEN = 9, YELLOW = 2.2, RED = 1.2, CYCLE = 2 * (GREEN + YELLOW + RED);
    const u = (t + node.phase) % CYCLE;
    let v;
    if (axis === 'ns') v = u;
    else v = u - (GREEN + YELLOW + RED);
    if (v < 0) return 'r';
    if (v < GREEN) return 'g';
    if (v < GREEN + YELLOW) return 'y';
    return 'r';
  }

  // ------------------------------------------------------------------ drawbridge
  setBridge(target, rate = 0.22) {
    this.bridge.target = target;
    this.bridge.rate = rate;
  }

  update(dt) {
    this.time += dt;
    const b = this.bridge;
    if (b.angle !== b.target) {
      const d = b.target - b.angle, s = b.rate * dt;
      b.angle = Math.abs(d) <= s ? b.target : b.angle + Math.sign(d) * s;
      if (b.leafW) {
        b.leafW.rotation.z = b.angle;
        b.leafE.rotation.z = -b.angle;
      }
    }
    if (b.beacon) b.beacon.visible = b.target > 0.01 || b.angle > 0.01;
  }
}

export { districtOf, isSpecial, CANAL_FLOOR, SEA_FLOOR };
