// Renderer, post-processing, chase / on-foot camera, follow lights.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { clamp, damp, lerp, wrapPi, angDiff, smooth } from './util.js';

export class Gfx {
  constructor(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer = r;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.setSize(window.innerWidth, window.innerHeight, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 2400);
    this.camera.position.set(0, 60, 120);

    this.composer = new EffectComposer(r);
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.42, 0.55, 0.9);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.usePost = true;
    this.quality = 2;

    window.addEventListener('resize', () => this.resize());
    this.shake = 0;
    this._look = new THREE.Vector3();
    this._t = 0;
    this.cine = null;             // { pos:Vector3, look:Vector3, fov } overrides the gameplay camera
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(q) {
    this.quality = q;
    const pr = q >= 2 ? Math.min(window.devicePixelRatio || 1, 1.5) : q === 1 ? 1 : 0.75;
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = q >= 1;
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.resize();
  }

  addShake(a) { this.shake = Math.min(1.2, this.shake + a); }

  /**
   * Chase camera.  target: {x,y,z,yaw,speed,vmax};  dt seconds.
   * The camera trails behind the heading, swings out a little in turns and pulls back with speed.
   */
  chase(target, dt, opts = {}) {
    const cam = this.camera;
    const sp = Math.abs(target.speed || 0);
    const k = clamp(sp / (target.vmax || 30), 0, 1.2);
    const dist = lerp(6.4, 8.6, k) * (opts.dist || 1) + (opts.extra || 0);
    const height = lerp(2.5, 2.9, k) * (opts.height || 1);
    const yawT = target.yaw + (target.reverse ? Math.PI : 0);
    if (this._camYaw === undefined) this._camYaw = yawT;
    this._camYaw += angDiff(this._camYaw, yawT) * (1 - Math.exp(-(opts.rate || 4.2) * dt));
    const yw = this._camYaw;
    // pull the camera in when a building or wall stands between it and the car
    let kk = 1;
    if (opts.blocked) {
      while (kk > 0.3) {
        const bx = target.x - Math.sin(yw) * dist * kk, bz = target.z - Math.cos(yw) * dist * kk;
        if (!opts.blocked(target.x, target.z, bx, bz)) break;
        kk -= 0.12;
      }
    }
    this._camK = damp(this._camK ?? 1, kk, kk < (this._camK ?? 1) ? 14 : 3, dt);
    const bd = dist * this._camK;
    const bx = target.x - Math.sin(yw) * bd, bz = target.z - Math.cos(yw) * bd;
    const by = Math.max(target.y + height * lerp(0.75, 1, this._camK), (opts.floor ?? -1e9) + 0.6);
    cam.position.set(bx, by, bz);
    this._look.set(target.x + Math.sin(yw) * 3.5, target.y + 1.25, target.z + Math.cos(yw) * 3.5);
    const fov = lerp(60, 74, k) + (opts.fov || 0);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = damp(cam.fov, fov, 5, dt); cam.updateProjectionMatrix(); }
    this._applyShake(dt);
    cam.lookAt(this._look);
  }

  /** Free look-around camera used on foot (yaw/pitch driven by the mouse). */
  orbit(tx, ty, tz, yaw, pitch, dist, dt) {
    const cam = this.camera;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    cam.position.set(tx - Math.sin(yaw) * cp * dist, ty + sp * dist + 0.4, tz - Math.cos(yaw) * cp * dist);
    this._look.set(tx, ty, tz);
    if (Math.abs(cam.fov - 62) > 0.05) { cam.fov = 62; cam.updateProjectionMatrix(); }
    this._applyShake(dt);
    cam.lookAt(this._look);
  }

  /** Place the camera directly (cutscenes, title screen). */
  setCine(pos, look, fov) {
    if (!pos) { this.cine = null; return; }
    this.cine = { pos, look, fov: fov || 50 };
  }

  applyCine(dt) {
    if (!this.cine) return false;
    const cam = this.camera, c = this.cine;
    cam.position.copy(c.pos);
    if (Math.abs(cam.fov - c.fov) > 0.05) { cam.fov = c.fov; cam.updateProjectionMatrix(); }
    cam.lookAt(c.look);
    return true;
  }

  _applyShake(dt) {
    if (this.shake > 0.001) {
      this._t += dt * 40;
      const s = this.shake * 0.35;
      this.camera.position.x += Math.sin(this._t * 1.3) * s;
      this.camera.position.y += Math.sin(this._t * 1.7 + 1) * s * 0.7;
      this.camera.position.z += Math.cos(this._t * 1.1 + 2) * s;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
  }

  render(sky, night) {
    this.renderer.toneMappingExposure = sky.exposure;
    this.bloom.strength = lerp(0.16, 0.5, night);
    this.bloom.threshold = lerp(1.0, 0.82, night);
    this.renderer.info.reset();
    if (this.usePost) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

export { smooth };
