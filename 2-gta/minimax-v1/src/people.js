// Animated characters: one tiny wrapper around the Kenney mini-character rig (shared skeleton, merged mesh).
import * as THREE from 'three';
import * as A from './assets.js';
import { clamp } from './util.js';

export const HERO = 'character-female-c';
export const FIXER = 'character-male-d';
export const MECHANIC = 'character-worker';
export const COP = 'character-male-c';
export const GOONS = ['character-male-a', 'character-male-f'];
export const PED_MODELS = [
  'character-female-a', 'character-female-b', 'character-female-d', 'character-female-e', 'character-female-f',
  'character-male-b', 'character-male-e', 'character-male-g', 'character-male-a', 'character-male-f',
];
export const CHAR_SCALE = A.KIT_SCALE.chars;
/** Ground speed (m/s) each locomotion clip was authored for; used to keep feet from skating. */
const CLIP_SPEED = { walk: 1.5, sprint: 4.6, crouch: 1.0 };

export async function preloadCharacters() {
  const names = [...new Set([HERO, FIXER, MECHANIC, COP, ...GOONS, ...PED_MODELS])];
  await Promise.all(names.map((n) => A.charModel(n)));
  A.setCharTexture(A.tex('chars'));
}

export class Person {
  constructor(inst, scene) {
    this.root = inst.root;
    this.mixer = inst.mixer;
    this.actions = inst.actions;
    this.bones = inst.bones;
    this.name = inst.name;
    this.root.scale.setScalar(CHAR_SCALE);
    this.root.rotation.order = 'YXZ';
    scene.add(this.root);
    this.cur = null;
    this.rate = 1;
    this.x = 0; this.y = 0; this.z = 0; this.yaw = 0;
    this.tilt = 0;              // forward/back pitch of the whole rig (diving, lying dead)
    this.roll = 0;
    this.sink = 0;              // how far the rig is pushed into the ground (swimming / sitting)
    this.visible = true;
    this.play('idle');
  }

  /** Cross-fade to a clip.  once = play a single time and hold the last frame. */
  play(name, { fade = 0.16, once = false, rate = 1, restart = false } = {}) {
    const next = this.actions[name];
    if (!next) return;
    if (this.cur === name && !restart) { this.setRate(rate); return; }
    const prev = this.cur ? this.actions[this.cur] : null;
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.timeScale = rate;
    next.fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.cur = name;
    this.rate = rate;
  }

  setRate(rate) {
    const r = clamp(rate, 0.05, 4);
    if (Math.abs(r - this.rate) < 0.01) return;
    this.rate = r;
    const a = this.actions[this.cur];
    if (a) a.timeScale = r;
  }

  /** Locomotion clip chosen from the ground speed. */
  locomote(speed, sprinting) {
    if (sprinting || speed > 3.2) this.play('sprint', { rate: clamp(speed / CLIP_SPEED.sprint, 0.6, 1.5) });
    else if (speed > 0.25) this.play('walk', { rate: clamp(speed / CLIP_SPEED.walk, 0.55, 1.7) });
    else this.play('idle');
  }

  place(x, y, z, yaw) {
    this.x = x; this.y = y; this.z = z; this.yaw = yaw;
    this.root.position.set(x, y - this.sink, z);
    this.root.rotation.set(this.tilt, this.yaw, this.roll);
  }

  update(dt) {
    if (!this.visible) return;
    this.mixer.update(dt);
    this.root.position.set(this.x, this.y - this.sink, this.z);
    this.root.rotation.set(this.tilt, this.yaw, this.roll);
  }

  setVisible(v) {
    if (this.visible === v) return;
    this.visible = v;
    this.root.visible = v;
  }

  dispose() {
    if (this.root.parent) this.root.parent.remove(this.root);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}

/** Pool of pre-spawned characters so nothing has to be built while playing. */
export class People {
  constructor(scene) {
    this.scene = scene;
    this.free = {};
  }

  async init(counts) {
    const names = [];
    for (const [name, n] of Object.entries(counts)) for (let i = 0; i < n; i++) names.push(name);
    const insts = await Promise.all(names.map((n) => A.spawnCharacter(n)));
    this.all = insts.map((inst) => new Person(inst, this.scene));
    this.all.forEach((p) => p.setVisible(false));
    names.forEach((n, i) => { (this.free[n] || (this.free[n] = [])).push(this.all[i]); });
    return this.all.length;
  }

  /** Takes a character out of the pool (or builds a new one when the pool is empty). */
  async spawn(name) {
    const pool = this.free[name];
    if (pool && pool.length) {
      const p = pool.pop();
      p.setVisible(true);
      p.tilt = 0; p.roll = 0; p.sink = 0;
      p.play('idle', { restart: true, fade: 0 });
      return p;
    }
    const inst = await A.spawnCharacter(name);
    const p = new Person(inst, this.scene);
    (this.all || (this.all = [])).push(p);
    return p;
  }

  /** Synchronous take: only from the pool, returns null when it is empty. */
  take(name) {
    const pool = this.free[name];
    if (!pool || !pool.length) return null;
    const p = pool.pop();
    p.setVisible(true);
    p.tilt = 0; p.roll = 0; p.sink = 0;
    p.play('idle', { restart: true, fade: 0 });
    return p;
  }

  release(p) {
    if (!p) return;
    p.setVisible(false);
    (this.free[p.name] || (this.free[p.name] = [])).push(p);
  }
}
