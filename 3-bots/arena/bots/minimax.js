// Обёртка только для показа двух ботов на одной странице (одинаковые имена переменных). Код бота ниже без изменений.
(function(){
// Frostbite: three snowmen, one plan.
//
//   * Kill ring.  The team stands on a circle round the weakest enemy, at the distance where a
//     snowball can no longer be sidestepped, spread in angle so the throws arrive as a crossfire.
//   * Weave.  Every snowman shuffles along the ring, so an aimed lead is always wrong.
//   * Simulated dodging.  Each tick a snowman plays 17 candidate moves against the balls in the
//     air and keeps the one that survives and ends nearest its place on the ring.
//   * Nets, not snipes.  A throw is aimed at the strip of the target's reachable disc that the
//     balls already in the air leave uncovered.
//   * Gifts.  One snowman breaks off at the last possible moment to fetch each gift, then brings
//     the big snowball in close, where two damage cannot be dodged.
const PI = Math.PI, TAU = PI * 2;

const CFG = {
  range: 125,        // ring radius: just outside the distance at which a target can still dodge
  slotDeg: 45,       // angular spread of the team round the focus target
  ndir: 16,          // candidate dodge directions (plus standing still)
  dodgeSteps: 14,    // ticks a dodge move is held before heading back to the ring
  wAnchor: 0.30,     // pull towards the place on the ring
  wClear: 1.5,       // reward clearance from balls in the air
  strafe: 20,        // slow vertical weave on top of the shuffle
  strafeFlip: 1.1,
  jink: 80,          // amplitude of the sideways shuffle along the ring (px)
  jinkPeriod: 0.8,   // seconds per full shuffle cycle
  giftSlack: 0.4,    // a runner leaves this long before the last moment it could still make it
  bigRange: 115,     // a big snowball is only worth spending inside this distance
  bigHold: 4,        // ...and only for this long before it goes anyway
  bigR: 0.5,         // the carrier of a big snowball stands this fraction of the ring radius from the focus
  killBonus: 3,      // extra value for a throw that can finish the target
  over: 0.3,         // expected damage margin: stop piling on once this much is already on its way
  hpW: 220,          // px of distance a point of HP is worth when picking the focus
  stack: 70,         // keep places on the ring at least this far apart
  holdBlocked: 1,    // 1 = do not waste a ball on a wall
  wpStick: 45,       // how strongly a snowman sticks to the wall corner it started for
  closeK: 0.7,       // ring radius factor while the enemy next to us is still reloading
  closeThr: 0.25     // threat level at which we are back to the full radius
};

// Measured against a good dodger: a throw is only worth something inside ~150 px.
function pHit(d) {
  if (d < 100) return 0.8;
  if (d < 150) return 0.8 - (d - 100) * 0.0104;
  if (d < 200) return 0.28 - (d - 150) * 0.005;
  return 0.03;
}
// A big snowball is slower but much fatter: up close it cannot be dodged at all.
function pHitBig(d) {
  if (d < 120) return 0.95;
  if (d < 160) return 0.95 - (d - 120) * 0.015;
  if (d < 220) return 0.35 - (d - 160) * 0.004;
  return 0.03;
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function segRect(ax, ay, bx, by, rx, ry, rw, rh) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const p = [-dx, dx, -dy, dy], q = [ax - rx, rx + rw - ax, ay - ry, ry + rh - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  let k = ((px - ax) * dx + (py - ay) * dy) / l2;
  k = k < 0 ? 0 : k > 1 ? 1 : k;
  const ex = ax + dx * k - px, ey = ay + dy * k - py;
  return Math.sqrt(ex * ex + ey * ey);
}
// Push a point out of every wall (so a place on the ring never sits inside snow).
function outOfWalls(p, walls, r) {
  for (const w of walls) {
    const nx = clamp(p.x, w.x, w.x + w.w), ny = clamp(p.y, w.y, w.y + w.h);
    const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); p.x = nx + dx / d * r; p.y = ny + dy / d * r; }
    else {
      const l = p.x - w.x, rr = w.x + w.w - p.x, t = p.y - w.y, b = w.y + w.h - p.y, m = Math.min(l, rr, t, b);
      if (m === l) p.x = w.x - r; else if (m === rr) p.x = w.x + w.w + r; else if (m === t) p.y = w.y - r; else p.y = w.y + w.h + r;
    }
  }
  return p;
}
// Waypoint round a blocking wall: returns the point to walk to first (null = the way is clear).
function steerTarget(ux, uy, ax, ay, walls, W, H, prev) {
  const open = (px, py, pad) => {
    for (const w of walls) if (segRect(px, py, ax, ay, w.x - pad, w.y - pad, w.w + 2 * pad, w.h + 2 * pad)) return false;
    return true;
  };
  // standing on the corner we were making for: if the way on from there is open, take it
  if (prev && Math.hypot(prev.x - ux, prev.y - uy) < 30 && open(prev.x, prev.y, 19)) return null;
  let blk = null, bd = Infinity;
  const pad = 22;
  for (const w of walls) {
    if (!segRect(ux, uy, ax, ay, w.x - pad, w.y - pad, w.w + 2 * pad, w.h + 2 * pad)) continue;
    const d = Math.abs(ux - (w.x + w.w / 2)) + Math.abs(uy - (w.y + w.h / 2));
    if (d < bd) { bd = d; blk = w; }
  }
  if (!blk) return null;
  const m = 30, p = 19, q = 15;   // q: a snowman leaning on the wall is 18 px from it, so test reachability with a thinner pad
  let best = null, bc = Infinity, alt = null, ac = Infinity;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const cx = i ? blk.x + blk.w + m : blk.x - m, cy = j ? blk.y + blk.h + m : blk.y - m;
    if (cx < 24 || cx > W - 24 || cy < 24 || cy > H - 24) continue;
    let cost = Math.hypot(cx - ux, cy - uy) + Math.hypot(ax - cx, ay - cy);
    if (segRect(cx, cy, ax, ay, blk.x - p, blk.y - p, blk.w + 2 * p, blk.h + 2 * p)) cost += 400;   // still blocked from there
    if (prev && Math.hypot(prev.x - cx, prev.y - cy) < 20) cost -= CFG.wpStick;                   // no dithering between corners
    if (cost < ac) { ac = cost; alt = { x: cx, y: cy }; }
    if (segRect(ux, uy, cx, cy, blk.x - q, blk.y - q, blk.w + 2 * q, blk.h + 2 * q)) continue;     // would have to walk through the wall
    if (cost < bc) { bc = cost; best = { x: cx, y: cy }; }
  }
  return best || alt;
}
// Where the next gift will appear (walls melt towards their centre, so predict the size at time t).
function giftSpot(s, R, t) {
  const mk = x => (x <= R.meltStart ? 1 : Math.max(0, 1 - (x - R.meltStart) / (R.meltEnd - R.meltStart)));
  const k = mk(t) / (mk(s.t) || 1);
  for (const w of s.walls) {
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2, hw = w.w / 2 * k, hh = w.h / 2 * k;
    const nx = clamp(R.fieldW / 2, cx - hw, cx + hw), ny = clamp(R.fieldH / 2, cy - hh, cy + hh);
    if (Math.hypot(R.fieldW / 2 - nx, R.fieldH / 2 - ny) < R.giftRadius) return { x: R.fieldW / 2, y: 40 };
  }
  return { x: R.fieldW / 2, y: R.fieldH / 2 };
}

// unit-disc samples for "where can the target be when my ball arrives"
const SMX = [], SMY = [], SW = [];
(function () {
  const rings = [[0, 1], [0.25, 6], [0.5, 12], [0.75, 18], [1, 24]];
  let tot = 0;
  for (const [r, n] of rings) {
    const area = r === 0 ? 0.015625 : 0.5 * r;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + r * 1.7;
      SMX.push(Math.cos(a) * r); SMY.push(Math.sin(a) * r); SW.push(area / n); tot += area / n;
    }
  }
  for (let i = 0; i < SW.length; i++) SW[i] /= tot;
})();
const NS = SMX.length;

// candidate dodge directions
const DIRS = [];
for (let i = 0; i < CFG.ndir; i++) { const a = i / CFG.ndir * TAU; DIRS.push([Math.cos(a), Math.sin(a)]); }

// Best strip for thrower u against target e, given the balls already flying at e.
// Coverage = weighted share of the target's reachable disc that the strip (plus +-4 deg spread) covers.
function bestAim(u, e, com, v, s, R, W, H, spd, blocked, mine) {
  const sp = u.big ? R.bigBallSpeed : R.ballSpeed;
  const hitR = R.unitRadius + (u.big ? R.bigBallRadius : R.ballRadius);
  const d0 = Math.sqrt((e.x - u.x) ** 2 + (e.y - u.y) ** 2);
  if (d0 > R.range + 20 || d0 < 30) return null;
  const rad = spd * d0 / sp;
  const zone = s.zone;
  const central = !blocked(u.x, u.y, e.x, e.y, 7);
  const sx = [], sy = [], sw = [];
  for (let i = 0; i < NS; i++) {
    const px = e.x + SMX[i] * rad, py = e.y + SMY[i] * rad;
    if (px < 8 || px > W - 8 || py < 8 || py > H - 8) continue;
    let w = SW[i];
    if (px < zone.x0 + 6 || px > zone.x1 - 6) w *= 0.35;
    // a target that keeps going is likelier to be further along its direction than back
    if (v.x || v.y) { const c = (SMX[i] * v.x + SMY[i] * v.y) / (Math.sqrt(v.x * v.x + v.y * v.y) || 1); w *= Math.max(0.05, 1 + CFG.leadW * c); }
    sx.push(px); sy.push(py); sw.push(w);
  }
  const n = sx.length;
  if (!n) return null;
  const cov = new Array(n).fill(false);
  for (const b of com) {
    const bl = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
    const ux = b.vx / bl, uy = b.vy / bl;
    for (let i = 0; i < n; i++) {
      const ex = sx[i] - b.x, ey = sy[i] - b.y;
      if (ex * ux + ey * uy < 0) continue;
      if (Math.abs(ex * uy - ey * ux) < b.hitR) cov[i] = true;
    }
  }
  const th0 = Math.atan2(e.y - u.y, e.x - u.x);
  const al = Math.asin(Math.min(1, rad / d0));
  const sd = R.spreadDeg * PI / 180 * 0.75;
  let best = null, bc = 0;
  for (let k = -4; k <= 4; k++) {
    const th = th0 + al * k / 4;
    let c = 0;
    for (let sub = -1; sub <= 1; sub++) {
      const a2 = th + sub * sd, cx2 = Math.cos(a2), cy2 = Math.sin(a2);
      const wsub = sub === 0 ? 0.5 : 0.25;
      for (let i = 0; i < n; i++) {
        if (cov[i]) continue;
        const ex = sx[i] - u.x, ey = sy[i] - u.y;
        if (ex * cx2 + ey * cy2 < 0) continue;
        if (Math.abs(ex * cy2 - ey * cx2) < hitR) c += sw[i] * wsub;
      }
    }
    if (central === false) c *= 0.05;
    if (c <= bc) continue;
    // a friend in the line of fire? (the throw can wander by +-4 deg, so widen with distance)
    const ux = Math.cos(th), uy = Math.sin(th);
    let fr = false;
    const margin = R.unitRadius + R.ballRadius + 4 + d0 * 0.075;
    for (const f of mine) {
      if (f === u) continue;
      if (distSeg(f.x, f.y, u.x, u.y, u.x + ux * (d0 + 60), u.y + uy * (d0 + 60)) < margin) { fr = true; break; }
    }
    if (fr) continue;
    bc = c; best = { th, c };
  }
  if (best) best.central = central;
  return best;
}

// Speech bubbles for the crowd (each at most 40 characters).
const TAUNT = {
  start: ['Snow chance.'],
  kill: ['Melted.', 'Ice to meet you.', 'Mind the slush.', 'That one was cold.'],
  gift: ['Ooh, a present.', 'Big one. Heads up.'],
  hurt: ['Cold. So cold.', 'Just a scratch.'],
  ahead: ['Stay frosty.', 'Winter is coming.', 'Chill out.']
};

registerBot({
  name: 'Frostbite',
  plan: 'Ring the weakest snowman, weave so their throws miss, grab every gift, then bury them.',
  think(s, mem) {
    const R = s.rules, W = s.field.w, H = s.field.h, dt = R.tick, spd = R.speed;
    const me = s.me, foes = s.enemies;
    const mine = [], alive = [];
    for (const u of me) if (u.alive) mine.push(u);
    for (const e of foes) if (e.alive) alive.push(e);
    const out = me.map(() => ({}));
    if (!mine.length) return out;
    mem.bigT = mem.bigT || {};
    for (const u of mine) { if (u.big) { if (mem.bigT[u.id] === undefined) mem.bigT[u.id] = s.t; } else mem.bigT[u.id] = undefined; }

    // ---------- memory: velocities, ball tracking, enemy reload inference ----------
    if (!mem.init) { mem.init = true; mem.pE = {}; mem.eR = {}; mem.pb = []; mem.hurt = {}; for (const e of foes) mem.eR[e.id] = 0.5; }
    const vE = {};
    for (const e of foes) {
      const p = mem.pE[e.id];
      vE[e.id] = p ? { x: (e.x - p.x) / dt, y: (e.y - p.y) / dt } : { x: 0, y: 0 };
      mem.pE[e.id] = { x: e.x, y: e.y };
      mem.eR[e.id] = Math.max(0, (mem.eR[e.id] || 0) - dt);
    }
    // match balls to last tick to find fresh throws and travel distance
    const prev = mem.pb, nb = [];
    const balls = [];
    for (const b of s.balls) {
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
      let d = sp * dt, isNew = true;
      for (let i = 0; i < prev.length; i++) {
        const p = prev[i];
        if (Math.abs(p.x + p.vx * dt - b.x) < 4 && Math.abs(p.y + p.vy * dt - b.y) < 4) { d = p.d + sp * dt; isNew = false; break; }
      }
      if (isNew) nb.push(b);
      balls.push({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, sp, mine: b.mine, big: b.big,
        hitR: R.unitRadius + (b.big ? R.bigBallRadius : R.ballRadius), tLeft: (R.range - d) / sp, d });
    }
    mem.pb = balls.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, d: b.d }));
    for (const b of nb) {
      if (b.mine) continue;
      let best = null, bd = 90;
      for (const e of alive) {
        const dx = b.x - e.x, dy = b.y - e.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < bd && dx * b.vx + dy * b.vy > 0) { bd = d; best = e; }
      }
      if (best) mem.eR[best.id] = R.reload;
    }

    const walls = s.walls, zone = s.zone;
    const blocked = (ax, ay, bx, by, pad) => {
      for (const w of walls) if (segRect(ax, ay, bx, by, w.x - pad, w.y - pad, w.w + 2 * pad, w.h + 2 * pad)) return true;
      return false;
    };

    // ---------- focus target: weakest, with a stickiness bonus so the team does not dither ----------
    const cx = mine.reduce((a, u) => a + u.x, 0) / mine.length, cy = mine.reduce((a, u) => a + u.y, 0) / mine.length;
    let focus = null, fs = Infinity;
    for (const e of alive) {
      let sc = e.hp * CFG.hpW + Math.sqrt((e.x - cx) * (e.x - cx) + (e.y - cy) * (e.y - cy));
      if (mem.focus === e.id) sc -= 60;
      if (sc < fs) { fs = sc; focus = e; }
    }
    if (!focus) focus = alive[0];
    mem.focus = focus ? focus.id : null;

    // ---------- gift: send a runner, but only at the last moment (a snowman out of the fight is a snowman lost) ----------
    let runner = null, gspot = null, gtime = null;
    if (s.gift) { gspot = s.gift; gtime = s.t; }
    else {
      for (const gt of R.giftTimes) if (s.t < gt && gt - s.t < 5) { gtime = gt; gspot = giftSpot(s, R, gt); }
    }
    if (gspot) {
      let cand = null, bd = Infinity;
      for (const u of mine) {
        const d = Math.sqrt((u.x - gspot.x) ** 2 + (u.y - gspot.y) ** 2) - u.hp * 25 - (mem.runnerId === u.id ? 40 : 0);
        if (d < bd) { bd = d; cand = u; }
      }
      const eta = Math.sqrt((cand.x - gspot.x) ** 2 + (cand.y - gspot.y) ** 2) / spd;
      if (s.gift || (eta <= gtime - s.t + 0.05 && eta >= gtime - s.t - CFG.giftSlack)) runner = cand;
    }
    mem.runnerId = runner ? runner.id : null;

    // ---------- committed balls per enemy (for coordinated nets) ----------
    const committed = {};
    for (const e of alive) committed[e.id] = [];
    for (const b of balls) {
      if (!b.mine) continue;
      const ox = b.x - b.vx / b.sp * (b.d + 22), oy = b.y - b.vy / b.sp * (b.d + 22);   // where it was thrown from
      let be = null, bd = 130, bp = 0;
      for (const e of alive) {
        const d = distSeg(e.x, e.y, b.x, b.y, b.x + b.vx * 3, b.y + b.vy * 3);
        if (d < bd) { bd = d; be = e; const od = Math.sqrt((e.x - ox) * (e.x - ox) + (e.y - oy) * (e.y - oy)); bp = b.big ? pHitBig(od) : pHit(od); }
      }
      if (be) { b.p = bp; committed[be.id].push(b); }
    }

    // ---------- movement: the kill ring round the focus ----------
    const anchors = {};
    const pathBlocked = (ux, uy, ax, ay) => {
      for (const w of walls) if (segRect(ux, uy, ax, ay, w.x - 22, w.y - 22, w.w + 44, w.h + 44)) return true;
      return false;
    };
    // places on the ring: the top snowman takes the top place, so nobody crosses anybody on the way in
    const slotOf = {};
    const order = mine.slice().sort((a, b) => a.y - b.y);
    const spread = order.length === 3 ? 1 : order.length === 2 ? 0.7 : 0;
    order.forEach((u, i) => { slotOf[u.id] = PI + ((order.length - 1) / 2 - i) * CFG.slotDeg * spread * PI / 180; });
    for (const u of mine) {
      let r = u.big ? CFG.range * CFG.bigR : CFG.range;
      if (!u.big && CFG.closeK < 1) {      // close in while the enemy next to us is still reloading
        let thr = 0;
        for (const e of alive) {
          const d = Math.sqrt((e.x - u.x) ** 2 + (e.y - u.y) ** 2);
          thr += (mem.eR[e.id] < 0.2 ? 1 : 0) * (d < 100 ? 0.8 : d < 150 ? 0.2 : d < 200 ? 0.1 : 0.05);
        }
        r *= CFG.closeK + (1 - CFG.closeK) * Math.min(1, thr / CFG.closeThr);
      }
      const ang = slotOf[u.id];
      const ph = Math.floor((s.t + u.id * 0.37) / CFG.strafeFlip);
      const weave = ((ph + u.id) % 2 ? 1 : -1) * CFG.strafe;
      const j = CFG.jink * (u.big ? 0.4 : 1) * Math.sin(TAU * (s.t / CFG.jinkPeriod + u.id * 0.37));
      const place = (jj, ww) => {
        let ax = focus.x + Math.cos(ang) * r - Math.sin(ang) * jj, ay = focus.y + Math.sin(ang) * r + Math.cos(ang) * jj + ww;
        if (u === runner) { ax = gspot.x; ay = gspot.y; }
        ay = clamp(ay, 30, H - 30);
        ax = clamp(ax, Math.max(30, zone.x0 + 26), Math.min(W - 30, zone.x1 - 26));
        return outOfWalls({ x: ax, y: ay }, walls, R.unitRadius + 6);
      };
      const base = place(0, 0);        // where the snowman is headed if nothing is in the way
      let an = place(j, weave);        // where it would like to stand right now (shuffling)
      const wp = steerTarget(u.x, u.y, base.x, base.y, walls, W, H, mem.wp && mem.wp[u.id]);
      mem.wp = mem.wp || {};
      mem.wp[u.id] = wp || null;
      if (!wp && pathBlocked(u.x, u.y, an.x, an.y)) an = base;   // the shuffle would drag us into the snow
      anchors[u.id] = wp ? { x: wp.x, y: wp.y, far: an } : an;
    }
    // keep the team from stacking
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      const a = anchors[mine[i].id], b = anchors[mine[j].id];
      const dy = b.y - a.y;
      if (Math.abs(dy) < CFG.stack && Math.abs(b.x - a.x) < CFG.stack) {
        const push = (CFG.stack - Math.abs(dy)) / 2 * (dy >= 0 ? 1 : -1);
        a.y = clamp(a.y - push, 30, H - 30); b.y = clamp(b.y + push, 30, H - 30);
      }
    }

    for (const u of mine) {
      const an = anchors[u.id];
      // which balls can reach me at all?
      const th = [];
      let horizon = 10;
      for (const b of balls) {
        const rx = u.x - b.x, ry = u.y - b.y;
        const vv = b.sp * b.sp;
        const tc = (rx * b.vx + ry * b.vy) / vv;
        if (tc < -0.1 || tc > b.tLeft + 0.1) continue;
        const px = b.x + b.vx * tc - u.x, py = b.y + b.vy * tc - u.y;
        const miss = Math.sqrt(px * px + py * py);
        const reach = b.hitR + spd * Math.max(0, tc) + 12;
        if (miss > reach) continue;
        if (b.mine) {   // my own throw, right after release: cannot touch me
          const d0 = Math.sqrt(rx * rx + ry * ry);
          if (d0 < 50 && rx * b.vx + ry * b.vy > 0) continue;
        }
        th.push(b);
        horizon = Math.max(horizon, Math.min(42, Math.ceil((Math.min(tc, b.tLeft) + 0.25) / dt)));
      }
      let best = null, bs = -Infinity;
      const cands = DIRS.slice();
      cands.push([0, 0]);
      const calm = th.length === 0;
      for (const d of cands) {
        let x = u.x, y = u.y, hit = Infinity, clear = Infinity;
        for (let k = 1; k <= horizon; k++) {
          const t = k * dt;
          let mx = d[0], my = d[1];
          if (k > CFG.dodgeSteps) {
            const ax = an.x - x, ay = an.y - y, al = Math.sqrt(ax * ax + ay * ay);
            if (al > 6) { mx = ax / al; my = ay / al; } else { mx = 0; my = 0; }
          }
          let step = spd * dt;
          if (calm) { const dd = Math.sqrt((an.x - x) ** 2 + (an.y - y) ** 2); if (dd < step) step = dd; }   // nothing to dodge: step onto the spot, do not overshoot
          x += mx * step; y += my * step;
          x = clamp(x, R.unitRadius, W - R.unitRadius); y = clamp(y, R.unitRadius, H - R.unitRadius);
          for (let i = 0; i < th.length; i++) {
            const b = th[i];
            if (t > b.tLeft) continue;
            const ex = b.x + b.vx * t - x, ey = b.y + b.vy * t - y;
            const c = Math.sqrt(ex * ex + ey * ey) - b.hitR;
            if (c < 0 && t < hit) hit = t;
            if (c < clear) clear = c;
          }
        }
        let sc;
        if (hit < Infinity) sc = -1000 + hit * 200;
        else sc = Math.min(clear, 26) * CFG.wClear;
        const ea = Math.sqrt((x - an.x) ** 2 + (y - an.y) ** 2);
        sc -= ea * CFG.wAnchor;
        if (x < zone.x0 + 8) sc -= 40; if (x > zone.x1 - 8) sc -= 40;
        if (sc > bs) { bs = sc; best = d; }
      }
      out[me.indexOf(u)].move = best;
    }

    // ---------- throws: pile onto the weakest, never onto a target that is already finished ----------
    const ready = [];
    for (const u of mine) if (u.reload <= 0) ready.push(u);
    if (ready.length) {
      const aimFor = (u, e, com) => bestAim(u, e, com, vE[e.id], s, R, W, H, spd, blocked, mine);
      const ballOf = (u, a, p) => ({ x: u.x, y: u.y, vx: Math.cos(a.th) * (u.big ? R.bigBallSpeed : R.ballSpeed), vy: Math.sin(a.th) * (u.big ? R.bigBallSpeed : R.ballSpeed),
        hitR: R.unitRadius + (u.big ? R.bigBallRadius : R.ballRadius), big: u.big, p });
      const pend = {};
      for (const e of alive) {
        let p = 0;
        for (const b of committed[e.id]) p += (b.p === undefined ? 0.3 : b.p) * (b.big ? 2 : 1);
        pend[e.id] = p;
      }
      for (const u of ready) {
        const dmg = u.big ? 2 : 1;
        let best = null, bv = 0;
        for (const e of alive) {
          if (pend[e.id] >= e.hp - CFG.over) continue;                      // already dealt with
          const a = aimFor(u, e, committed[e.id]);
          if (!a || (CFG.holdBlocked && !a.central)) continue;
          const d0 = Math.sqrt((e.x - u.x) ** 2 + (e.y - u.y) ** 2);
          const p = Math.min(0.98, (u.big ? pHitBig(d0) : pHit(d0)) * (0.4 + 1.2 * a.c));
          const kill = pend[e.id] + dmg >= e.hp - CFG.over ? CFG.killBonus : 0;
          const waste = Math.max(0, dmg - e.hp) * 0.3;
          const val = p * (1 + 0.35 * (3 - e.hp) + kill) * (1 - waste);
          if (val > bv) { bv = val; best = { e, a, d0, p }; }
        }
        if (!best) {
          // never hold a loaded snowball: plain shot at the nearest enemy we can actually reach
          let nd = Infinity;
          for (const e of alive) {
            if (pend[e.id] >= e.hp - CFG.over) continue;
            const d0 = Math.sqrt((e.x - u.x) ** 2 + (e.y - u.y) ** 2);
            if (d0 > R.range + 20 || d0 >= nd) continue;
            if (blocked(u.x, u.y, e.x, e.y, 7)) continue;
            const th = Math.atan2(e.y - u.y, e.x - u.x), ux = Math.cos(th), uy = Math.sin(th);
            let fr = false;
            const margin = R.unitRadius + R.ballRadius + 4 + d0 * 0.075;
            for (const f of mine) {
              if (f === u) continue;
              if (distSeg(f.x, f.y, u.x, u.y, u.x + ux * (d0 + 60), u.y + uy * (d0 + 60)) < margin) { fr = true; break; }
            }
            if (fr) continue;
            nd = d0; best = { e, a: { th, c: 0 }, d0, p: 0.4 * (u.big ? pHitBig(d0) : pHit(d0)) };
          }
        }
        if (!best) continue;
        // a big snowball is worth 2 damage: keep it until the throw is likely to land, but not forever
        if (u.big && best.d0 > CFG.bigRange && s.t < R.roundTime - 6 && s.t - (mem.bigT[u.id] || 0) < CFG.bigHold) continue;
        const e = best.e, a = best.a;
        const dist = Math.sqrt((e.x - u.x) ** 2 + (e.y - u.y) ** 2);
        out[me.indexOf(u)].throw = [u.x + Math.cos(a.th) * dist, u.y + Math.sin(a.th) * dist];
        committed[e.id].push(ballOf(u, a, best.p));
        pend[e.id] += best.p * dmg;
      }
    }

    // ---------- a word for the crowd, now and then ----------
    const nA = alive.length;
    const pick = a => a[(mem.sayN = (mem.sayN || 0) + 1) % a.length];
    let line = null, who = null;
    if (s.t < 0.1) { line = TAUNT.start[0]; who = mine[1] || mine[0]; }
    else if (mem.nA !== undefined && nA < mem.nA) { line = pick(TAUNT.kill); who = mine[0]; }
    else if (s.t - (mem.sayT || -99) > 4) {
      for (const u of mine) if (u.big && mem.bigT[u.id] !== undefined && s.t - mem.bigT[u.id] < 0.05) { line = pick(TAUNT.gift); who = u; }
      if (!line) for (const u of mine) if (u.hp === 1 && !mem.hurt[u.id]) { mem.hurt[u.id] = 1; line = pick(TAUNT.hurt); who = u; }
      if (!line && mine.length > nA && s.t > 12 && s.t - (mem.sayT || -99) > 9) { line = pick(TAUNT.ahead); who = mine[mine.length - 1]; }
    }
    mem.nA = nA;
    if (line && who && s.t - (mem.sayT || -99) > 3.5) { out[me.indexOf(who)].say = line; mem.sayT = s.t; }
    return out;
  }
});

})();
