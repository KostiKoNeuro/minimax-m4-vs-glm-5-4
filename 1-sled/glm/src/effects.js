// Particles and effects: snow spray from the tube, impact bursts, speed lines, screen shake.
import * as THREE from 'three';

function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Effects {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.shake = 0; this.shakeT = 0;
    this.flash = 0;
    this.buildSpray();
    this.buildSpeedLines();
    this.buildImpact();
    this.buildSnowmanBits();
  }

  // --- Snow spray: a pool of small quads that follow the tube.
  buildSpray() {
    const N = 260;
    const geo = new THREE.PlaneGeometry(0.35, 0.35);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, map: softDot(), alphaTest: 0.02 });
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.frustumCulled = false;
    this.scene.add(im);
    this.spray = { im, N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), life: new Float32Array(N), size: new Float32Array(N), next: 0 };
    for (let i = 0; i < N; i++) this.spray.life[i] = 0;
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
  }

  buildSpeedLines() {
    const N = 48;
    const pos = new Float32Array(N * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    this.scene.add(lines);
    this.speedLines = { lines, N, pos, mat, seeds: Array.from({ length: N }, (_, i) => [Math.random(), Math.random(), Math.random()]) };
  }

  buildImpact() {
    const N = 120;
    const geo = new THREE.IcosahedronGeometry(0.11, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.frustumCulled = false; im.visible = false;
    this.scene.add(im);
    this.impact = { im, N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), life: new Float32Array(N), active: 0 };
  }

  buildSnowmanBits() {
    // Snowman pieces that pop off when hit.
    this.bits = [];
    const geo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }));
      m.visible = false; m.castShadow = true;
      this.scene.add(m);
      this.bits.push({ mesh: m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0, r: 0.3 });
    }
  }

  emitSpray(x, y, z, vx, vy, vz, amount, spread) {
    const s = this.spray;
    for (let k = 0; k < amount; k++) {
      const i = s.next; s.next = (s.next + 1) % s.N;
      s.p[i * 3] = x + (Math.random() - 0.5) * 0.8;
      s.p[i * 3 + 1] = y + Math.random() * 0.3;
      s.p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
      s.v[i * 3] = -vx * 0.15 + (Math.random() - 0.5) * spread;
      s.v[i * 3 + 1] = 1 + Math.random() * 2.5;
      s.v[i * 3 + 2] = -vz * 0.1 + (Math.random() - 0.5) * spread;
      s.life[i] = 0.5 + Math.random() * 0.5;
      s.size[i] = 0.6 + Math.random() * 1.2;
    }
  }

  // n particles from (x, y, z); power scales their speed (a fir sheds its snow gently).
  // start offsets into the pool so two bursts at once don't overwrite each other.
  burst(x, y, z, n = 60, power = 1, start = 0) {
    const im = this.impact;
    im.active = Math.max(im.active, start + n);
    for (let i = 0; i < n; i++) {
      const k = (start + i) % im.N;
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.5;
      const sp = (3 + Math.random() * 6) * power;
      im.p[k * 3] = x; im.p[k * 3 + 1] = y; im.p[k * 3 + 2] = z;
      im.v[k * 3] = Math.cos(a) * Math.cos(e) * sp;
      im.v[k * 3 + 1] = (Math.sin(e) * sp + 2) * (power < 1 ? 0.4 : 1);
      im.v[k * 3 + 2] = Math.sin(a) * Math.cos(e) * sp;
      im.life[k] = 0.8 + Math.random() * 0.6;
    }
    im.im.visible = true;
  }

  popSnowman(mesh, riderSpeed) {
    let n = 0;
    for (const b of this.bits) {
      if (b.life > 0) continue;
      if (n++ >= 6) break;
      b.life = 1.8;
      b.mesh.visible = true;
      b.r = 0.3 + Math.random() * 0.35;
      b.mesh.scale.setScalar(b.r);
      b.mesh.position.copy(mesh.position).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.6 + Math.random() * 1.0, (Math.random() - 0.5) * 0.8));
      b.v.set((Math.random() - 0.5) * 6, 3 + Math.random() * 5, -riderSpeed * 0.5 - Math.random() * 3);
      b.w.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
    }
  }

  impactFlash() { this.flash = 0.6; this.shake = 1.0; }

  update(dt, cam, player, speedNorm) {
    // spray
    const s = this.spray;
    let any = false;
    for (let i = 0; i < s.N; i++) {
      if (s.life[i] <= 0) { s.size[i] = 0; }
      else {
        any = true;
        s.life[i] -= dt;
        s.v[i * 3 + 1] -= 9 * dt;
        s.p[i * 3] += s.v[i * 3] * dt; s.p[i * 3 + 1] += s.v[i * 3 + 1] * dt; s.p[i * 3 + 2] += s.v[i * 3 + 2] * dt;
        const gy = (window.__ground || (() => -100))(s.p[i * 3], s.p[i * 3 + 2]);
        if (s.p[i * 3 + 1] < gy + 0.05) { s.p[i * 3 + 1] = gy + 0.05; s.v[i * 3 + 1] = 0; s.life[i] -= dt * 2; }
      }
      const sc = s.size[i] * Math.max(0, Math.min(1, s.life[i] * 2.5));
      this.dummy.position.set(s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]);
      this.dummy.scale.setScalar(sc || 0.0001);
      this.dummy.quaternion.copy(cam.quaternion);
      this.dummy.updateMatrix();
      s.im.setMatrixAt(i, this.dummy.matrix);
    }
    s.im.instanceMatrix.needsUpdate = true;
    s.im.visible = any;

    // impact burst
    const im = this.impact;
    if (im.active > 0) {
      let alive = 0;
      for (let i = 0; i < im.N; i++) {
        if (im.life[i] <= 0) { this.dummy.scale.setScalar(0.0001); this.dummy.position.set(0, -500, 0); }
        else {
          alive++;
          im.life[i] -= dt;
          im.v[i * 3 + 1] -= 14 * dt;
          im.p[i * 3] += im.v[i * 3] * dt; im.p[i * 3 + 1] += im.v[i * 3 + 1] * dt; im.p[i * 3 + 2] += im.v[i * 3 + 2] * dt;
          this.dummy.position.set(im.p[i * 3], im.p[i * 3 + 1], im.p[i * 3 + 2]);
          this.dummy.scale.setScalar(Math.min(1, im.life[i] * 1.5) * (0.4 + (i % 5) * 0.12));
        }
        this.dummy.rotation.set(i, i * 0.7, 0);
        this.dummy.updateMatrix();
        im.im.setMatrixAt(i, this.dummy.matrix);
      }
      im.im.instanceMatrix.needsUpdate = true;
      if (alive === 0) { im.active = 0; im.im.visible = false; }
    }

    // snowman bits
    for (const b of this.bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.v.y -= 20 * dt;
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.w.x * dt; b.mesh.rotation.y += b.w.y * dt; b.mesh.rotation.z += b.w.z * dt;
      const gy = (window.__ground || (() => -100))(b.mesh.position.x, b.mesh.position.z) + b.r;
      if (b.mesh.position.y < gy) { b.mesh.position.y = gy; b.v.y *= -0.3; b.v.x *= 0.6; b.v.z *= 0.6; }
      if (b.life <= 0) b.mesh.visible = false;
    }

    // speed lines: in the camera's space, lines flying toward the viewer when fast
    const sl = this.speedLines;
    const target = Math.max(0, (speedNorm - 0.55) / 0.45) * 0.55;
    sl.mat.opacity += (target - sl.mat.opacity) * Math.min(1, dt * 4);
    if (sl.mat.opacity > 0.02) {
      const t = performance.now() * 0.001;
      for (let i = 0; i < sl.N; i++) {
        const sd = sl.seeds[i];
        const zz = -2 - ((sd[0] * 20 + t * 40 * (0.7 + sd[2] * 0.6)) % 20);
        const ang = sd[1] * Math.PI * 2;
        const rad = 1.2 + sd[2] * 2.2;
        const x = Math.cos(ang) * rad, y = Math.sin(ang) * rad * 0.6;
        sl.pos[i * 6] = x; sl.pos[i * 6 + 1] = y; sl.pos[i * 6 + 2] = zz;
        sl.pos[i * 6 + 3] = x; sl.pos[i * 6 + 4] = y; sl.pos[i * 6 + 5] = zz - 1.6;
      }
      sl.lines.geometry.attributes.position.needsUpdate = true;
      sl.lines.visible = true;
    } else sl.lines.visible = false;

    // shake decay
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 2);
  }
}
