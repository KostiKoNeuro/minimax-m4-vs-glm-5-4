// "The Comet Job" — the one mission of the demo, and its three twists: the tracker, the hit squad, the burning ferry.
// The whole thing is one coroutine script; each stage is a generator, so a checkpoint can restart from any stage.
import * as THREE from 'three';
import * as A from './assets.js';
import { COMET, PIER } from './config.js';
import { Coroutine, clamp, lerp, damp, easeInOut, fmtTime, fmtMoney, mulberry32, waitUntil } from './util.js';
import { StaticBuilder } from './builder.js';
import { Hunter } from './hunter.js';
import { steerTo, driveSpeed } from './fleet.js';
import { FIXER, MECHANIC } from './people.js';

const STAGES = ['intro', 'impound', 'steal', 'bram', 'ambush', 'pier', 'finale'];
export const START = { x: -32, z: 95, yaw: Math.PI };
const BARGE = { x0: 24, x1: 52, z0: 418, z1: 452, y: 0.3 };
const PIER_START = 338;
const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Vector3();

export class Mission {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.finished = false;
    this.stage = 'idle';
    this.stageIdx = 0;
    this.checkpoint = 0;
    this.co = null;
    this.comet = null;
    this.timer = 0;
    this.hasTimer = false;
    this.elapsed = 0;
    this.failing = false;
    this.failReason = null;
    this.downKind = null;
    this.skipped = false;
    this.bridgeUp = false;
    this.ferryFire = 0;
    this.helpT = 0;
    this.hintT = 0;
    this.routeT = 0;
    this.target = null;
    this.targetBlocked = null;
    this.blip = null;
    this.objHtml = '';
    this.rng = mulberry32(777);
    this.goons = new Hunter(game, { soft: 0.45, dealt: 0.7, speedK: 0.9, seed: 4242, ignoreBridge: true });
    this.goonCars = this.goons.cars;
    this.bram = null;
    this.finaleCops = [];
    this.vince = null;
    this._buildBarge();
    this._buildBeacon();
  }

  // ------------------------------------------------------------------ set pieces
  _buildBarge() {
    const g = this.g, mats = g.mats;
    const { x0, x1, z0, z1, y } = BARGE;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, wid = x1 - x0, len = z1 - z0, zEnd = z1 + 8;
    const B = new StaticBuilder();
    B.box('metal', cx, y - 1.1, (z0 + zEnd) / 2, wid, 2.2, zEnd - z0, 0x232b36, 0, 0, false, 0x59616b);
    B.box('flat', cx, y - 2.6, (z0 + zEnd) / 2, wid - 1.4, 0.8, zEnd - z0 - 1.4, 0x8a2a22, 0, 0, false);
    for (const x of [x0 + 0.2, x1 - 0.2]) B.box('flat', x, y + 0.45, cz, 0.4, 0.9, len, 0x2f3946);
    for (let i = 0; i < 9; i++) B.flat('paint', cx - 8 + i * 2, z0 + 2, cx - 7 + i * 2, z0 + 5, y + 0.02, 0xf2c21c, 0);
    // container wall at the stern (also a backstop for the landing)
    const M = new THREE.Matrix4(), V = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      for (let k = 0; k < 2; k++) {
        const m = A.model('watercraft/cargo-container-' + 'abc'[(i + k) % 3]);
        const s = 1.85, sg = i % 2 ? -1 : 1;
        const bcx = ((m.bbox.min[0] + m.bbox.max[0]) / 2) * s, bcz = ((m.bbox.min[2] + m.bbox.max[2]) / 2) * s;
        M.makeRotationY(i % 2 ? Math.PI : 0);
        M.scale(V.set(s, s, s));
        M.setPosition(x0 + 2 + i * 2.75 - sg * bcx, y + k * 2.42, z1 - 3 - sg * bcz);
        B.addModel('watercraft', m.geometry, M, i, null);
      }
    }
    B.box('flat', cx, y + 2.4, z1 + 4, 9, 4.8, 6, 0xf1f1ee);
    B.box('flat', cx, y + 3.1, z1 + 4, 9.1, 1.1, 6.1, 0x1f4e79);
    B.box('flat', cx + 2, y + 5.6, z1 + 4.6, 2.2, 3.0, 2.2, 0xd43a2f);
    B.box('metal', cx - 2.5, y + 6.4, z1 + 4, 0.2, 5, 0.2, 0xdddddd);
    for (const x of [x0 + 1.2, x1 - 1.2]) {
      for (const z of [z0 + 1.2, z1 - 7]) B.box('metal', x, y + 0.35, z, 0.5, 0.7, 0.5, 0x1a1d22);
      B.box('metal', x - Math.sign(x - cx) * 0.2, y + 2.4, z1 - 6.5, 0.18, 4.8, 0.18, 0xdddddd);
    }
    const group = new THREE.Group();
    for (const m of B.build(mats)) group.add(m);
    const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5.4, 3), toneMapped: false });
    for (const x of [x0 + 1.0, x1 - 1.0]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), lampMat);
      s.position.set(x, y + 4.9, z1 - 6.5);
      group.add(s);
    }
    group.name = 'barge';
    g.gfx.scene.add(group);
    this.barge = { group, dz: 0, v: 0, platform: null, col: null };
  }

  _dock() {
    const b = this.barge, w = this.g.world;
    this._undock();
    b.dz = 0; b.v = 0;
    b.group.visible = true;
    b.group.position.z = 0;
    b.platform = { x0: BARGE.x0, x1: BARGE.x1, z0: BARGE.z0, z1: BARGE.z1, y: BARGE.y };
    w.platforms.push(b.platform);
    b.col = w.addBox(BARGE.x0, BARGE.z1 - 5.6, BARGE.x1, BARGE.z1 - 0.4, 30);
  }

  _undock() {
    const b = this.barge, w = this.g.world;
    if (b.platform) { const i = w.platforms.indexOf(b.platform); if (i >= 0) w.platforms.splice(i, 1); b.platform = null; }
    if (b.col) { w.removeCollider(b.col); b.col = null; }
  }

  _buildBeacon() {
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffc93a, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 28, 1, true), mat);
    col.position.y = 0.5;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 36), new THREE.MeshBasicMaterial({
      color: 0xffd84a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.07;
    grp.add(col, ring);
    grp.visible = false;
    this.g.gfx.scene.add(grp);
    this.beacon = { grp, col, ring, mat, r: 5 };
  }

  // ------------------------------------------------------------------ helpers
  _spawnComet(color, locked) {
    const g = this.g, s = g.world.spots.comet;
    if (this.comet) { g.fleet.remove(this.comet); this.comet = null; }
    this.comet = g.fleet.add('sedan-sports', { x: s.x, z: s.z, yaw: s.yaw, color, mission: true, noDelete: true, locked, hp: 170 });
    return this.comet;
  }

  _spawnBram() {
    const g = this.g;
    if (this.bram) return;
    const person = g.people.take(MECHANIC);
    if (!person) return;
    this.bram = g.peds.npc(person, 235.5, 27.5, 1.2, 'idle');
  }

  _setTarget(pos, label = '', color = '#ffd84a', r = 5, blocked = null) {
    const hud = this.g.hud;
    if (!pos) { this.target = null; this.blip = null; hud.blips.length = 0; hud.setRoute(null); return; }
    this.target = typeof pos === 'function' ? pos : () => pos;
    this.targetBlocked = blocked;
    this.blip = { x: 0, z: 0, color, ring: true, label, r: 4 };
    hud.blips.length = 0;
    hud.blips.push(this.blip);
    this.beacon.r = r;
    this.routeT = 0;
  }

  _objective(html, timer = null) {
    this.objHtml = html;
    this.g.hud.objective(html, timer);
  }

  /** Camera move: from → to while looking from `look` → `lookTo`; every point may be a function for tracking shots. */
  *_cam(shots, skippable = true) {
    const g = this.g;
    const V = (v, out) => { const a = typeof v === 'function' ? v() : v; return out.set(a[0], a[1], a[2]); };
    for (const s of shots) {
      let t = 0;
      while (t < s.dur) {
        const dt = yield;
        t += dt;
        if (skippable && t > 0.6 && g.skipPressed()) { this.skipped = true; return; }
        const k = s.linear ? t / s.dur : easeInOut(t / s.dur);
        V(s.from, _p); V(s.to || s.from, _q); _p.lerp(_q, k);
        V(s.look, _l); V(s.lookTo || s.look, _q); _l.lerp(_q, k);
        g.gfx.setCine(_p, _l, s.fov || 50);
        if (s.fn) s.fn(t, dt);
      }
      if (s.fn) s.fn(s.dur, 0);
    }
  }

  _spawnGoons(n) {
    const g = this.g, w = g.world, p = g.player;
    let cand = w.nodes.filter((nd) => {
      const d = Math.hypot(nd.x - p.x, nd.z - p.z);
      return d > 60 && d < 150 && !g.visible(nd.x, 1, nd.z);
    });
    if (cand.length < n) cand = w.nodes.filter((nd) => { const d = Math.hypot(nd.x - p.x, nd.z - p.z); return d > 60 && d < 170; });
    for (let i = 0; i < n && cand.length; i++) {
      const nd = cand.splice((this.rng() * cand.length) | 0, 1)[0];
      const car = g.fleet.add('suv-luxury', { x: nd.x, z: nd.z, yaw: Math.atan2(p.x - nd.x, p.z - nd.z), color: '#0e1014', mission: true, hp: 180 });
      this.goons.adopt(car);
    }
  }

  _clearGoons() {
    for (const c of this.goonCars.slice()) { this.goons.drop(c); this.g.fleet.remove(c); }
  }

  _burnFerry() {
    const g = this.g, f = g.world.spots.ferry;
    this.ferryFire = 1;
    g.fx.explosion(f.x, 3, f.z);
    g.audio.explosion(f.x, f.z);
    g.gfx.addShake(0.3);
    g.hud.toast('<b>THE FERRY IS BURNING</b> · the barge at Sable Pier is the only way out');
  }

  // ------------------------------------------------------------------ lifecycle
  start() {
    const g = this.g;
    this.active = true;
    this.finished = false;
    this.failing = false;
    this.stageIdx = 0;
    this.checkpoint = 0;
    this.elapsed = 0;
    this._spawnComet(COMET.color, true);
    this._dock();
    this._spawnBram();
    this.co = new Coroutine(this._run());
  }

  /** Test hook: restart from the last checkpoint (Bram's, resprayed Comet, the ambush). */
  jumpToCheckpoint() {
    const g = this.g, p = g.player;
    if (p.car) p.exit(true);
    this.failing = false;
    this.downKind = null;
    g.hud.screen('wasted', false);
    this.checkpoint = 1;
    this.restore();
    this.co = new Coroutine(this._run());
  }

  /** Pause-menu "restart mission": back to the very beginning, without the intro. */
  restart() {
    const g = this.g, p = g.player;
    this.failing = false;
    this.downKind = null;
    g.hud.screen('wasted', false);
    this._restoreWorld();
    this.checkpoint = 0;
    this.stageIdx = 1;
    this._spawnComet(COMET.color, true);
    p.health = 100; p.alive = true;
    p.teleport(START.x, START.z, START.yaw);
    this.co = new Coroutine(this._run());
  }

  _restoreWorld() {
    const g = this.g, w = g.world, hud = g.hud;
    this._clearGoons();
    g.police.frozen = false;
    g.police.clear();
    w.setBridge(0, 0.2);
    this.bridgeUp = false;
    this.ferryFire = 0;
    this.hasTimer = false;
    this.skipped = false;
    this._setTarget(null);
    this._objective('');
    for (const c of this.finaleCops) g.fleet.remove(c);
    this.finaleCops.length = 0;
    g.timeScale = 1;
    hud.help('');
  }

  /** Player went down: the mission shows WASTED / BUSTED and then rewinds to the last checkpoint. */
  playerDown(kind) {
    const g = this.g;
    if (this.failing || !this.active) return;
    this.downKind = kind;
    g.stats[kind]++;
    g.police.frozen = true;                   // nobody keeps shooting at the BUSTED card
    g.hud.wasted(kind === 'busted' ? 'BUSTED' : 'WASTED', this.checkpoint
      ? 'Bram bailed you out. The Comet is back at the shop.'
      : 'The Comet is still sitting in the impound.');
    g.audio.wasted();
    this.fail(null);
  }

  fail(reason) {
    if (this.failing || !this.active || this.finished) return;
    this.failing = true;
    this.failReason = reason;
    this.co = new Coroutine(this._fail());
  }

  *_fail() {
    const g = this.g, hud = g.hud;
    g.beginCutscene();
    if (this.failReason) { hud.bigtitle('MISSION FAILED', this.failReason, true, 3.4); g.audio.wasted(); }
    yield 2.8;
    hud.fade(true);
    yield 1.1;
    hud.screen('wasted', false);
    this.restore();
    yield 0.5;
    hud.fade(false);
    g.endCutscene();
    this.failing = false;
    this.downKind = null;
    this.co = new Coroutine(this._run());
  }

  restore() {
    const g = this.g, p = g.player;
    this._restoreWorld();
    if (p.car) p.exit(true);
    if (this.downKind) {
      // patched up and released: the hospital for a wreck, the precinct for an arrest
      const busted = this.downKind === 'busted';
      const s = busted ? g.world.spots.impound : g.world.spots.hospital;
      p.health = 100; p.alive = true;
      p.teleport(s.x, s.z + (busted ? 0 : 3), busted ? Math.PI : 0);
    }
    if (this.checkpoint === 0) {
      this._spawnComet(COMET.color, true);
      this.stageIdx = 1;
    } else {
      const s = g.world.spots.respray;
      const c = this._spawnComet(COMET.respray, false);     // the new car: the old one has just been removed
      c.place(s.x, s.z, 0, g.world);
      p.health = 100; p.alive = true;
      g.police.immune = true;
      p.enter(c);
      g.police.immune = false;
      this.stageIdx = 4;
    }
  }

  // ------------------------------------------------------------------ the script
  *_run() {
    for (let i = this.stageIdx; i < STAGES.length; i++) {
      this.stageIdx = i;
      this.stage = STAGES[i];
      yield* this['_' + STAGES[i]]();
      if (this.failing || this.finished) return;
    }
  }

  *_intro() {
    const g = this.g, hud = g.hud, p = g.player;
    g.beginCutscene();
    hud.show(true);
    this.skipped = false;
    p.person.play('holding-right');
    hud.bigtitle('PORT SABLE', '19:24 · the night shift', false, 4.2);
    hud.say('VINCE', 'Juno. You still owe me for the boat.', 3.8);
    yield* this._cam([
      { dur: 4.4, from: [-250, 120, 330], to: [-170, 84, 250], look: [0, 20, 0], lookTo: [20, 30, -20], fov: 50 },
      { dur: 3.6, from: [-29.2, 1.75, 88.6], to: [-30.6, 1.55, 91.0], look: [-32, 1.45, 95], fov: 42,
        fn: (t) => { if (t > 0 && t < 0.1) hud.say('JUNO', 'I owe you a boat. Not a favour.', 3.4); } },
      { dur: 4.6, from: [-25, 15, -41], to: [-13, 8, -31], look: [0, 0.8, -19], fov: 46,
        fn: (t) => { if (t > 0 && t < 0.1) hud.say('VINCE', "The orange Comet GT the cops pulled off the beach. It's parked in their own yard on 9th — unlocked, because who steals from the police?", 4.4); } },
      { dur: 4.4, from: [225, 13, 57], to: [230, 7, 47], look: [243, 1.5, 30], fov: 46,
        fn: (t) => { if (t > 0 && t < 0.1) hud.say('VINCE', "Bram's across the canal will make it a different car. Take whatever wheels you like — this town doesn't lock its doors.", 4.2); } },
    ]);
    g.endCutscene();
    p.person.play('idle');
    hud.say('', '', 0.01);
    hud.bigtitle('THE COMET JOB', 'steal it · lose them · deliver it', false, 3.6);
    hud.help('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump<br>'
      + '<kbd>F</kbd> steal any car · <kbd>Space</kbd> handbrake<br><kbd>C</kbd> camera · <kbd>R</kbd> radio · <kbd>M</kbd> map');
    this.helpT = 22;
  }

  *_impound() {
    const g = this.g, p = g.player, hud = g.hud, c = this.comet, s = g.world.spots.impound;
    this._setTarget({ x: s.x, z: s.z }, 'P', '#ffd84a', 6);
    this._objective('<b>THE COMET JOB</b> Steal any car and drive to the police impound on 9th Street');
    let hintT = 0;
    while (Math.hypot(p.x - c.x, p.z - c.z) > 16) {
      const dt = yield;
      hintT += dt;
      if (!p.car && hintT > 14) { hintT = -60; hud.toast('Walk up to any car and press <kbd>F</kbd> to steal it'); }
    }
  }

  *_steal() {
    const g = this.g, p = g.player, hud = g.hud, c = this.comet;
    c.locked = false;
    this._setTarget(() => ({ x: c.x, z: c.z }), '★', '#ff7a2a', 3.2);
    this._objective('<b>THE COMET JOB</b> Get in the orange Comet GT');
    yield* waitUntil(() => p.car === c);
    g.audio.alarm(3.2);
    g.police.setWanted(2, true);
    hud.toast('<b>TRACKER ALARM</b> · the impound knows exactly where you are');
    hud.say('VINCE', "That alarm is the tracker. Two stars before you've left the yard — go, go, go!", 4);
    yield 1.2;
  }

  *_bram() {
    const g = this.g, p = g.player, c = this.comet, s = g.world.spots.respray;
    this._setTarget({ x: s.x, z: s.z }, 'B', '#3fa7d6', 5);
    this._objective('<b>THE COMET JOB</b> Drive the Comet across the canal to Bram\'s Body &amp; Paint in Old Town');
    yield* waitUntil(() => p.car === c && Math.hypot(c.x - s.x, c.z - s.z) < 6 && Math.abs(c.speed) < 5);
    yield* this._respray();
    this.checkpoint = 1;
  }

  *_respray() {
    const g = this.g, c = this.comet, hud = g.hud;
    g.beginCutscene();
    g.police.frozen = true;
    for (const o of g.police.cars) { o.gas = 0; o.brake = 1; o.handbrake = 1; }
    this._setTarget(null);
    this._objective('');
    hud.say('BRAM', "Hold still. This'll sting.", 2.4);
    const a = [c.x - 7.5, c.y + 2.4, c.z + 6.5], b = [c.x + 6.5, c.y + 1.7, c.z + 7.5];
    let sprayed = false, painted = false, t = 0;
    while (t < 5.2) {
      const dt = yield;
      t += dt;
      c.gas = 0; c.brake = 1; c.handbrake = 1; c.steerIn = 0;
      const k = easeInOut(t / 5.2);
      g.gfx.setCine(_p.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)), _l.set(c.x, c.y + 0.8, c.z), 46);
      if (t > 1.0 && !sprayed) { sprayed = true; g.audio.spray(2.6); }
      if (t > 1.0 && t < 3.8) {
        const ang = t * 9;
        g.fx.spray(c.x + Math.cos(ang) * 1.1, c.y + 0.9, c.z + Math.sin(ang) * 2.2, COMET.respray);
        g.fx.spray(c.x - Math.cos(ang) * 1.1, c.y + 0.6, c.z - Math.sin(ang) * 2.2, COMET.color);
      }
      if (t > 2.8 && !painted) { painted = true; c.setColor(COMET.respray); g.audio.blip(1320, 0.12); }
    }
    g.fx.sparkle(c.x, c.y + 1.2, c.z);
    c.hp = c.maxHp;
    c.gas = 0; c.brake = 0; c.handbrake = 0;
    g.police.frozen = false;
    g.police.clear();
    g.endCutscene();
    hud.toast('<b>RESPRAYED</b> · the police band is wiped — you are a yellow car now');
  }

  *_ambush() {
    const g = this.g, hud = g.hud;
    this.checkpoint = 1;
    g.police.clear();
    g.audio.phone();
    hud.say('BRAM', "Paint's fresh. But that thing had a tracker in it — I pulled it out. Somebody wanted that car followed.", 5.5);
    yield 6;
    hud.say('VINCE', 'Juno. Change of plan. The tracker was never mine — the buyer planted it, and the buyer just sold you out.', 5.5);
    yield 3.8;
    this._spawnGoons(3);
    hud.toast('<b>HIT SQUAD</b> · three black SUVs want the Comet');
    hud.say('VINCE', "Three black SUVs, closing fast. They want the car and they are not going to ask.", 5);
    this.timer = 270;
    this.hasTimer = true;
    this._objective('<b>THE COMET JOB</b> Get the Comet to the barge at Sable Pier <span class="timer"></span>', this.timer);
    yield 9;
    g.police.setWanted(3, true);
    hud.say('VINCE', "And somebody just called the cops. Three stars. Outrun them, outlast them — I don't care which.", 5.2);
    yield 6.5;
    this._burnFerry();
    hud.say('VINCE', "The ferry's on fire. There's a cargo barge tied up at Sable Pier — it's the last boat out of Port Sable tonight.", 6);
    yield 6.2;
    hud.say('VINCE', 'The drawbridge is going up. Hit the gap flat out or go around — just get to that pier.', 5);
    const w = g.world;
    this._setTarget({ x: 38, z: 372 }, '⚓', '#ffd84a', 6, (a, b) => {
      const na = w.byId[a], nb = w.byId[b];
      return (na.i === 7 || nb.i === 7) && na.j !== 8;
    });
  }

  *_pier() {
    const p = this.g.player, c = this.comet;
    while (!(p.car === c && c.z > PIER_START && c.x > PIER.x0 && c.x < PIER.x1)) yield;
    yield* this._finale();
  }

  *_finale() {
    const g = this.g, p = g.player, w = g.world, hud = g.hud, c = this.comet, b = this.barge;
    g.beginCutscene();
    g.police.frozen = true;
    for (const o of g.police.cars) { o.gas = 0; o.brake = 1; o.handbrake = 1; }
    for (const o of this.goonCars) { o.gas = 0; o.brake = 1; o.handbrake = 1; }
    this._setTarget(null);
    this._objective('');
    this.hasTimer = false;
    hud.say('VINCE', 'The barge! Aim for the ramp — the pier dive!', 3);
    for (const [x, z, yaw] of [[26, 350, 0.25], [50, 353, -0.25]]) {
      const pc = g.fleet.add('police', { x, z, yaw, noDelete: true });
      pc.siren = true; pc.occupied = true;
      this.finaleCops.push(pc);
    }

    // ---- the run-up and the jump (real physics, scripted hands)
    let t = 0, air = false, landed = false;
    const track = () => [c.x, c.y + 0.7, c.z];
    while (!landed && t < 9) {
      const dt = yield;
      t += dt;
      if (c.inWater || c.sunk || c.dead) this._rescueToBarge();
      driveSpeed(c, 21);
      c.steerIn = clamp(steerTo(c, 38, 445), -1, 1);
      if (!air && !c.grounded && c.z > 410) { air = true; g.timeScale = 0.35; }
      if (air && c.grounded) { landed = true; g.timeScale = 1; }
      if (c.z < 400) g.gfx.chase({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, speed: c.speed, vmax: 30 }, dt, { dist: 1.25, height: 1.15 });
      else g.gfx.setCine(_p.set(51, 3.4, 421), _l.set(c.x, c.y + 0.8, c.z), 44);
    }
    g.timeScale = 1;
    if (!landed) this._rescueToBarge();
    g.gfx.addShake(0.8);
    g.audio.thump(1, c.x, c.z);
    g.fx.sparks(c.x, c.y + 0.2, c.z, 16);
    hud.say('', '', 0.01);

    // ---- roll to a stop on the deck
    t = 0;
    while (Math.abs(c.speed) > 0.4 && t < 4) {
      const dt = yield;
      t += dt;
      c.gas = 0; c.brake = 1; c.handbrake = 1; c.steerIn = 0;
      g.gfx.setCine(_p.set(30, 5.2, 447), _l.set(c.x, c.y + 0.8, c.z), 48);
    }
    c.gas = 0; c.brake = 1; c.handbrake = 1; c.steerIn = 0;
    c.occupied = true;                      // keep it awake while the barge carries it
    b.v = 0.2;
    const shift = (dt) => {
      b.v = damp(b.v, 5.5, 0.55, dt);
      b.dz += b.v * dt;
      b.group.position.z = b.dz;
      if (b.platform) { b.platform.z0 = BARGE.z0 + b.dz; b.platform.z1 = BARGE.z1 + b.dz; }
      c.z += b.v * dt;
      c.vx = 0; c.vz = 0;
    };

    // ---- cast off: the cops get to the pier just in time to watch
    hud.say('VINCE', 'Cast off! Let them watch.', 3);
    t = 0;
    while (t < 4.5) {
      const dt = yield;
      t += dt;
      shift(dt);
      const k = easeInOut(t / 4.5);
      g.gfx.setCine(_p.set(lerp(46, 52, k), lerp(6, 13, k), lerp(410, 402, k)), _l.set(38, 2.2, 430 + b.dz), 50);
    }

    // ---- the twist
    p.exit(true);
    p.person.tilt = 0; p.person.roll = 0; p.person.sink = 0;
    const jx = c.x - 2.4, jz = c.z + 0.6;
    p.x = jx; p.z = jz; p.y = BARGE.y; p.yaw = Math.PI; p.vx = p.vz = 0;
    p.person.play('idle', { restart: true, fade: 0 });
    p.person.place(jx, BARGE.y, jz, Math.PI);
    this.vince = g.people.take(FIXER);
    const vx = c.x - 1.2, vz0 = c.z - 8.5, vz1 = c.z - 2.4;
    if (this.vince) {
      this.vince.tilt = 0; this.vince.roll = 0; this.vince.sink = 0;
      this.vince.place(vx, BARGE.y, vz0, 0);
      this.vince.play('walk');
    }
    const cam = (k) => [_p.set(c.x - 3.6 - k * 2, BARGE.y + 1.7 + k * 3.5, c.z + 5.4 + k * 6), _l.set(c.x - 1.5, BARGE.y + 1.25, c.z - 2.5)];
    const say = (who, text, dur) => { hud.say(who, text, dur); g.audio.chatter(); };
    let tv = 0;
    const walkV = (dt) => {
      tv += dt;
      const vz = lerp(vz0, vz1, clamp(tv / 2.6, 0, 1));
      if (this.vince) {
        if (tv < 2.6) this.vince.play('walk'); else this.vince.play('idle');
        this.vince.place(vx, BARGE.y, vz, 0);
        this.vince.update(dt);
      }
    };
    t = 0;
    while (t < 2.8) {
      const dt = yield;
      t += dt;
      shift(dt);
      walkV(dt);
      p.person.place(jx, BARGE.y, jz, Math.PI);
      p.person.update(dt);
      g.gfx.setCine(...cam(t / 16), 40);
    }
    say('VINCE', 'You drove like someone who wants a job. The Comet was the audition.', 4.4);
    let line = 0;
    const lines = [
      ['JUNO', 'You set me up. The cops, the SUVs, the burning ferry.', 4.2],
      ['VINCE', 'And you still made it. Welcome to the Syndicate, Juno.', 4.4],
      ['JUNO', 'Does the job come with a car?', 2.8],
      ['VINCE', 'Better. It comes with the city.', 3.6],
    ];
    let lt = 0;
    while (line < lines.length) {
      const dt = yield;
      lt += dt;
      shift(dt);
      walkV(dt);
      p.person.place(jx, BARGE.y, jz, Math.PI);
      p.person.update(dt);
      const k = clamp(t / 16, 0, 1);
      g.gfx.setCine(...cam(k), lerp(40, 48, k));
      t += dt;
      if (lt >= lines[line][2] + 0.35) {
        line++;
        lt = 0;
        if (line < lines.length) say(lines[line][0], lines[line][1], lines[line][2]);
      }
    }
    yield 0.8;
    hud.fade(true);
    yield 1.3;
    g.endCutscene();
    this.finished = true;
    this.active = false;
    if (this.vince) { g.people.release(this.vince); this.vince = null; }
    g.money += 25000;
    g.showEnding('MISSION PASSED', [
      ['Time', fmtTime(this.elapsed)],
      ['Cars stolen', String(g.stats.stolen)],
      ['Top wanted level', '★'.repeat(g.stats.maxStars) + '☆'.repeat(5 - g.stats.maxStars)],
      ['Wasted / Busted', g.stats.wasted + ' / ' + g.stats.busted],
      ['Stunt jumps', String(g.stats.jumps)],
      ['Payout', fmtMoney(g.money)],
    ], '<b>THE FULL GAME</b> — Port Sable opens up: three more districts, twelve jobs, a weapons cabinet, a marina, '
      + 'and the rest of the Syndicate\'s ledger. You just drove the audition.');
  }

  /** Safety net for the finale: put the Comet on the barge whatever happened. */
  _rescueToBarge() {
    const c = this.comet, w = this.g.world;
    c.inWater = false; c.sunk = false; c.dead = false; c.wreck = false; c.burn = 0;
    c.hp = c.maxHp;
    c.place(38, 432, 0, w);
    c.y = BARGE.y + 0.02;
    c.vy = 0;
    c.grounded = true;
  }

  /** After the ending: the Comet and the barge are gone, Juno is back on the pier road with a company car. */
  freeRoam() {
    const g = this.g, p = g.player;
    this._restoreWorld();
    if (this.comet) { g.fleet.remove(this.comet); this.comet = null; }
    this._undock();
    this.barge.group.visible = false;
    this.barge.dz = 0; this.barge.v = 0;
    if (p.car) p.exit(true);
    p.health = 100; p.alive = true;
    p.teleport(38, 331, 0);
    g.fleet.add('suv-luxury', { x: 45, z: 331, yaw: Math.PI / 2, color: '#0e1014' });
    g.hud.toast('<b>FREE ROAM</b> · Vince left a company car on the pier road');
    this._objective('<b>FREE ROAM</b> The city is yours: steal anything, try the stunt ramps, see how long you last at five stars');
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    if (!this.active) return;
    const g = this.g, hud = g.hud, p = g.player, c = this.comet, w = g.world;
    if (!g.cutscene) this.elapsed += dt;
    if (this.co) this.co.update(dt);
    if (!this.active) return;

    if (this.helpT > 0 && !g.cutscene) { this.helpT -= dt; if (this.helpT <= 0) hud.help(''); }

    // checks that can fail the mission
    if (!this.failing && !g.cutscene) {
      if (c && this.stageIdx >= 2 && this.stageIdx <= 5 && (c.dead || c.wreck || c.inWater || c.sunk)) {
        this.fail(c.inWater || c.sunk ? 'The Comet is at the bottom of the water' : 'The Comet is toast');
      } else if (this.hasTimer) {
        this.timer -= dt;
        if (this.timer <= 0) this.fail('The barge left without you');
      } else if (this.stageIdx >= 3 && this.stageIdx <= 5 && p.car === c && !this.bridgeUp
        && Math.hypot(p.x - w.bridge.x, p.z - w.bridge.z) < 175) {
        this.bridgeUp = true;
        w.setBridge(0.3, 0.07);
        g.audio.alarm(1.4);
        hud.toast('<b>DRAWBRIDGE RISING</b> · hit the gap flat out or go around');
      }
      if (!this.failing && this.stageIdx >= 3 && this.stageIdx <= 5 && p.car && p.car !== c) {
        this.hintT += dt;
        if (this.hintT > 3) { this.hintT = -40; hud.toast('They only want the Comet GT — get back in it'); }
      } else this.hintT = Math.max(0, this.hintT - dt);
    }

    // target marker, blip and GPS
    const bc = this.beacon;
    if (this.target && this.blip) {
      const t = this.target();
      this.blip.x = t.x; this.blip.z = t.z;
      this.routeT -= dt;
      if (this.routeT <= 0) { this.routeT = 0.5; hud.setRoute(t, this.targetBlocked); }
      bc.grp.visible = !g.cutscene;
      bc.grp.position.set(t.x, w.heightAt(t.x, t.z), t.z);
      bc.col.scale.set(bc.r, 26, bc.r);
      bc.ring.scale.setScalar(bc.r);
      bc.mat.opacity = 0.16 + 0.07 * Math.sin(g.time * 3);
    } else bc.grp.visible = false;

    if (this.hasTimer && this.objHtml && !this.failing) hud.objective(this.objHtml, this.timer);

    if (this.ferryFire > 0 && !g.cutscene) {
      const f = w.spots.ferry, r = this.rng;
      if (r() < dt * 40) g.fx.fire(f.x + (r() - 0.5) * 12, 1.4 + r() * 2.4, f.z + (r() - 0.5) * 34, 1, 2.6);
      if (r() < dt * 14) g.fx.smoke(f.x + (r() - 0.5) * 8, 6 + r() * 2, f.z + (r() - 0.5) * 30, 2.5, 0, 0.22, 1, 4.5);
    }
  }
}
