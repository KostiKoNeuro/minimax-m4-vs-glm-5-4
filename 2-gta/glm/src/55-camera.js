// ---------------------------------------------------------------------------
// Camera: orbit on foot (player keeps their own heading), chase in cars, cutscenes, shake
// ---------------------------------------------------------------------------
const Camera = {
  yaw: PI, pitch: 0.2, mode: 'foot', shakeAmp: 0, fov: 58, dist: 5.4, distTarget: 5.4, lookHold: 0,
  pos: new THREE.Vector3(200, 2.7, 147.3), look: new THREE.Vector3(200, 1.5, 142),
  cine: null, rumble: 0, _camYaw: PI,
  init() { Render.camera.fov = this.fov; Render.camera.updateProjectionMatrix(); },
  shakeBy(a) { this.shakeAmp = Math.min(1.5, this.shakeAmp + a); },
  // cutscene: move the camera from -> to over dur seconds, looking at a point or a function
  cutscene(setup) {
    this.cine = { t: 0, dur: setup.dur || 3, from: setup.from.clone(), to: (setup.to || setup.from).clone(), look: setup.look, onDone: setup.onDone };
    this.mode = 'cine';
    if (typeof HUD !== 'undefined') HUD.setCine(true);
  },
  endCutscene() {
    const c = this.cine; this.cine = null; this.mode = Player.driving ? 'chase' : 'foot';
    if (typeof HUD !== 'undefined') HUD.setCine(false);
    // snap the gameplay camera behind the player so the first frame after a cutscene is never inside a wall
    if (!Player.driving) this.snapBehind(); else this._camYaw = Player.car.ry + PI;
    if (c && c.onDone) c.onDone();
  },
  // place the on-foot camera directly behind the player's heading (used after cutscenes / respawns)
  snapBehind() {
    this.yaw = Player.ry; this.pitch = 0.2; this.dist = this.distTarget = 5.4; // camera sits behind the heading: pos = look - (sin yaw, cos yaw) * d
    const cp = Math.cos(this.pitch), spp = Math.sin(this.pitch);
    this.pos.set(Player.x - Math.sin(this.yaw) * cp * this.dist, Player.y + 1.45 + spp * this.dist, Player.z - Math.cos(this.yaw) * cp * this.dist);
    this.look.set(Player.x, Player.y + 1.25, Player.z);
    this.pullIn();
  },
  update(dt) {
    const cam = Render.camera;
    const sp = Player.driving && Player.car ? Math.hypot(Player.car.vx, Player.car.vz) : 0;
    // speed widens the field of view a little
    const fovT = Player.driving ? 58 + clamp(sp / 40, 0, 1) * 14 : 58 + (Player.sprint && !Player.driving ? 5 : 0);
    this.fov = damp(this.fov, fovT, 3, dt);
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    // shake decays; amplitude is squared so small hits stay subtle
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 2.2);
    const shakeAmp = this.shakeAmp * this.shakeAmp * 0.6;

    if (this.mode === 'cine' && this.cine) {
      const c = this.cine; c.t += dt;
      const f = clamp(c.t / c.dur, 0, 1), k = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      cam.position.lerpVectors(c.from, c.to, k);
      const L = typeof c.look === 'function' ? c.look() : c.look;
      cam.lookAt(L.x, L.y, L.z);
      if (c.t >= c.dur) this.endCutscene();
      return;
    }

    if (Player.driving && Player.car) {
      const c = Player.car;
      const fx = Math.sin(c.ry), fz = Math.cos(c.ry);
      const height = 2.4 + c.height * 0.5, dist = 6.2 + c.halfL * 1.3;
      // camera yaw follows the car heading from behind; the mouse can look around and it swings back
      const behind = c.ry + PI;
      // mouse look swings the camera around the car; it swings back once you stop moving the mouse
      if (Input.locked && Math.abs(Input.mouseDX) > 0) { this._camYaw -= Input.mouseDX * 0.0025; this.lookHold = 1.6; }
      const rate = this.lookHold > 0 ? 0.6 : 4.5; this.lookHold = Math.max(0, this.lookHold - dt);
      this._camYaw = this._camYaw + wrapAngle(behind - this._camYaw) * (1 - Math.exp(-rate * dt));
      const tx = c.x + Math.sin(this._camYaw) * dist, tz = c.z + Math.cos(this._camYaw) * dist;
      this.pos.x = damp(this.pos.x, tx, 9, dt); this.pos.y = damp(this.pos.y, c.y + height, 7, dt); this.pos.z = damp(this.pos.z, tz, 9, dt);
      const lx = c.x + fx * 5 + c.vx * 0.08, lz = c.z + fz * 5 + c.vz * 0.08;
      this.look.x = damp(this.look.x, lx, 12, dt); this.look.y = damp(this.look.y, c.y + 1.1, 9, dt); this.look.z = damp(this.look.z, lz, 12, dt);
      this.rumble = clamp(sp / 30, 0, 1) * 0.02;
    } else {
      if (Input.wheel) this.distTarget = clamp(this.distTarget + Input.wheel * 0.6, 2.6, 9);
      this.dist = damp(this.dist, this.distTarget, 8, dt);
      const cp = Math.cos(this.pitch), spp = Math.sin(this.pitch), d = this.dist;
      const tx = Player.x - Math.sin(this.yaw) * cp * d, tz = Player.z - Math.cos(this.yaw) * cp * d, ty = Player.y + 1.45 + spp * d;
      this.pos.x = damp(this.pos.x, tx, 14, dt); this.pos.y = damp(this.pos.y, ty, 12, dt); this.pos.z = damp(this.pos.z, tz, 14, dt);
      this.look.x = damp(this.look.x, Player.x, 16, dt); this.look.y = damp(this.look.y, Player.y + 1.25, 14, dt); this.look.z = damp(this.look.z, Player.z, 16, dt);
      this.rumble = 0;
    }
    this.pullIn();
    // when the camera is jammed right against the car (wall behind), go over the car instead of inside it
    if (Player.driving && Player.car) {
      const c = Player.car; const dd = Math.hypot(this.pos.x - c.x, this.pos.z - c.z);
      if (dd < 2.6) {
        const bx = c.x + Math.sin(this._camYaw) * 1.6, bz = c.z + Math.cos(this._camYaw) * 1.6;
        const gy = World.groundY(bx, bz);
        this.pos.x = damp(this.pos.x, bx, 12, dt); this.pos.z = damp(this.pos.z, bz, 12, dt);
        this.pos.y = Math.max(this.pos.y, damp(this.pos.y, Math.max(c.y + 2.6, gy + 2.6), 10, dt));
      }
    }
    // never below the ground (or under the pier)
    const gy = World.groundY(this.pos.x, this.pos.z) + 0.45; if (this.pos.y < gy) this.pos.y = gy;
    cam.position.copy(this.pos);
    cam.position.x += (Math.random() - 0.5) * shakeAmp; cam.position.y += (Math.random() - 0.5) * shakeAmp + this.rumble * Math.sin(Game.time * 30);
    cam.lookAt(this.look);
    cam.rotateZ(Player.driving && Player.car ? -Player.car.steer * clamp(sp / 15, 0, 1) * 0.035 : 0);
  },
  // keep the camera out of buildings: march from the look point toward the camera and stop at the first wall
  pullIn() {
    // when driving, measure from the car body (not the look-ahead point) so the camera stays behind the car
    const L = this.look;
    const ox = Player.driving && Player.car ? Player.car.x : L.x, oy = Player.driving && Player.car ? Player.car.y + 1.1 : L.y, oz = Player.driving && Player.car ? Player.car.z : L.z;
    const dx = this.pos.x - ox, dy = this.pos.y - oy, dz = this.pos.z - oz;
    const len = Math.hypot(dx, dy, dz); if (len < 0.5) return;
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, x = L.x + dx * t, y = L.y + dy * t, z = L.z + dz * t;
      const q = queryStatic(x - 0.3, z - 0.3, x + 0.3, z + 0.3);
      let hit = false;
      for (const s of q.solids) if ((s.kind === 'building' || s.kind === 'door') && y > s.y0 && y < s.y1 && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) { hit = true; break; }
      if (hit) { const t2 = Math.max(0.3, (i - 1) / steps); this.pos.set(ox + dx * t2, oy + dy * t2 + 0.25, oz + dz * t2); return; }
    }
  },
};
