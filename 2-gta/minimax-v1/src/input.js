// Input: keyboard + mouse (pointer lock) + gamepad, exposed as one small state object.
import { clamp } from './util.js';

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.pressed = new Set();        // keys that went down since the last endFrame()
    this.mouseDX = 0; this.mouseDY = 0;
    this.locked = false;
    this.el = el;
    this.enabled = true;
    this.pad = { lx: 0, ly: 0, rx: 0, ry: 0, gas: 0, brake: 0, hand: false, buttons: new Set(), prev: new Set() };
    this.usingPad = false;
    this.auto = null;                // { moveX, moveY, steer, gas, reverse, handbrake } set by the test autopilot

    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (isGameKey(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      this.pressed.add(e.code);
      this.usingPad = false;
      if (isGameKey(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
    el.addEventListener('mousedown', (e) => { this.keys.add('Mouse' + e.button); this.pressed.add('Mouse' + e.button); });
    window.addEventListener('mouseup', (e) => { this.keys.delete('Mouse' + e.button); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  lock() {
    if (this.locked || !this.el.requestPointerLock) return;
    try { const p = this.el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
  }

  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  down(...codes) { for (const c of codes) if (this.keys.has(c)) return true; return false; }
  hit(...codes) { for (const c of codes) if (this.pressed.has(c)) return true; return false; }

  pollPad() {
    const p = this.pad;
    p.prev = p.buttons;
    p.buttons = new Set();
    p.lx = p.ly = p.rx = p.ry = p.gas = p.brake = 0;
    p.hand = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of pads) {
      if (!g || !g.connected) continue;
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : v);
      p.lx = dz(g.axes[0] || 0); p.ly = dz(g.axes[1] || 0);
      p.rx = dz(g.axes[2] || 0); p.ry = dz(g.axes[3] || 0);
      const b = (i) => g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.4);
      p.gas = b(7) ? g.buttons[7].value : 0;
      p.brake = b(6) ? g.buttons[6].value : 0;
      p.hand = !!b(0);
      for (let i = 0; i < g.buttons.length; i++) if (b(i)) p.buttons.add(i);
      if (p.lx || p.ly || p.rx || p.ry || p.gas || p.brake || p.buttons.size) this.usingPad = true;
      break;
    }
  }

  padHit(i) { return this.pad.buttons.has(i) && !this.pad.prev.has(i); }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = 0; this.mouseDY = 0;
  }

  // ---- high-level axes -------------------------------------------------
  get moveX() {
    if (this.auto) return this.auto.moveX || 0;
    let v = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    if (this.usingPad) v += this.pad.lx;
    return clamp(v, -1, 1);
  }
  get moveY() {
    if (this.auto) return this.auto.moveY || 0;
    let v = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    if (this.usingPad) v += -this.pad.ly;
    return clamp(v, -1, 1);
  }
  /** Steering: + = left (matches +yaw rate). */
  get steer() {
    if (this.auto) return this.auto.steer || 0;
    let v = (this.down('KeyA', 'ArrowLeft') ? 1 : 0) - (this.down('KeyD', 'ArrowRight') ? 1 : 0);
    if (this.usingPad) v -= this.pad.lx;
    return clamp(v, -1, 1);
  }
  get gas() {
    if (this.auto) return this.auto.gas || 0;
    let v = this.down('KeyW', 'ArrowUp') ? 1 : 0;
    if (this.usingPad) v = Math.max(v, this.pad.gas);
    return v;
  }
  get reverse() {
    if (this.auto) return this.auto.reverse || 0;
    let v = this.down('KeyS', 'ArrowDown') ? 1 : 0;
    if (this.usingPad) v = Math.max(v, this.pad.brake);
    return v;
  }
  get handbrake() { return this.auto ? !!this.auto.handbrake : this.down('Space') || (this.usingPad && this.pad.hand); }
}

function isGameKey(code) {
  return code.startsWith('Arrow') || code === 'Space' || code === 'Tab' || code.startsWith('Key') || code === 'Enter' || code === 'Escape';
}
