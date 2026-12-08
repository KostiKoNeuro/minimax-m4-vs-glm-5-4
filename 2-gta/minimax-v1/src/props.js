// Breakable street furniture: lamps, signs, cones, bins, fences...  Each type is one InstancedMesh; when a
// vehicle hits one hard enough it is hidden and a tumbling copy flies off as debris.
import * as THREE from 'three';
import * as A from './assets.js';
import { CURB } from './config.js';
import { mulberry32, bus } from './util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler(), _axis = new THREE.Vector3(), _dq = new THREE.Quaternion();
const rng = mulberry32(4242);

export class Props {
  constructor(world, mats) {
    this.world = world;
    this.mats = mats;
    this.types = new Map();
    this.debris = [];
    this.group = new THREE.Group();
    this.group.name = 'props';
    this.count = 0;
    this._defs();
  }

  define(name, kit, model, scale, o = {}) {
    const m = A.model(kit + '/' + model);
    const t = {
      name, geo: m.geometry, mat: this.mats[kit], scale,
      bx: ((m.bbox.min[0] + m.bbox.max[0]) / 2) * scale, bz: ((m.bbox.min[2] + m.bbox.max[2]) / 2) * scale,
      y0: m.bbox.min[1] * scale, hgt: (m.bbox.max[1] - m.bbox.min[1]) * scale,
      shape: o.shape || 'circle', r: o.r ?? 0.3, hx: o.hx ?? 0.5, hz: o.hz ?? 0.5,
      breakSpeed: o.breakSpeed ?? 4, drag: o.drag ?? 0.1, sound: o.sound || 'crash', tumble: o.tumble ?? 7,
      items: [], mesh: null,
    };
    this.types.set(name, t);
    return t;
  }

  _defs() {
    const d = (n, k, m, s, o) => this.define(n, k, m, s, o);
    d('lamp', 'roads', 'light-curved', 13, { r: 0.2, breakSpeed: 6, drag: 0.22, sound: 'post', tumble: 2.2 });
    d('lamp2', 'roads', 'light-square', 13, { r: 0.2, breakSpeed: 6, drag: 0.22, sound: 'post', tumble: 2.2 });
    d('signal', 'roads', 'traffic-light-hanging', 13, { r: 0.24, breakSpeed: 8, drag: 0.5, sound: 'post', tumble: 2.4 });
    d('stop', 'roads', 'road-sign-stop', 8, { r: 0.1, breakSpeed: 2.5, drag: 0.03, sound: 'post' });
    d('warn', 'roads', 'road-sign-warning', 8, { r: 0.1, breakSpeed: 2.5, drag: 0.03, sound: 'post' });
    d('street', 'roads', 'road-sign-street', 8, { r: 0.1, breakSpeed: 2.5, drag: 0.03, sound: 'post' });
    d('cone', 'roads', 'construction-cone', 6.5, { r: 0.25, breakSpeed: 0.3, drag: 0, tumble: 12 });
    d('barrier', 'roads', 'construction-barrier', 9, { shape: 'box', hx: 0.62, hz: 1.0, breakSpeed: 3, drag: 0.1 });
    d('cfence', 'roads', 'construction-fence', 10, { shape: 'box', hx: 0.4, hz: 1.9, breakSpeed: 3, drag: 0.08 });
    d('clight', 'roads', 'construction-light', 6.5, { r: 0.25, breakSpeed: 0.5, drag: 0 });
    d('trashcan', 'furniture', 'trashcan', 3, { r: 0.32, breakSpeed: 2, drag: 0.05 });
    d('bench', 'furniture', 'bench', 4, { shape: 'box', hx: 0.8, hz: 0.4, breakSpeed: 4, drag: 0.2 });
    d('box', 'furniture', 'cardboardBoxClosed', 3, { r: 0.36, breakSpeed: 0.8, drag: 0 });
    d('boxopen', 'furniture', 'cardboardBoxOpen', 3, { r: 0.45, breakSpeed: 0.8, drag: 0 });
    d('pot', 'furniture', 'pottedPlant', 3, { r: 0.3, breakSpeed: 2.5, drag: 0.06 });
    d('parasol', 'commercial', 'detail-parasol-a', 6, { r: 0.14, breakSpeed: 1.5, drag: 0.03, tumble: 5 });
    d('parasol2', 'commercial', 'detail-parasol-b', 6, { r: 0.14, breakSpeed: 1.5, drag: 0.03, tumble: 5 });
    d('planter', 'suburban', 'planter', 4.4, { shape: 'box', hx: 0.88, hz: 0.66, breakSpeed: 5, drag: 0.25 });
    d('fence', 'suburban', 'fence', 11, { shape: 'box', hx: 2.6, hz: 0.28, breakSpeed: 6, drag: 0.3, tumble: 4 });
    d('bush', 'nature', 'plant_bush', 3.25, { r: 0.5, breakSpeed: 1.2, drag: 0.01, sound: 'bush' });
    d('bush2', 'nature', 'plant_bushLarge', 3.25, { r: 0.5, breakSpeed: 1.2, drag: 0.01, sound: 'bush' });
    d('crate', 'watercraft', 'cargo-container-a', 1.1, { shape: 'box', hx: 0.92, hz: 1.83, breakSpeed: 4, drag: 0.2 });
  }

  add(name, x, z, yaw = 0, o = {}) {
    const t = this.types.get(name);
    if (!t) throw new Error('unknown prop ' + name);
    const k = o.scale ?? 1;
    const item = { t, x, y: o.y ?? CURB, z, yaw, k, alive: true, index: t.items.length, col: null, lamp: null };
    t.items.push(item);
    if (o.collide !== false) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      if (t.shape === 'box') {
        const hx = t.hx * k, hz = t.hz * k;
        const flat = Math.abs(c) > 0.7071;
        const ex = flat ? hx : hz, ez = flat ? hz : hx;
        item.col = this.world.addBox(x - ex, z - ez, x + ex, z + ez, t.hgt * k, { prop: item });
      } else item.col = this.world.addCircle(x, z, t.r * k, t.hgt * k, { prop: item });
    }
    this.count++;
    return item;
  }

  build() {
    for (const t of this.types.values()) {
      if (!t.items.length) continue;
      const mesh = new THREE.InstancedMesh(t.geo, t.mat, t.items.length);
      for (const it of t.items) {
        this._matrix(it, mesh, it.index);
        mesh.setMatrixAt(it.index, _m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.name = 'prop:' + t.name;
      t.mesh = mesh;
      this.group.add(mesh);
    }
  }

  _matrix(it, mesh, index) {
    const t = it.t, s = t.scale * it.k;
    const c = Math.cos(it.yaw), sn = Math.sin(it.yaw);
    _e.set(0, it.yaw, 0);
    _q.setFromEuler(_e);
    _p.set(it.x - (t.bx * c + t.bz * sn) * it.k, it.y, it.z - (-t.bx * sn + t.bz * c) * it.k);
    _s.set(s, s, s);
    _m.compose(_p, _q, _s);
  }

  /** Knock a prop over. (vx, vz) is the velocity of whatever hit it. */
  smash(item, vx, vz, hitY = 0.5) {
    if (!item.alive) return;
    item.alive = false;
    const t = item.t;
    if (item.col) this.world.removeCollider(item.col);
    if (t.mesh) {
      _m.makeScale(0, 0, 0);
      t.mesh.setMatrixAt(item.index, _m);
      t.mesh.instanceMatrix.needsUpdate = true;
    }
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(t.geo, t.mat);
    mesh.castShadow = true;
    mesh.position.set(-t.bx * item.k, 0, -t.bz * item.k);
    mesh.scale.setScalar(item.k);
    g.add(mesh);
    g.position.set(item.x, item.y, item.z);
    g.rotation.set(0, item.yaw, 0);
    g.scale.setScalar(t.scale);
    this.group.add(g);
    const sp = Math.hypot(vx, vz) || 1;
    const fall = t.tumble < 3;
    _axis.set(fall ? vz / sp : rng() - 0.5, fall ? 0 : (rng() - 0.5) * 0.6, fall ? -vx / sp : rng() - 0.5).normalize();
    const k = fall ? 0.75 : 0.55;
    this.debris.push({
      g, t, vx: vx * k + (rng() - 0.5) * 2, vz: vz * k + (rng() - 0.5) * 2,
      vy: fall ? 1.5 : 3 + sp * 0.16 + rng() * 2,
      ax: _axis.x, ay: _axis.y, az: _axis.z, w: t.tumble * (0.7 + rng() * 0.6),
      life: fall ? 9 : 6 + rng() * 3, r: Math.max(0.25, Math.min(t.hgt, 2.2) * 0.35 * item.k), rest: false,
    });
    if (item.lamp) this.world.lamps.splice(this.world.lamps.indexOf(item.lamp), 1);
    if (item.onSmash) item.onSmash(item);
    bus.emit('smash', { item, x: item.x, z: item.z, sound: t.sound, speed: sp });
  }

  update(dt) {
    const w = this.world;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.group.remove(d.g);
        this.debris.splice(i, 1);
        continue;
      }
      const p = d.g.position;
      if (!d.rest) {
        d.vy -= 22 * dt;
        p.x += d.vx * dt; p.y += d.vy * dt; p.z += d.vz * dt;
        _axis.set(d.ax, d.ay, d.az);
        _dq.setFromAxisAngle(_axis, d.w * dt);
        d.g.quaternion.premultiply(_dq);
        const gy = w.heightAt(p.x, p.z) + d.r;
        if (p.y < gy) {
          p.y = gy;
          if (d.vy < -3) {
            d.vy = -d.vy * 0.32;
            d.w *= 0.6;
          } else {
            d.vy = 0;
            d.w *= Math.exp(-5 * dt);
          }
          const f = Math.exp(-3.2 * dt);
          d.vx *= f; d.vz *= f;
          if (Math.abs(d.vx) + Math.abs(d.vz) < 0.25 && d.w < 0.5) {
            // lie flat: snap the up axis to the nearest horizontal direction
            d.rest = true;
          }
        }
        if (w.isWater(p.x, p.z) && p.y < -0.5) { d.life = Math.min(d.life, 0.01); }
      }
      if (d.life < 1) d.g.scale.setScalar(d.t.scale * Math.max(0.001, d.life));
    }
  }
}
