// DOM heads-up display, minimap with GPS route, full-screen map and the menu screens.
import { clamp, damp, fmtMoney, fmtClock, fmtTime, TAU } from './util.js';
import {
  DISTRICTS, districtOf, roadX, roadZ, ROAD_HALF, WALK, NI, NJ, CANAL_X0, CANAL_X1, PITCH, BEACH_Z0, BEACH_Z1,
  PIER, FERRY, DOCK_X, BRIDGE_J, WATER_Y, BOUNDS,
} from './config.js';
import { SURF } from './world.js';

const $ = (id) => document.getElementById(id);
const MAP_X0 = -440, MAP_Z0 = -440, MAP_SIZE = 900;        // world metres covered by the base map (1 px = 1 m)
const MM = 220;

export class Hud {
  constructor(game) {
    this.g = game;
    this.el = {
      hud: $('hud'), clock: $('clock'), district: $('district'), stars: $('stars'), money: $('money'),
      objective: $('objective'), subtitle: $('subtitle'), bigtitle: $('bigtitle'), prompt: $('prompt'),
      toast: $('toast'), speedo: $('speedo'), speednum: $('speednum'), carname: $('carname'), damage: $('damage'),
      radio: $('radio'), help: $('help'), flash: $('flash'), fade: $('fade'),
      health: $('health'), busted: $('busted'),
      title: $('title'), pause: $('pause'), bigmap: $('bigmap'), wasted: $('wasted'), ending: $('ending'),
    };
    this.starEls = [...this.el.stars.children];
    this.mm = $('minimap').getContext('2d');
    this.mapCtx = $('mapcanvas').getContext('2d');
    this.base = this._buildBaseMap(game.world);
    this.money = -1; this.moneyShown = 0;
    this.clock = ''; this.district = '';
    this.subT = 0; this.titleT = 0; this.radioT = 0; this.promptHtml = null; this.objHtml = '';
    this.stars = -1; this.starMode = '';
    this.route = null; this.routeT = 0;
    this.zoom = 1;
    this.time = 0;
    this.blips = [];            // extra blips registered by missions: { x, z, color, r, label, ring }
  }

  // ------------------------------------------------------------------ base map
  _buildBaseMap(world) {
    const c = document.createElement('canvas');
    c.width = c.height = MAP_SIZE;
    const ctx = c.getContext('2d');
    const X = (x) => x - MAP_X0, Z = (z) => z - MAP_Z0;
    const rect = (x0, z0, x1, z1) => ctx.fillRect(X(x0), Z(z0), x1 - x0, z1 - z0);
    ctx.fillStyle = '#1d3550';
    ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
    ctx.fillStyle = '#39463a';
    rect(DOCK_X, BOUNDS.z0, BOUNDS.x1, BEACH_Z0);
    ctx.fillStyle = '#c8b88a';
    rect(DOCK_X, BEACH_Z0, BOUNDS.x1, BEACH_Z1);
    ctx.fillStyle = '#1d3550';
    rect(CANAL_X0, BOUNDS.z0, CANAL_X1, BOUNDS.z1);
    ctx.fillStyle = '#7b7f86';
    rect(DOCK_X, roadZ(0) - ROAD_HALF, roadX(0) - ROAD_HALF, roadZ(NJ - 1) + ROAD_HALF);
    ctx.fillStyle = '#4a4f58';
    rect(roadX(0) - ROAD_HALF, roadZ(0) - ROAD_HALF, roadX(NI - 1) + ROAD_HALF, roadZ(NJ - 1) + ROAD_HALF);
    for (let r = 0; r < NJ - 1; r++) {
      for (let col = 0; col < NI - 1; col++) {
        const [x0, z0, x1, z1] = world.blockOuter(col, r);
        const d = districtOf(col, r);
        ctx.fillStyle = '#8b8f96';
        rect(x0, z0, x1, z1);
        ctx.fillStyle = d === 'suburb' ? '#4f7a48' : DISTRICTS[d].color;
        ctx.globalAlpha = 0.55;
        rect(x0 + WALK, z0 + WALK, x1 - WALK, z1 - WALK);
        ctx.globalAlpha = 1;
      }
    }
    const park = world.spots.park;
    if (park) { ctx.fillStyle = '#4c9a4a'; ctx.beginPath(); ctx.arc(X(park.x), Z(park.z), 26, 0, TAU); ctx.fill(); }
    // building footprints
    ctx.fillStyle = 'rgba(20,22,28,0.3)';
    for (const col of world.colliders) {
      if (col.kind !== 0 || col.prop || col.h < 5 || col.soft) continue;
      if (col.x1 - col.x0 > 70 || col.z1 - col.z0 > 70) continue;
      rect(col.x0, col.z0, col.x1, col.z1);
    }
    // bridges, pier, ferry
    ctx.fillStyle = '#5a606a';
    for (const j of BRIDGE_J) rect(CANAL_X0 - 1, roadZ(j) - ROAD_HALF, CANAL_X1 + 1, roadZ(j) + ROAD_HALF);
    ctx.fillStyle = '#8a6a45';
    rect(PIER.x0, BEACH_Z0, PIER.x1, PIER.z1);
    ctx.fillStyle = '#9aa0aa';
    rect(FERRY.x - FERRY.wid / 2, FERRY.z0, FERRY.x + FERRY.wid / 2, FERRY.z1);
    // centre lines
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < NI; i++) {
      if (i === 7) continue;
      ctx.moveTo(X(roadX(i)), Z(roadZ(0))); ctx.lineTo(X(roadX(i)), Z(roadZ(NJ - 1)));
    }
    for (let j = 0; j < NJ; j++) { ctx.moveTo(X(roadX(0)), Z(roadZ(j))); ctx.lineTo(X(roadX(NI - 1)), Z(roadZ(j))); }
    ctx.stroke();
    // district names
    ctx.font = '700 15px Bahnschrift, Arial Narrow, Arial, sans-serif';
    ctx.textAlign = 'center';
    const names = [['Maple Heights', roadX(4), roadZ(0) + 40], ['Downtown', roadX(4), roadZ(3) + 40], ['Port Sable', roadX(1), roadZ(5) + 40],
      ['Old Town', roadX(8) - 20, roadZ(3) + 40], ['Ocean Drive', roadX(5), roadZ(7) + 42], ['Southside', roadX(3), roadZ(6) + 40]];
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (const [n, x, z] of names) ctx.fillText(n.toUpperCase(), X(x), Z(z));
    return c;
  }

  // ------------------------------------------------------------------ simple setters
  show(v) { this.el.hud.classList.toggle('hidden', !v); }
  screen(name, v) { this.el[name].classList.toggle('hidden', !v); }
  setClock(hour) {
    const s = fmtClock(hour);
    if (s !== this.clock) { this.clock = s; this.el.clock.textContent = s; }
  }
  setDistrict(name) {
    if (name !== this.district) { this.district = name; this.el.district.textContent = name; }
  }
  setMoney(n) { this.money = n; }
  setHealth(h) {
    const v = Math.round(clamp(h, 0, 100));
    if (v === this.healthV) return;
    this.healthV = v;
    const b = this.el.health.firstElementChild;
    b.style.width = v + '%';
    b.style.background = v > 50 ? '#e8463c' : v > 25 ? '#f08a2c' : '#ff2d2d';
  }
  /** Arrest meter: 0..1 progress, shown only while the cops are closing in. */
  setBusted(v) {
    const on = v > 0.02;
    if (on !== this.bustedOn) { this.bustedOn = on; this.el.busted.classList.toggle('on', on); }
    if (on) this.el.busted.querySelector('u').style.width = (clamp(v, 0, 1) * 100).toFixed(0) + '%';
  }
  setStars(n, mode = '') {
    const key = n + mode;
    if (key === this.stars + this.starMode) return;
    this.stars = n; this.starMode = mode;
    this.starEls.forEach((e, i) => {
      e.classList.toggle('on', i < n);
      e.classList.toggle('blink', i < n && mode === 'search');
    });
    this.el.stars.classList.toggle('hunted', mode === 'hunted');
  }
  /** html may contain <b>…</b> and a trailing <span class="timer">. */
  objective(html, timer = null) {
    if (html !== this.objHtml) { this.objHtml = html; this.el.objective.innerHTML = html || ''; }
    this.el.objective.classList.toggle('hidden', !html);
    const t = this.el.objective.querySelector('.timer');
    if (t && timer !== null) t.textContent = fmtTime(timer);
  }
  say(speaker, text, dur = 3.5) {
    this.el.subtitle.innerHTML = (speaker ? `<b>${speaker}</b>` : '') + text;
    this.el.subtitle.classList.remove('hidden');
    this.subT = dur;
  }
  bigtitle(text, sub = '', red = false, dur = 3.2) {
    const e = this.el.bigtitle;
    e.className = red ? 'red' : '';
    e.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    void e.offsetWidth;
    this.titleT = dur;
  }
  prompt(html) {
    if (html === this.promptHtml) return;
    this.promptHtml = html;
    this.el.prompt.classList.toggle('low', /get out/.test(html));   // in a car the hint sits under the objective
    if (html) { this.el.prompt.innerHTML = html; this.el.prompt.classList.remove('hidden'); } else this.el.prompt.classList.add('hidden');
  }
  toast(html) {
    const e = this.el.toast;
    e.innerHTML = html;
    e.classList.add('hidden');
    void e.offsetWidth;
    e.classList.remove('hidden');
  }
  radio(name, tag) {
    this.el.radio.innerHTML = tag ? `<b>♪ ${name}</b> · ${tag}` : 'RADIO OFF';
    this.el.radio.classList.remove('hidden');
    this.radioT = 3.2;
  }
  help(html) {
    this.el.help.innerHTML = html || '';
    this.el.help.classList.toggle('hidden', !html);
  }
  flash(color = '#fff', strength = 0.7) {
    const e = this.el.flash;
    e.style.transition = 'none';
    e.style.background = color;
    e.style.opacity = String(strength);
    void e.offsetWidth;
    e.style.transition = 'opacity .5s';
    e.style.opacity = '0';
  }
  fade(on) { this.el.fade.classList.toggle('on', on); }
  wasted(title, sub) {
    $('wasted-title').textContent = title;
    $('wasted-sub').textContent = sub || '';
    this.el.wasted.classList.remove('hidden');
  }
  ending(title, stats, tease) {
    $('ending-title').textContent = title;
    $('ending-stats').innerHTML = stats.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('');
    $('ending-tease').innerHTML = tease;
    this.el.ending.classList.remove('hidden');
  }

  /** GPS route from the player to a world point along the road graph; pass null to clear. */
  setRoute(target, blocked = null) {
    if (!target) { this.route = null; return; }
    const w = this.g.world, p = this.g.player;
    const a = w.nearestNode(p.x, p.z), b = w.nearestNode(target.x, target.z);
    const path = w.findPath(a.id, b.id, blocked);
    if (!path) { this.route = null; return; }
    const pts = path.map((id) => w.byId[id]);
    // trim the first node when it lies behind the player, then finish with the exact target
    if (pts.length > 1) {
      const n = pts[0], m = pts[1];
      const d = Math.hypot(m.x - n.x, m.z - n.z);
      const t = clamp(((p.x - n.x) * (m.x - n.x) + (p.z - n.z) * (m.z - n.z)) / (d * d), 0, 1);
      pts[0] = { x: n.x + (m.x - n.x) * t, z: n.z + (m.z - n.z) * t };
    }
    pts.push({ x: target.x, z: target.z });
    this.route = pts;
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    this.time += dt;
    const g = this.g, e = this.el;
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) e.subtitle.classList.add('hidden'); }
    if (this.titleT > 0) { this.titleT -= dt; if (this.titleT <= 0) e.bigtitle.classList.add('hidden'); }
    if (this.radioT > 0) { this.radioT -= dt; if (this.radioT <= 0) e.radio.classList.add('hidden'); }
    if (this.money >= 0) {
      this.moneyShown = Math.abs(this.money - this.moneyShown) < 1 ? this.money : damp(this.moneyShown, this.money, 6, dt);
      const s = fmtMoney(this.moneyShown);
      if (e.money.textContent !== s) e.money.textContent = s;
    }
    const car = g.player.car;
    if (car) {
      e.speedo.classList.add('on');
      const kmh = Math.round(Math.abs(car.speed) * 3.6);
      if (e.speednum.textContent !== String(kmh)) e.speednum.textContent = String(kmh);
      if (e.carname.textContent !== car.spec.label) e.carname.textContent = car.spec.label;
      const hp = clamp(car.hp / car.maxHp, 0, 1);
      e.damage.firstElementChild.style.width = (hp * 100).toFixed(0) + '%';
      e.damage.firstElementChild.style.background = hp > 0.5 ? '#6fd36a' : hp > 0.25 ? '#f2c21c' : '#ff3b30';
    } else e.speedo.classList.remove('on');

    this._minimap(dt);
  }

  _minimap(dt) {
    const g = this.g, p = g.player, ctx = this.mm;
    const yaw = p.car ? p.car.yaw : p.camYaw;
    const th = yaw - Math.PI;
    const speed = p.car ? Math.abs(p.car.speed) : 0;
    this.zoom = damp(this.zoom, clamp(1.05 - speed * 0.012, 0.62, 1.05), 2, dt);
    const z = this.zoom;
    const px = p.x - MAP_X0, pz = p.z - MAP_Z0;
    ctx.save();
    ctx.clearRect(0, 0, MM, MM);
    ctx.beginPath(); ctx.arc(MM / 2, MM / 2, MM / 2, 0, TAU); ctx.clip();
    ctx.fillStyle = '#1d3550';
    ctx.fillRect(0, 0, MM, MM);
    ctx.translate(MM / 2, MM / 2);
    ctx.rotate(th);
    ctx.scale(z, z);
    ctx.translate(-px, -pz);
    ctx.drawImage(this.base, 0, 0);
    if (this.route) {
      ctx.strokeStyle = '#ffd84a';
      ctx.lineWidth = 4 / z; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(px, pz);
      for (const n of this.route) ctx.lineTo(n.x - MAP_X0, n.z - MAP_Z0);
      ctx.stroke();
    }
    ctx.restore();

    const cs = Math.cos(th), sn = Math.sin(th);
    const R = MM / 2 - 7;
    const toMap = (x, zz, clampRim) => {
      const dx = (x - p.x) * z, dz = (zz - p.z) * z;
      let mx = dx * cs - dz * sn, my = dx * sn + dz * cs;
      const d = Math.hypot(mx, my);
      let out = false;
      if (d > R) { if (!clampRim) return null; mx *= R / d; my *= R / d; out = true; }
      return [MM / 2 + mx, MM / 2 + my, out];
    };
    const dot = (x, zz, r, fill, clampRim = false, stroke = '#000') => {
      const m = toMap(x, zz, clampRim);
      if (!m) return;
      ctx.beginPath(); ctx.arc(m[0], m[1], m[2] ? r * 0.8 : r, 0, TAU);
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.lineWidth = 1.5; ctx.strokeStyle = stroke; ctx.stroke(); }
      return m;
    };

    // police
    const flash = Math.sin(this.time * 12) > 0;
    if (g.police) {
      for (const c of g.police.cars) if (!c.sunk) dot(c.x, c.z, 4.2, flash ? '#ff3b30' : '#3b7bff');
      for (const c of g.police.officers) if (c.active) dot(c.x, c.z, 2.6, '#ff3b30');
      if (g.police.heli.active) dot(g.police.heli.x, g.police.heli.z, 5, '#ffffff', true, '#ff3b30');
    }
    for (const b of this.blips) {
      if (b.ring) {
        const m = toMap(b.x, b.z, true);
        if (!m) continue;
        const pr = 7 + (Math.sin(this.time * 5) * 0.5 + 0.5) * 5;
        ctx.beginPath(); ctx.arc(m[0], m[1], pr, 0, TAU);
        ctx.strokeStyle = b.color; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.arc(m[0], m[1], 5.5, 0, TAU);
        ctx.fillStyle = b.color; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#000'; ctx.stroke();
      } else dot(b.x, b.z, b.r || 4, b.color);
      if (b.label) {
        const m = toMap(b.x, b.z, true);
        if (m) { ctx.fillStyle = '#000'; ctx.font = '700 9px Arial'; ctx.textAlign = 'center'; ctx.fillText(b.label, m[0], m[1] + 3); }
      }
    }
    // player arrow
    ctx.save();
    ctx.translate(MM / 2, MM / 2);
    ctx.rotate(p.car ? 0 : p.yaw - p.camYaw);
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
    ctx.restore();
    // north marker
    const nx = MM / 2 + sn * (MM / 2 - 12), ny = MM / 2 - cs * (MM / 2 - 12);
    ctx.fillStyle = '#fff'; ctx.font = '800 13px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    ctx.strokeText('N', nx, ny); ctx.fillText('N', nx, ny);
    ctx.textBaseline = 'alphabetic';
  }

  // ------------------------------------------------------------------ full map
  drawBigMap() {
    const g = this.g, ctx = this.mapCtx, W = 900, H = 760;
    const s = H / MAP_SIZE, ox = (W - MAP_SIZE * s) / 2;
    const X = (x) => ox + (x - MAP_X0) * s, Z = (z) => (z - MAP_Z0) * s;
    ctx.fillStyle = '#12202e';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(this.base, ox, 0, MAP_SIZE * s, MAP_SIZE * s);
    ctx.textAlign = 'center';
    for (const l of g.world.landmarks) {
      ctx.beginPath(); ctx.arc(X(l.x), Z(l.z), 10, 0, TAU);
      ctx.fillStyle = '#10131a'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#f4f1e8'; ctx.stroke();
      ctx.fillStyle = '#f2c21c'; ctx.font = '800 12px Arial';
      ctx.fillText(l.icon, X(l.x), Z(l.z) + 4);
      ctx.font = '700 12px Bahnschrift, Arial Narrow, Arial, sans-serif';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(l.name, X(l.x), Z(l.z) - 14);
      ctx.fillStyle = '#f4f1e8';
      ctx.fillText(l.name, X(l.x), Z(l.z) - 14);
    }
    if (g.police) {
      for (const c of g.police.cars) {
        ctx.beginPath(); ctx.arc(X(c.x), Z(c.z), 4, 0, TAU);
        ctx.fillStyle = Math.sin(this.time * 12) > 0 ? '#ff3b30' : '#3b7bff'; ctx.fill();
      }
    }
    for (const b of this.blips) {
      ctx.beginPath(); ctx.arc(X(b.x), Z(b.z), b.ring ? 8 : 5, 0, TAU);
      ctx.fillStyle = b.color; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
      if (b.label) { ctx.fillStyle = '#000'; ctx.font = '800 10px Arial'; ctx.fillText(b.label, X(b.x), Z(b.z) + 3.5); }
    }
    if (this.route) {
      ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(X(g.player.x), Z(g.player.z));
      for (const n of this.route) ctx.lineTo(X(n.x), Z(n.z));
      ctx.stroke();
    }
    const p = g.player;
    ctx.save();
    ctx.translate(X(p.x), Z(p.z));
    ctx.rotate(Math.PI - (p.car ? p.car.yaw : p.yaw));
    ctx.beginPath();
    ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4.5); ctx.lineTo(-8, 9); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
    ctx.restore();
    ctx.font = '700 13px Bahnschrift, Arial Narrow, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244,241,232,0.75)';
    ctx.fillText('PORT SABLE', 14, 24);
    ctx.font = '12px Bahnschrift, Arial Narrow, Arial, sans-serif';
    ctx.fillStyle = 'rgba(244,241,232,0.5)';
    ctx.fillText('↑ north · yellow line = GPS route · red/blue = police', 14, H - 14);
  }
}

export { SURF, WATER_Y };
