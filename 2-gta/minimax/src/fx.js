// Visual effects: particle systems, light pools / glow sprites, skid marks, explosion and siren lights.
import * as THREE from 'three';
import { clamp, lerp, TAU } from './util.js';

const VS = `
attribute float size;
attribute vec4 pcolor;
varying vec4 vColor;
uniform float uScale;
void main() {
  vColor = pcolor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(size * uScale / max(-mv.z, 0.1), 360.0);
  gl_Position = projectionMatrix * mv;
}`;
const FS = `
varying vec4 vColor;
uniform float uSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(clamp(1.0 - d, 0.0, 1.0), uSoft);
  // written so that a NaN (bad attribute data) is dropped too: one poisoned pixel would be smeared over the whole
  // frame by the bloom blur and turn the screen black
  if (!(a * vColor.a >= 0.004)) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Particles {
  constructor(n, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.s0 = new Float32Array(n); this.s1 = new Float32Array(n); this.a0 = new Float32Array(n);
    this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uSoft: { value: additive ? 1.6 : 0.9 } },
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 11 : 10;
    this.geo = g;
  }

  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, grav = 0, drag = 0) {
    if (!Number.isFinite(x + y + z + vx + vy + vz + life + s0 + s1 + r + g + b + a + grav + drag)) return;
    const i = this.i;
    this.i = (i + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = 0;
    this.life[i] = life; this.max[i] = life;
    this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a;
    this.grav[i] = grav; this.drag[i] = drag;
    this.size[i] = s0;
  }

  update(dt) {
    const { n, pos, vel, col, size, life, max, s0, s1, a0, grav, drag } = this;
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) continue;
      const l = life[i] - dt;
      if (l <= 0) { life[i] = 0; size[i] = 0; col[i * 4 + 3] = 0; continue; }
      life[i] = l;
      const k = 1 - l / max[i];
      const f = Math.max(0, 1 - drag[i] * dt);
      const j = i * 3;
      vel[j] *= f; vel[j + 2] *= f;
      vel[j + 1] = vel[j + 1] * f - grav[i] * dt;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      size[i] = s0[i] + (s1[i] - s0[i]) * k;
      col[i * 4 + 3] = a0[i] * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.pcolor.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
}

/** Additive light sprites: street lamp heads, headlights, tail lights, sirens.  Static part first, then per-frame. */
class Glows {
  constructor(n) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uSoft: { value: 2.2 } },
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
    this.geo = g;
    this.staticCount = 0;
    this.count = 0;
  }

  add(x, y, z, size, r, g, b, a) {
    if (!Number.isFinite(x + y + z + size + r + g + b + a)) return;
    const i = this.count;
    if (i >= this.n) return;
    this.count++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.size[i] = size;
  }

  commit() {
    this.geo.setDrawRange(0, this.count);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.pcolor.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }
}

function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const MAX_SKID = 700;
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _o = { x: 0, z: 0 };
const R = Math.random;

export class Fx {
  constructor(game) {
    this.g = game;
    const scene = game.gfx.scene;
    this.smokeP = new Particles(1400, false);
    this.fireP = new Particles(1000, true);
    this.glows = new Glows(1600);
    scene.add(this.smokeP.points, this.fireP.points, this.glows.points);

    // light pools on the ground
    const tex = radialTexture();
    const poolMat = new THREE.MeshBasicMaterial({
      map: tex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const lamps = game.world.lamps;
    this.lamps = lamps.slice();
    this.lampOff = new Uint8Array(Math.max(1, lamps.length));
    this.lampPools = new THREE.InstancedMesh(plane, poolMat, Math.max(1, lamps.length));
    this.lampPools.frustumCulled = false;
    this.lampPools.renderOrder = 3;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      const y = (l.y ?? game.world.heightAt(l.x, l.z)) + 0.05;
      _m.makeScale(17, 1, 17).setPosition(l.x, y, l.z);
      this.lampPools.setMatrixAt(i, _m);
      this.lampPools.setColorAt(i, _c.setRGB(1.0, 0.66, 0.32));
      l.y = y - 0.05;
      const head = l.head ?? y + 6.1;
      l.head = head;
      this.glows.add(l.x, head, l.z, 2.3, 1.0, 0.72, 0.36, 1);
    }
    this.lampPools.count = lamps.length;
    this.lampPools.instanceMatrix.needsUpdate = true;
    if (this.lampPools.instanceColor) this.lampPools.instanceColor.needsUpdate = true;
    this.glows.staticCount = this.glows.count;
    this.lampPoolMat = poolMat;
    scene.add(this.lampPools);

    this.dynPools = new THREE.InstancedMesh(plane, poolMat.clone(), 96);
    this.dynPools.frustumCulled = false;
    this.dynPools.renderOrder = 4;
    this.dynPools.count = 0;
    this.dynPools.setColorAt(0, _c.setRGB(1, 1, 1));
    scene.add(this.dynPools);
    this.dynCount = 0;

    // skid marks
    this.skidPos = new Float32Array(MAX_SKID * 12);
    this.skidCol = new Float32Array(MAX_SKID * 16);
    const idx = new Uint16Array(MAX_SKID * 6);
    for (let i = 0; i < MAX_SKID; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.skidCol, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setIndex(new THREE.BufferAttribute(idx, 1));
    this.skidMesh = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 2;
    scene.add(this.skidMesh);
    this.skidI = 0;
    this.skidAge = new Float32Array(MAX_SKID).fill(1e9);
    this.skidGeo = sg;

    // real lights (kept in the scene all the time so shaders never recompile)
    this.headlight = new THREE.SpotLight(0xfff0d2, 0, 70, 0.62, 0.55, 1.1);
    this.headlight.castShadow = false;
    scene.add(this.headlight, this.headlight.target);
    this.heliLight = new THREE.SpotLight(0xdfeaff, 0, 150, 0.2, 0.5, 0.9);
    scene.add(this.heliLight, this.heliLight.target);
    this.sirenLights = [new THREE.PointLight(0xff2233, 0, 46, 1.4), new THREE.PointLight(0x2a55ff, 0, 46, 1.4)];
    for (const l of this.sirenLights) scene.add(l);
    this.flash = new THREE.PointLight(0xffb060, 0, 90, 1.3);
    scene.add(this.flash);
    this.flashT = 0;
    this.night = 0;
    this.time = 0;
  }

  /** A street lamp was knocked over: its pool of light goes out. */
  lampSmashed(lamp) {
    const i = this.lamps.indexOf(lamp);
    if (i < 0) return;
    this.lampOff[i] = 1;
    _m.makeScale(0, 0, 0);
    this.lampPools.setMatrixAt(i, _m);
    this.lampPools.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ emitters
  smoke(x, y, z, vx = 0, vz = 0, dark = 0.55, n = 1, size = 1) {
    for (let i = 0; i < n; i++) {
      const c = dark * (0.7 + R() * 0.5);
      this.smokeP.emit(x + (R() - 0.5) * 0.5, y + R() * 0.3, z + (R() - 0.5) * 0.5,
        vx * 0.3 + (R() - 0.5) * 0.8, 0.9 + R() * 1.1, vz * 0.3 + (R() - 0.5) * 0.8,
        1.4 + R() * 1.4, 0.7 * size, 3.2 * size, c, c, c, 0.34, -0.25, 0.7);
    }
  }

  dust(x, y, z, n = 3, tint = 0.62) {
    for (let i = 0; i < n; i++) {
      const c = tint * (0.8 + R() * 0.3);
      this.smokeP.emit(x + (R() - 0.5), y + 0.15, z + (R() - 0.5), (R() - 0.5) * 2.4, 0.4 + R() * 0.9, (R() - 0.5) * 2.4,
        0.8 + R() * 0.9, 0.6, 2.4, c, c * 0.92, c * 0.78, 0.26, 0, 1.6);
    }
  }

  sparks(x, y, z, n = 8, vx = 0, vz = 0) {
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, s = 2 + R() * 7;
      this.fireP.emit(x, y, z, Math.cos(a) * s + vx * 0.4, 1.5 + R() * 5, Math.sin(a) * s + vz * 0.4,
        0.25 + R() * 0.45, 0.22, 0.05, 1.0, 0.72, 0.3, 1.0, 16, 0.6);
    }
  }

  splash(x, z, power = 1) {
    const y = -0.5;
    const n = Math.round(18 * power);
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, s = (1 + R() * 3.5) * power;
      this.smokeP.emit(x + Math.cos(a) * 0.6, y, z + Math.sin(a) * 0.6, Math.cos(a) * s, (3 + R() * 6) * Math.sqrt(power), Math.sin(a) * s,
        0.7 + R() * 0.7, 0.5, 1.5, 0.86, 0.93, 1.0, 0.6, 14, 0.5);
    }
    for (let i = 0; i < 6; i++) {
      const a = R() * TAU;
      this.smokeP.emit(x, y, z, Math.cos(a) * 2, 0.4, Math.sin(a) * 2, 1.1 + R(), 1.2, 5 * power, 0.8, 0.9, 0.97, 0.3, 0, 1.2);
    }
  }

  fire(x, y, z, n = 1, scale = 1) {
    for (let i = 0; i < n; i++) {
      this.fireP.emit(x + (R() - 0.5) * 0.9 * scale, y + R() * 0.3, z + (R() - 0.5) * 0.9 * scale,
        (R() - 0.5) * 0.8, 1.6 + R() * 2.2, (R() - 0.5) * 0.8, 0.35 + R() * 0.4, 1.3 * scale, 0.3 * scale,
        1.0, 0.42 + R() * 0.25, 0.08, 0.75, -1.5, 0.6);
    }
  }

  explosion(x, y, z) {
    for (let i = 0; i < 26; i++) {
      const a = R() * TAU, s = R() * 7, u = R();
      this.fireP.emit(x, y + 0.6, z, Math.cos(a) * s, 2 + u * 8, Math.sin(a) * s, 0.45 + R() * 0.55, 2.2 + R() * 2.2, 5 + R() * 3,
        1.0, 0.5 + u * 0.3, 0.1, 0.85, 2, 2.2);
    }
    for (let i = 0; i < 18; i++) {
      const a = R() * TAU, s = 1 + R() * 4;
      const c = 0.1 + R() * 0.12;
      this.smokeP.emit(x, y + 0.8, z, Math.cos(a) * s, 2.5 + R() * 4, Math.sin(a) * s, 2.2 + R() * 2.2, 2.5, 8 + R() * 4,
        c, c, c, 0.6, -0.6, 0.9);
    }
    this.sparks(x, y + 0.5, z, 30);
    this.flash.position.set(x, y + 2.5, z);
    this.flashT = 1;
  }

  /** Paint mist for the respray booth. */
  spray(x, y, z, hex) {
    _c.set(hex);
    const r = _c.r, g = _c.g, b = _c.b;
    for (let i = 0; i < 4; i++) {
      const a = R() * TAU, s = 1.5 + R() * 2.5;
      this.smokeP.emit(x + Math.cos(a) * 1.4, y + 0.4 + R() * 1.2, z + Math.sin(a) * 1.4, Math.cos(a) * s, 0.3 + R(), Math.sin(a) * s,
        0.7 + R() * 0.6, 0.8, 3.4, r, g, b, 0.42, 0.4, 1.8);
    }
  }

  muzzle(x, y, z, dx, dz) {
    this.fireP.emit(x, y, z, dx * 3, 0.2, dz * 3, 0.07, 0.9, 0.3, 1.0, 0.85, 0.5, 1.0);
  }

  sparkle(x, y, z, r = 1, g = 0.85, b = 0.3) {
    for (let i = 0; i < 10; i++) {
      const a = R() * TAU, s = 1 + R() * 2.5;
      this.fireP.emit(x, y, z, Math.cos(a) * s, 1 + R() * 3, Math.sin(a) * s, 0.5 + R() * 0.4, 0.35, 0.05, r, g, b, 1.0, 3, 1.2);
    }
  }

  // ------------------------------------------------------------------ skid marks
  _skidQuad(ax, ay, az, bx, by, bz, w) {
    const dx = bx - ax, dz = bz - az;
    const l = Math.hypot(dx, dz);
    if (l < 0.02 || l > 4) return;
    const nx = (-dz / l) * w, nz = (dx / l) * w;
    const i = this.skidI;
    this.skidI = (i + 1) % MAX_SKID;
    const p = this.skidPos, o = i * 12;
    p[o] = ax - nx; p[o + 1] = ay; p[o + 2] = az - nz;
    p[o + 3] = ax + nx; p[o + 4] = ay; p[o + 5] = az + nz;
    p[o + 6] = bx - nx; p[o + 7] = by; p[o + 8] = bz - nz;
    p[o + 9] = bx + nx; p[o + 10] = by; p[o + 11] = bz + nz;
    this.skidAge[i] = 0;
    this.skidDirty = true;
  }

  /** Leaves tyre marks (and tyre smoke) behind every sliding car. */
  updateSkids(cars, dt) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const sliding = c.grounded && !c.inWater && !c.asleep && c.slip > 0.3 && Math.hypot(c.vx, c.vz) > 2.5;
      const st = c._skid || (c._skid = { on: false, lx: 0, lz: 0, rx: 0, rz: 0 });
      if (!sliding) { st.on = false; continue; }
      const hx = c.vis.hx * 0.8, hz = -c.vis.hz * 0.62;
      c.local(hx, hz, _o);
      const lx = _o.x, lz = _o.z;
      c.local(-hx, hz, _o);
      const rx = _o.x, rz = _o.z;
      const y = c.y + 0.035;
      if (st.on) {
        this._skidQuad(st.lx, y, st.lz, lx, y, lz, 0.13);
        this._skidQuad(st.rx, y, st.rz, rx, y, rz, 0.13);
      }
      st.lx = lx; st.lz = lz; st.rx = rx; st.rz = rz; st.on = true;
      if (c.slip > 0.55 && R() < dt * 30) this.smoke(lx, y + 0.2, lz, c.vx, c.vz, 0.82, 1, 0.8);
    }
  }

  // ------------------------------------------------------------------ per frame
  _pool(x, y, z, yaw, w, len, r, g, b) {
    const i = this.dynCount;
    if (i >= 96) return;
    this.dynCount++;
    _q.setFromAxisAngle(_up, yaw);
    _m.compose(_v.set(x, y, z), _q, _s.set(w, 1, len));
    this.dynPools.setMatrixAt(i, _m);
    this.dynPools.setColorAt(i, _c.setRGB(r, g, b));
  }

  /**
   * cars: every vehicle;  night: 0..1;  cam: camera.  Fills light pools / glows for vehicles.
   */
  update(dt, cars, night, cam, heli) {
    this.time += dt;
    this.night = night;
    const h = this.g.gfx.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    const scale = h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.smokeP.mat.uniforms.uScale.value = scale;
    this.fireP.mat.uniforms.uScale.value = scale;
    this.glows.mat.uniforms.uScale.value = scale;
    this.smokeP.update(dt);
    this.fireP.update(dt);

    const lampK = clamp((night - 0.25) / 0.5, 0, 1);
    this.lampPools.visible = lampK > 0.01;
    this.lampPoolMat.opacity = lampK * 0.85;
    this.dynPools.material.opacity = clamp(night * 1.25, 0, 1) * 0.8;

    // lamps: static glows fade with the night
    const gl = this.glows;
    gl.count = gl.staticCount;
    for (let i = 0; i < gl.staticCount; i++) gl.col[i * 4 + 3] = this.lampOff[i] ? 0 : lampK;

    this.dynCount = 0;
    const carK = clamp((night - 0.15) / 0.45, 0, 1);
    const flashT = this.time * 7;
    let s1 = null, s2 = null, d1 = 1e9, d2 = 1e9;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.inWater || c.sunk || c.wreck) continue;
      const dx = c.x - cam.position.x, dz = c.z - cam.position.z;
      const d2c = dx * dx + dz * dz;
      if (d2c > 240 * 240) continue;
      const y = c.y + 0.62;
      if (carK > 0.01) {
        const brake = c.brake > 0.2 || (c.gas < -0.1 && c.speed > 1) || (c.handbrake > 0.5 && c.speed > 0.5);
        const back = c.gas < -0.1 && c.speed < 0.5;
        if (!back) {
          c.local(c.vis.hx * 0.66, c.vis.hz * 0.97, _o); gl.add(_o.x, y, _o.z, 0.85, 1.0, 0.95, 0.8, carK);
          c.local(-c.vis.hx * 0.66, c.vis.hz * 0.97, _o); gl.add(_o.x, y, _o.z, 0.85, 1.0, 0.95, 0.8, carK);
          c.local(0, c.vis.hz + 6.5, _o);
          this._pool(_o.x, c.y + 0.05, _o.z, c.yaw, 8, 15, 0.9, 0.84, 0.68);
        }
        const tb = brake ? 1 : 0.45;
        c.local(c.vis.hx * 0.68, -c.vis.hz * 0.98, _o); gl.add(_o.x, y + 0.05, _o.z, brake ? 0.75 : 0.45, 1.0, 0.08, 0.05, carK * tb);
        c.local(-c.vis.hx * 0.68, -c.vis.hz * 0.98, _o); gl.add(_o.x, y + 0.05, _o.z, brake ? 0.75 : 0.45, 1.0, 0.08, 0.05, carK * tb);
      }
      if (c.siren && c.spec.bar !== 'white') {
        const on = Math.sin(flashT + c.sirenPhase * 3) > 0;
        c.local(c.vis.hx * 0.5, 0, _o);
        gl.add(_o.x, c.y + c.vis.height + 0.12, _o.z, on ? 1.5 : 0.5, 1.0, on ? 0.1 : 0.12, on ? 0.1 : 1.0, 0.9);
        c.local(-c.vis.hx * 0.5, 0, _o);
        gl.add(_o.x, c.y + c.vis.height + 0.12, _o.z, on ? 0.5 : 1.5, on ? 0.1 : 0.12, on ? 1.0 : 0.1, 0.9, 0.9);
        if (d2c < d1) { d2 = d1; s2 = s1; d1 = d2c; s1 = c; } else if (d2c < d2) { d2 = d2c; s2 = c; }
      }
      if (c.burn > 0) {
        c.local(0, c.vis.hz * 0.55, _o);
        if (R() < dt * 40) this.fire(_o.x, c.y + 0.9, _o.z, 1, 1.1);
        if (R() < dt * 14) this.smoke(_o.x, c.y + 1.4, _o.z, c.vx, c.vz, 0.16, 1, 1.4);
      } else if (c.hp < c.maxHp * 0.35 && !c.dead && R() < dt * 9) {
        c.local(0, c.vis.hz * 0.6, _o);
        this.smoke(_o.x, c.y + 0.9, _o.z, c.vx, c.vz, c.hp < c.maxHp * 0.18 ? 0.2 : 0.6, 1, 0.9);
      }
    }
    gl.commit();
    this.dynPools.count = this.dynCount;
    this.dynPools.instanceMatrix.needsUpdate = true;
    if (this.dynPools.instanceColor) this.dynPools.instanceColor.needsUpdate = true;

    // siren lights follow the two nearest police cars
    const lights = this.sirenLights;
    const k = 0.35 + night * 1.4;
    const place = (light, car, col, phase) => {
      if (!car) { light.intensity = 0; return; }
      light.position.set(car.x, car.y + 2.2, car.z);
      light.color.setHex(col);
      light.intensity = (Math.sin(this.time * 14 + phase) > 0 ? 1 : 0.08) * 55 * k;
    };
    place(lights[0], s1, 0xff2233, 0);
    place(lights[1], s2, 0x2a55ff, Math.PI);

    // player's headlights are a real light
    const pc = this.g.player.car;
    if (pc && carK > 0.01 && !pc.wreck) {
      const s = Math.sin(pc.yaw), c = Math.cos(pc.yaw);
      this.headlight.position.set(pc.x + s * pc.vis.hz * 0.9, pc.y + 0.8, pc.z + c * pc.vis.hz * 0.9);
      this.headlight.target.position.set(pc.x + s * 30, pc.y - 0.5, pc.z + c * 30);
      this.headlight.intensity = 260 * carK;
    } else this.headlight.intensity = 0;

    if (heli && heli.active) {
      this.heliLight.position.set(heli.x, heli.y - 1.5, heli.z);
      this.heliLight.target.position.set(heli.tx, heli.ty, heli.tz);
      this.heliLight.intensity = 900 * clamp(night * 1.6, 0.15, 1);
    } else this.heliLight.intensity = 0;

    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt * 2.4);
      this.flash.intensity = this.flashT * this.flashT * 900;
    } else this.flash.intensity = 0;

    // skid marks fade with age
    const ages = this.skidAge, sc = this.skidCol;
    let any = false;
    for (let i = 0; i < MAX_SKID; i++) {
      const a = ages[i];
      if (a > 60) continue;
      const na = a + dt;
      ages[i] = na;
      if (a <= 60 || this.skidDirty) {
        const al = na < 40 ? 0.5 : 0.5 * (1 - (na - 40) / 20);
        for (let k2 = 0; k2 < 4; k2++) { sc[i * 16 + k2 * 4] = 0.02; sc[i * 16 + k2 * 4 + 1] = 0.02; sc[i * 16 + k2 * 4 + 2] = 0.02; sc[i * 16 + k2 * 4 + 3] = al; }
        any = true;
      }
    }
    if (any || this.skidDirty) {
      this.skidGeo.attributes.position.needsUpdate = true;
      this.skidGeo.attributes.color.needsUpdate = true;
    }
    this.skidDirty = false;
  }
}

export { lerp };
