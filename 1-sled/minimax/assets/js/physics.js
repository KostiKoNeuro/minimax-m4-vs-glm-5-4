/* TUBE RUSH — physics: a position-based ragdoll (particles + stick constraints)
   and a tiny impulse-based rigid body used for flying debris (tube, snowballs, skis…). */
(function () {
  'use strict';
  const G = window.G, C = G.cfg, T = G.terrain;

  // particle indices of the ragdoll
  const HEAD = 0, SHL = 1, SHR = 2, HIPL = 3, HIPR = 4, ELL = 5, HAL = 6, ELR = 7, HAR = 8,
    KNL = 9, FTL = 10, KNR = 11, FTR = 12, CHEST = 13, BELLY = 14, N = 15;
  G.IDX = { HEAD, SHL, SHR, HIPL, HIPR, ELL, HAL, ELR, HAR, KNL, FTL, KNR, FTR, CHEST, BELLY, N };

  // standing rest pose (x right, y up, facing -z)
  const REST = [
    [0, 1.62, 0],
    [-0.19, 1.38, 0], [0.19, 1.38, 0],
    [-0.11, 0.90, 0], [0.11, 0.90, 0],
    [-0.22, 1.09, 0], [-0.23, 0.80, 0],
    [0.22, 1.09, 0], [0.23, 0.80, 0],
    [-0.11, 0.48, 0], [-0.11, 0.06, 0],
    [0.11, 0.48, 0], [0.11, 0.06, 0],
    [0, 1.37, 0],
    [0, 1.10, 0],
  ];
  G.REST_POSE = REST;
  const RADIUS = [0.21, 0.14, 0.14, 0.15, 0.15, 0.08, 0.085, 0.08, 0.085, 0.10, 0.10, 0.10, 0.10, 0.15, 0.16];
  const INVM = [1 / 5, 1 / 7, 1 / 7, 1 / 8, 1 / 8, 1 / 2, 1 / 1.5, 1 / 2, 1 / 1.5, 1 / 4, 1 / 3, 1 / 4, 1 / 3, 1 / 4, 1 / 6];

  const S = { h: 0, hx: 0, hs: 0 };

  class Ragdoll {
    constructor(scale) {
      this.scale = scale || 1;
      this.p = new Float32Array(N * 3);
      this.o = new Float32Array(N * 3);
      this.v = new Float32Array(N * 3);
      this.off = new Float32Array(N * 3);
      this.r = new Float32Array(N);
      this.w = new Float32Array(N);
      this.cn = new Float32Array(N * 3);   // contact normal
      this.cvn = new Float32Array(N);      // pre-solve normal velocity
      this.touch = new Uint8Array(N);
      for (let i = 0; i < N; i++) this.w[i] = INVM[i];
      // constraints: [i, j, rest, stiffness, type]  type 0 = stick, 1 = min distance, 2 = max distance
      const cons = [];
      const d = (a, b) => Math.hypot(REST[a][0] - REST[b][0], REST[a][1] - REST[b][1], REST[a][2] - REST[b][2]);
      const eq = (a, b, k) => cons.push([a, b, d(a, b), k || 1, 0]);
      const min = (a, b, dist) => cons.push([a, b, dist, 1, 1]);
      const max = (a, b, dist) => cons.push([a, b, dist, 1, 2]);
      // torso box
      eq(SHL, SHR); eq(HIPL, HIPR); eq(SHL, HIPL); eq(SHR, HIPR); eq(SHL, HIPR); eq(SHR, HIPL);
      eq(CHEST, SHL); eq(CHEST, SHR); eq(CHEST, HIPL); eq(CHEST, HIPR);
      eq(BELLY, SHL); eq(BELLY, SHR); eq(BELLY, HIPL); eq(BELLY, HIPR);
      // head: fixed to the shoulders, soft link to the belly so it can nod
      eq(HEAD, SHL); eq(HEAD, SHR); eq(HEAD, BELLY, 0.22);
      // limbs
      eq(SHL, ELL); eq(ELL, HAL); eq(SHR, ELR); eq(ELR, HAR);
      eq(HIPL, KNL); eq(KNL, FTL); eq(HIPR, KNR); eq(KNR, FTR);
      // keep the body from folding through itself
      min(HAL, HAR, 0.16); min(ELL, ELR, 0.36); min(HAL, HEAD, 0.25); min(HAR, HEAD, 0.25);
      min(HAL, BELLY, 0.2); min(HAR, BELLY, 0.2); min(ELL, CHEST, 0.25); min(ELR, CHEST, 0.25);
      min(HAL, HIPL, 0.18); min(HAR, HIPR, 0.18); min(ELL, HIPL, 0.2); min(ELR, HIPR, 0.2);
      min(KNL, KNR, 0.2); min(FTL, FTR, 0.2);
      min(FTL, HIPL, 0.42); min(FTR, HIPR, 0.42); min(FTL, BELLY, 0.5); min(FTR, BELLY, 0.5);
      min(KNL, BELLY, 0.26); min(KNR, BELLY, 0.26); min(KNL, CHEST, 0.42); min(KNR, CHEST, 0.42);
      min(FTL, HEAD, 0.5); min(FTR, HEAD, 0.5); min(KNL, HEAD, 0.42); min(KNR, HEAD, 0.42);
      min(FTL, ELL, 0.3); min(FTR, ELR, 0.3); min(FTL, ELR, 0.3); min(FTR, ELL, 0.3);
      max(HAL, SHL, 0.6); max(HAR, SHR, 0.6); max(FTL, HIPL, 0.86); max(FTR, HIPR, 0.86);
      this._base = cons;
      this.cons = cons.map((c) => c.slice());
      this.setScale(this.scale);

      this.kinematic = true;
      this.resting = false;
      this.restTime = 0;
      this.age = 0;
      this.spin = 0;          // accumulated rotation of the torso (radians)
      this.bounces = 0;
      this._bounceCd = 0;
      this.impact = 0;        // strongest ground hit during the last step (m/s)
      this.impactX = 0; this.impactY = 0; this.impactZ = 0;
      this.ux = 0; this.uy = 1; this.uz = 0;
      this.mu = 0.55;         // snow friction
      this.rest = 0.22;       // bounciness on snow
      this.iterations = 5;
      this.hitObstacle = null; // callback(obstacle, particle, speed)
    }

    setScale(scale) {
      this.scale = scale;
      for (let i = 0; i < N; i++) this.r[i] = RADIUS[i] * scale;
      for (let i = 0; i < this.cons.length; i++) {
        this.cons[i][0] = this._base[i][0];
        this.cons[i][1] = this._base[i][1];
        this.cons[i][2] = this._base[i][2] * scale;
      }
    }

    // ---- kinematic posing ------------------------------------------------
    // Place every particle at matrix * pose. The offset to the previous target
    // decays, which gives soft secondary motion without lagging behind a fast frame.
    drive(matrix, pose, dt, stiffness) {
      const e = matrix.elements, p = this.p, o = this.o, v = this.v, off = this.off;
      const dec = Math.exp(-(stiffness || 30) * dt);
      const idt = 1 / dt;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        const lx = pose[k], ly = pose[k + 1], lz = pose[k + 2];
        const tx = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
        const ty = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
        const tz = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
        const nx = tx + off[k] * dec, ny = ty + off[k + 1] * dec, nz = tz + off[k + 2] * dec;
        off[k] = nx - tx; off[k + 1] = ny - ty; off[k + 2] = nz - tz;
        v[k] = (nx - p[k]) * idt; v[k + 1] = (ny - p[k + 1]) * idt; v[k + 2] = (nz - p[k + 2]) * idt;
        p[k] = o[k] = nx; p[k + 1] = o[k + 1] = ny; p[k + 2] = o[k + 2] = nz;
      }
      this._updateAxis();
    }
    snap(matrix, pose) {
      const e = matrix.elements, p = this.p;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        const lx = pose[k], ly = pose[k + 1], lz = pose[k + 2];
        p[k] = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
        p[k + 1] = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
        p[k + 2] = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
      }
      this.o.set(p); this.v.fill(0); this.off.fill(0);
      this._updateAxis();
      this.ux0 = this.ux; this.uy0 = this.uy; this.uz0 = this.uz;
    }
    _updateAxis() {
      const p = this.p;
      const ax = (p[SHL * 3] + p[SHR * 3]) - (p[HIPL * 3] + p[HIPR * 3]);
      const ay = (p[SHL * 3 + 1] + p[SHR * 3 + 1]) - (p[HIPL * 3 + 1] + p[HIPR * 3 + 1]);
      const az = (p[SHL * 3 + 2] + p[SHR * 3 + 2]) - (p[HIPL * 3 + 2] + p[HIPR * 3 + 2]);
      const l = Math.hypot(ax, ay, az) || 1;
      this.ux = ax / l; this.uy = ay / l; this.uz = az / l;
    }
    center(out) {
      const p = this.p;
      out.x = (p[SHL * 3] + p[SHR * 3] + p[HIPL * 3] + p[HIPR * 3]) * 0.25;
      out.y = (p[SHL * 3 + 1] + p[SHR * 3 + 1] + p[HIPL * 3 + 1] + p[HIPR * 3 + 1]) * 0.25;
      out.z = (p[SHL * 3 + 2] + p[SHR * 3 + 2] + p[HIPL * 3 + 2] + p[HIPR * 3 + 2]) * 0.25;
      return out;
    }
    speed() {
      const v = this.v, p = this.p;
      return Math.hypot((v[SHL * 3] + v[SHR * 3] + v[HIPL * 3] + v[HIPR * 3]) * 0.25,
        (v[SHL * 3 + 1] + v[SHR * 3 + 1] + v[HIPL * 3 + 1] + v[HIPR * 3 + 1]) * 0.25,
        (v[SHL * 3 + 2] + v[SHR * 3 + 2] + v[HIPL * 3 + 2] + v[HIPR * 3 + 2]) * 0.25);
    }
    // give the whole body a velocity plus a spin around a point
    setVelocity(vx, vy, vz, wx, wy, wz, cx, cy, cz) {
      const p = this.p, v = this.v;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        const rx = p[k] - cx, ry = p[k + 1] - cy, rz = p[k + 2] - cz;
        v[k] = vx + wy * rz - wz * ry;
        v[k + 1] = vy + wz * rx - wx * rz;
        v[k + 2] = vz + wx * ry - wy * rx;
      }
    }
    addVelocity(vx, vy, vz) {
      const v = this.v;
      for (let i = 0; i < N; i++) { v[i * 3] += vx; v[i * 3 + 1] += vy; v[i * 3 + 2] += vz; }
    }
    release() {
      this.kinematic = false;
      this.resting = false;
      this.restTime = 0;
      this.age = 0;
      this.spin = 0; this.bounces = 0; this._bounceCd = 0;
      this._updateAxis();
      this.ux0 = this.ux; this.uy0 = this.uy; this.uz0 = this.uz;
    }

    // ---- dynamic simulation ----------------------------------------------
    step(dt, near) {
      if (this.kinematic || this.resting) return;
      const p = this.p, o = this.o, v = this.v, r = this.r, w = this.w;
      const cons = this.cons, nc = cons.length;
      const idt = 1 / dt;
      this.age += dt;
      this._bounceCd -= dt;
      const damp = 1 - 0.02 * dt;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        o[k] = p[k]; o[k + 1] = p[k + 1]; o[k + 2] = p[k + 2];
        v[k] *= damp; v[k + 1] = v[k + 1] * damp - C.GRAV * dt; v[k + 2] *= damp;
        p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt;
      }
      this.touch.fill(0);
      const mu = this.mu, rest = this.rest;
      let impact = 0, ix = 0, iy = 0, iz = 0;
      const cn = this.cn, cvn = this.cvn, touch = this.touch;

      for (let it = 0; it < this.iterations; it++) {
        // stick constraints
        for (let c = 0; c < nc; c++) {
          const con = cons[c];
          const a = con[0] * 3, b = con[1] * 3, restLen = con[2], type = con[4];
          const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 1e-6) continue;
          if (type === 1 && dist >= restLen) continue;
          if (type === 2 && dist <= restLen) continue;
          const wa = w[con[0]], wb = w[con[1]];
          const corr = (dist - restLen) / dist * con[3] / (wa + wb);
          p[a] += dx * corr * wa; p[a + 1] += dy * corr * wa; p[a + 2] += dz * corr * wa;
          p[b] -= dx * corr * wb; p[b + 1] -= dy * corr * wb; p[b + 2] -= dz * corr * wb;
        }
        // ground
        for (let i = 0; i < N; i++) {
          const k = i * 3;
          const px = p[k], py = p[k + 1], pz = p[k + 2];
          T.sample(px, pz, S);
          const ny = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
          const pen = (S.h + r[i] - py) * ny;
          if (pen <= 0) continue;
          const nx = -S.hx * ny, nz = S.hs * ny;
          let dx = px - o[k], dy = py - o[k + 1], dz = pz - o[k + 2];
          const dn = dx * nx + dy * ny + dz * nz;
          dx -= nx * dn; dy -= ny * dn; dz -= nz * dn;
          const tl = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (tl > 1e-7) {
            const lim = mu * pen;
            const f = tl <= lim ? 1 : lim / tl;
            p[k] -= dx * f; p[k + 1] -= dy * f; p[k + 2] -= dz * f;
          }
          p[k] += nx * pen; p[k + 1] += ny * pen; p[k + 2] += nz * pen;
          if (!touch[i]) {
            touch[i] = 1;
            cn[k] = nx; cn[k + 1] = ny; cn[k + 2] = nz;
            const vn = v[k] * nx + v[k + 1] * ny + v[k + 2] * nz;
            cvn[i] = vn;
            if (-vn > impact && (i === HEAD || i === CHEST || i === BELLY || i === HIPL || i === HIPR)) {
              impact = -vn; ix = p[k]; iy = p[k + 1]; iz = p[k + 2];
            }
          }
        }
        // obstacles
        if (near) {
          for (let j = 0; j < near.length; j++) {
            const ob = near[j];
            if (!ob.alive) continue;
            const ox = ob.x, oz = ob.z;
            const ddx0 = p[BELLY * 3] - ox, ddz0 = p[BELLY * 3 + 2] - oz;
            if (ddx0 * ddx0 + ddz0 * ddz0 > 49) continue;
            for (let i = 0; i < N; i++) {
              const k = i * 3;
              const hy = p[k + 1] - ob.y;
              if (hy < -0.3 || hy > ob.h) continue;
              let rad;
              if (ob.kind === 'tree') rad = hy < ob.fy ? ob.r0 : ob.r1 + (ob.r2 - ob.r1) * (hy - ob.fy) / (ob.h - ob.fy);
              else rad = ob.r;
              const dx = p[k] - ox, dz = p[k + 2] - oz;
              const d2 = dx * dx + dz * dz;
              const rr = rad + r[i];
              if (d2 >= rr * rr) continue;
              const sp = Math.hypot(v[k], v[k + 1], v[k + 2]);
              if (ob.soft && this.hitObstacle) {
                this.hitObstacle(ob, i, sp);
                continue;
              }
              const dist = Math.sqrt(d2) || 1e-4;
              const nx = dx / dist, nz = dz / dist;
              const pen = rr - dist;
              // friction against the obstacle
              let tx = p[k] - o[k], ty = p[k + 1] - o[k + 1], tz = p[k + 2] - o[k + 2];
              const tn = tx * nx + tz * nz;
              tx -= nx * tn; tz -= nz * tn;
              const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
              if (tl > 1e-7) {
                const lim = 0.35 * pen;
                const f = tl <= lim ? 1 : lim / tl;
                p[k] -= tx * f; p[k + 1] -= ty * f; p[k + 2] -= tz * f;
              }
              p[k] += nx * pen; p[k + 2] += nz * pen;
              if (!touch[i]) {
                touch[i] = 2;
                cn[k] = nx; cn[k + 1] = 0; cn[k + 2] = nz;
                cvn[i] = v[k] * nx + v[k + 2] * nz;
              }
            }
          }
        }
      }

      // velocities from positions, then bounce
      const maxV = 70;
      let slow = 0;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        let vx = (p[k] - o[k]) * idt, vy = (p[k + 1] - o[k + 1]) * idt, vz = (p[k + 2] - o[k + 2]) * idt;
        if (touch[i] && cvn[i] < -2.2) {
          const e = touch[i] === 2 ? 0.4 : rest;
          const want = -e * cvn[i];
          const cur = vx * cn[k] + vy * cn[k + 1] + vz * cn[k + 2];
          if (cur < want) {
            const add = want - cur;
            vx += cn[k] * add; vy += cn[k + 1] * add; vz += cn[k + 2] * add;
          }
        }
        const sp2 = vx * vx + vy * vy + vz * vz;
        if (sp2 > maxV * maxV) {
          const s = maxV / Math.sqrt(sp2);
          vx *= s; vy *= s; vz *= s;
        }
        v[k] = vx; v[k + 1] = vy; v[k + 2] = vz;
        slow += sp2;
      }
      if (!(slow === slow)) {
        // NaN guard: never let a broken state escape
        p.set(o); v.fill(0);
        return;
      }
      this.impact = impact;
      this.impactX = ix; this.impactY = iy; this.impactZ = iz;
      if (impact > 4.5 && this._bounceCd <= 0) {
        this.bounces++;
        this._bounceCd = 0.18;
      }
      // rotation statistics
      this._updateAxis();
      const dot = this.ux * this.ux0 + this.uy * this.uy0 + this.uz * this.uz0;
      this.spin += Math.acos(dot > 1 ? 1 : dot < -1 ? -1 : dot);
      this.ux0 = this.ux; this.uy0 = this.uy; this.uz0 = this.uz;
      // come to rest
      if (slow / N < 0.2 && this.age > 0.8) {
        this.restTime += dt;
        if (this.restTime > 0.55) this.resting = true;
      } else {
        this.restTime = 0;
      }
    }
  }
  G.Ragdoll = Ragdoll;

  // ---------------------------------------------------------------- rigid body
  // A small impulse-based rigid body made of a few collision spheres.
  class Body {
    constructor(opts) {
      this.pos = new THREE.Vector3();
      this.vel = new THREE.Vector3();
      this.quat = new THREE.Quaternion();
      this.ang = new THREE.Vector3();
      this.mass = opts.mass;
      this.invMass = 1 / opts.mass;
      this.invI = new THREE.Vector3(1 / opts.inertia[0], 1 / opts.inertia[1], 1 / opts.inertia[2]);
      this.shapes = opts.shapes;            // [{x, y, z, r}] in body space
      this.rest = opts.rest === undefined ? 0.3 : opts.rest;
      this.fric = opts.fric === undefined ? 0.6 : opts.fric;
      this.drag = opts.drag === undefined ? 9 : opts.drag;   // deceleration on the ground, m/s^2
      this.linDamp = opts.linDamp === undefined ? 0.05 : opts.linDamp;
      this.angDamp = opts.angDamp === undefined ? 0.25 : opts.angDamp;
      this.mesh = opts.mesh || null;
      this.alive = true;
      this.age = 0;
      this.sleep = false;
      this._sleepT = 0;
      this.grounded = false;
      this.impact = 0;
      this.impactX = 0; this.impactY = 0; this.impactZ = 0;
      this._c = [];
      for (let i = 0; i < this.shapes.length; i++) this._c.push({ rx: 0, ry: 0, rz: 0, nx: 0, ny: 1, nz: 0, pen: 0 });
      this._R = new Float64Array(9);
    }
    setMesh(mesh) { this.mesh = mesh; if (mesh) { mesh.position.copy(this.pos); mesh.quaternion.copy(this.quat); } return this; }
    _rot() {
      const q = this.quat, R = this._R;
      const x = q.x, y = q.y, z = q.z, w = q.w;
      R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
      R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
      R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
      const a = this.invI.x, b = this.invI.y, c = this.invI.z;
      this._ix = R[0] * R[0] * a + R[1] * R[1] * b + R[2] * R[2] * c;
      this._iy = R[3] * R[3] * a + R[4] * R[4] * b + R[5] * R[5] * c;
      this._iz = R[6] * R[6] * a + R[7] * R[7] * b + R[8] * R[8] * c;
      this._ixy = R[0] * R[3] * a + R[1] * R[4] * b + R[2] * R[5] * c;
      this._ixz = R[0] * R[6] * a + R[1] * R[7] * b + R[2] * R[8] * c;
      this._iyz = R[3] * R[6] * a + R[4] * R[7] * b + R[5] * R[8] * c;
    }
    step(dt) {
      if (!this.alive || this.sleep) return;
      const p = this.pos, v = this.vel, w = this.ang, q = this.quat, R = this._R;
      this.age += dt;
      v.y -= C.GRAV * dt;
      v.multiplyScalar(1 - this.linDamp * dt);
      w.multiplyScalar(1 - this.angDamp * dt);
      p.addScaledVector(v, dt);
      const hx = w.x * dt * 0.5, hy = w.y * dt * 0.5, hz = w.z * dt * 0.5;
      const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      q.x += hx * qw + hy * qz - hz * qy;
      q.y += hy * qw + hz * qx - hx * qz;
      q.z += hz * qw + hx * qy - hy * qx;
      q.w += -hx * qx - hy * qy - hz * qz;
      q.normalize();
      this._rot();
      const ix = this._ix, iy = this._iy, iz = this._iz, ixy = this._ixy, ixz = this._ixz, iyz = this._iyz;
      const im = this.invMass, shapes = this.shapes, cs = this._c;
      let n = 0;
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        const rx = R[0] * s.x + R[1] * s.y + R[2] * s.z;
        const ry = R[3] * s.x + R[4] * s.y + R[5] * s.z;
        const rz = R[6] * s.x + R[7] * s.y + R[8] * s.z;
        T.sample(p.x + rx, p.z + rz, S);
        const ny = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
        const pen = (S.h + s.r - (p.y + ry)) * ny;
        if (pen <= 0) continue;
        const c = cs[n++];
        c.rx = rx; c.ry = ry; c.rz = rz;
        c.nx = -S.hx * ny; c.ny = ny; c.nz = S.hs * ny; c.pen = pen;
      }
      this.grounded = n > 0;
      this.impact = 0;
      if (n > 0) {
        for (let iter = 0; iter < 3; iter++) {
          for (let i = 0; i < n; i++) {
            const c = cs[i];
            const rx = c.rx, ry = c.ry, rz = c.rz, nx = c.nx, ny = c.ny, nz = c.nz;
            // relative velocity at the contact
            let ux = v.x + w.y * rz - w.z * ry, uy = v.y + w.z * rx - w.x * rz, uz = v.z + w.x * ry - w.y * rx;
            const un = ux * nx + uy * ny + uz * nz;
            if (un >= 0) continue;
            if (-un > this.impact) { this.impact = -un; this.impactX = p.x + rx; this.impactY = p.y + ry; this.impactZ = p.z + rz; }
            // normal impulse
            let cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx;
            let lx = ix * cx + ixy * cy + ixz * cz, ly = ixy * cx + iy * cy + iyz * cz, lz = ixz * cx + iyz * cy + iz * cz;
            const K = im + (ly * rz - lz * ry) * nx + (lz * rx - lx * rz) * ny + (lx * ry - ly * rx) * nz;
            const e = un < -1.5 ? this.rest : 0;
            const jn = -(1 + e) * un / K;
            v.x += nx * jn * im; v.y += ny * jn * im; v.z += nz * jn * im;
            w.x += lx * jn; w.y += ly * jn; w.z += lz * jn;
            // friction impulse
            ux = v.x + w.y * rz - w.z * ry; uy = v.y + w.z * rx - w.x * rz; uz = v.z + w.x * ry - w.y * rx;
            const un2 = ux * nx + uy * ny + uz * nz;
            let tx = ux - nx * un2, ty = uy - ny * un2, tz = uz - nz * un2;
            const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
            if (tl < 1e-5) continue;
            tx /= tl; ty /= tl; tz /= tl;
            cx = ry * tz - rz * ty; cy = rz * tx - rx * tz; cz = rx * ty - ry * tx;
            lx = ix * cx + ixy * cy + ixz * cz; ly = ixy * cx + iy * cy + iyz * cz; lz = ixz * cx + iyz * cy + iz * cz;
            const Kt = im + (ly * rz - lz * ry) * tx + (lz * rx - lx * rz) * ty + (lx * ry - ly * rx) * tz;
            let jt = tl / Kt;
            if (jt > this.fric * jn) jt = this.fric * jn;
            v.x -= tx * jt * im; v.y -= ty * jt * im; v.z -= tz * jt * im;
            w.x -= lx * jt; w.y -= ly * jt; w.z -= lz * jt;
          }
        }
        // push out of the ground
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < shapes.length; i++) {
            const s = shapes[i];
            const rx = R[0] * s.x + R[1] * s.y + R[2] * s.z;
            const ry = R[3] * s.x + R[4] * s.y + R[5] * s.z;
            const rz = R[6] * s.x + R[7] * s.y + R[8] * s.z;
            T.sample(p.x + rx, p.z + rz, S);
            const ny = 1 / Math.sqrt(1 + S.hx * S.hx + S.hs * S.hs);
            const pen = (S.h + s.r - (p.y + ry)) * ny;
            if (pen > 0) {
              p.x += -S.hx * ny * pen * 0.8; p.y += ny * pen * 0.8; p.z += S.hs * ny * pen * 0.8;
            }
          }
        }
        // snow drags on anything sliding or rolling on it
        const sp = v.length();
        if (sp > 1e-3) {
          const f = Math.max(0, 1 - this.drag * dt / sp);
          v.multiplyScalar(f);
        }
        w.multiplyScalar(Math.max(0, 1 - 1.2 * dt));
        if (sp < 0.5 && w.lengthSq() < 2 && this.age > 0.6) {
          this._sleepT += dt;
          if (this._sleepT > 0.5) { this.sleep = true; v.set(0, 0, 0); w.set(0, 0, 0); }
        } else this._sleepT = 0;
      }
      if (!(p.x === p.x && v.x === v.x)) { this.alive = false; return; }
      if (this.mesh) { this.mesh.position.copy(p); this.mesh.quaternion.copy(q); }
    }
  }
  G.Body = Body;
})();
