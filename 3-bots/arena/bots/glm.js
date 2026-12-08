// Обёртка только для показа двух ботов на одной странице (одинаковые имена переменных). Код бота ниже без изменений.
(function(){
// Avalanche — simulation-based dodging, velocity-led shots, one-on-one duels at close range,
// gift control, storm play.
registerBot({
  name: 'Avalanche',
  plan: 'Dodge every ball, duel them one on one up close, steal every gift.',
  think(s, mem) {
    const R = s.rules, dt = 1 / 30, W = s.field.w, H = s.field.h, ur = R.unitRadius;
    if (!mem.init) {
      mem.init = true; mem.ePrev = {}; mem.ev = {}; mem.rng = 20251207;
      mem.strafe = [1, 1, 1]; mem.strafeT = [0, 0, 0]; mem.koT = -10;
    }
    const rnd = () => { mem.rng = (mem.rng * 1664525 + 1013904223) >>> 0; return mem.rng / 4294967296; };
    const enemies = s.enemies.filter(e => e.alive);
    const mine = s.me.filter(u => u.alive);
    if (!enemies.length || !mine.length) return s.me.map(() => ({}));

    // enemy velocity (smoothed)
    let koNow = false;
    for (const e of s.enemies) {
      const p = mem.ePrev[e.id];
      if (p && p.alive && !e.alive) koNow = true;
      const v = p && e.alive && p.alive ? { x: (e.x - p.x) / dt, y: (e.y - p.y) / dt } : { x: 0, y: 0 };
      const sv = mem.ev[e.id] || { x: 0, y: 0 };
      sv.x += (v.x - sv.x) * 0.3; sv.y += (v.y - sv.y) * 0.3;
      mem.ev[e.id] = sv; mem.ePrev[e.id] = { x: e.x, y: e.y, alive: e.alive };
    }

    // --- numbers & HP situation ---
    const myHp = mine.reduce((a, u) => a + u.hp, 0), enHp = enemies.reduce((a, e) => a + e.hp, 0);
    const manDiff = mine.length - enemies.length;
    const hpDiff = myHp - enHp;
    // engagement distance: press when ahead, keep back when behind
    let want = 130;
    if (manDiff < 0 || hpDiff < -2) want = 190;
    else if (manDiff > 0 || hpDiff > 2) want = 100;
    const zoneW = s.zone.x1 - s.zone.x0;

    // --- gift plan ---
    const gts = R.giftTimes || [];
    let giftSpot = s.gift ? { x: s.gift.x, y: s.gift.y } : null, giftAt = s.t;
    if (!giftSpot) for (const gt of gts) if (s.t < gt && gt - s.t < 6) {
      giftSpot = { x: W / 2, y: H / 2 };
      for (const w of s.walls) if (circleRect(W / 2, H / 2, R.giftRadius, w)) { giftSpot.y = 40; break; }
      giftAt = gt; break;
    }
    let runner = -1;
    if (giftSpot) {
      let best = Infinity, bestE = Infinity, bestU = null;
      for (const u of mine) { const d = hyp(giftSpot.x - u.x, giftSpot.y - u.y); const pen = lineClear(s, u.x, u.y, giftSpot.x, giftSpot.y, ur) ? 0 : 150; if (d + pen < best) { best = d + pen; bestU = u; } }
      for (const e of enemies) bestE = Math.min(bestE, hyp(giftSpot.x - e.x, giftSpot.y - e.y));
      const myT = best / R.speed, enT = bestE / R.speed, lead = s.gift ? 0 : (giftAt - s.t);
      if (myT <= enT + lead + 0.6) runner = bestU.id;   // we can get there first (or in time)
    }

    // ball lifetimes (ticks until a ball hits a wall / leaves)
    const KH = 14;
    const ballLife = s.balls.map(b => {
      const r = b.big ? R.bigBallRadius : R.ballRadius;
      for (let k = 1; k <= KH; k++) {
        const bx = b.x + b.vx * k * dt, by = b.y + b.vy * k * dt;
        for (const w of s.walls) if (circleRect(bx, by, r, w)) return k;
        if (bx < -20 || bx > W + 20 || by < -20 || by > H + 20) return k;
      }
      return KH;
    });

    const cmds = [];
    for (const u of mine) {
      // each snowman fights his own target: the nearest one he has a clear line to (slightly prefers wounded)
      let target = null, best = Infinity;
      for (const e of enemies) {
        const d = hyp(e.x - u.x, e.y - u.y), clear = lineClear(s, u.x, u.y, e.x, e.y, R.ballRadius + 2);
        const sc = d + (clear ? 0 : 250) + e.hp * 20;
        if (sc < best) { best = sc; target = e; }
      }
      const ev = target ? mem.ev[target.id] || { x: 0, y: 0 } : { x: 0, y: 0 };
      const dxT = target ? target.x - u.x : 1, dyT = target ? target.y - u.y : 0, dT = hyp(dxT, dyT) || 1;

      // --- throw ---
      const cmd = {};
      if (target && u.reload <= 0) {
        const sp = u.big ? R.bigBallSpeed : R.ballSpeed;
        const aim = lead(u, target, ev, sp);
        const d = hyp(aim.x - u.x, aim.y - u.y);
        const maxD = u.big ? 260 : R.range - 60;
        if (d < maxD && d > 25 && lineClear(s, u.x, u.y, aim.x, aim.y, R.ballRadius + 2) && !friendInLine(s, u, aim.x, aim.y)) cmd.throw = [aim.x, aim.y];
      }

      // --- movement goal ---
      let gx = 0, gy = 0;
      if (u.id === runner) {
        const d = hyp(giftSpot.x - u.x, giftSpot.y - u.y) || 1;
        gx = (giftSpot.x - u.x) / d; gy = (giftSpot.y - u.y) / d;
      } else if (target) {
        const nx = dxT / dT, ny = dyT / dT;
        let radial = 0;
        if (dT > want + 40) radial = 1; else if (dT < want - 50) radial = -1;
        if (mem.strafeT[u.id] <= 0) { mem.strafe[u.id] = rnd() < 0.5 ? -1 : 1; mem.strafeT[u.id] = 0.25 + rnd() * 0.6; }
        mem.strafeT[u.id] -= dt;
        const sd = mem.strafe[u.id];
        gx = nx * radial - ny * sd * 0.9; gy = ny * radial + nx * sd * 0.9;
      } else { gx = 1; gy = 0; }
      // separation from teammates
      for (const o of mine) if (o.id !== u.id) {
        const dx = u.x - o.x, dy = u.y - o.y, d = hyp(dx, dy);
        if (d < 90 && d > 0.01) { gx += dx / d * (90 - d) / 90 * 1.5; gy += dy / d * (90 - d) / 90 * 1.5; }
      }
      // edges
      if (u.y < 50) gy += (50 - u.y) / 50 * 1.5;
      if (u.y > H - 50) gy -= (u.y - (H - 50)) / 50 * 1.5;
      if (u.x < 40) gx += 1;
      // storm: get inside the safe band with margin
      if (s.t > R.stormStart - 1) {
        const m = Math.min(40, zoneW / 2 - 30);
        if (u.x < s.zone.x0 + m) gx += 3 * (1 + (s.zone.x0 + m - u.x) / 60);
        if (u.x > s.zone.x1 - m) gx -= 3 * (1 + (u.x - (s.zone.x1 - m)) / 60);
      }
      // keep away from walls
      for (const w of s.walls) { const p = circleRect(u.x, u.y, ur + 16, w); if (p) { gx += p.x / 16; gy += p.y / 16; } }
      const gl = hyp(gx, gy);
      if (gl > 1) { gx /= gl; gy /= gl; }

      // --- dodge ---
      const mv = bestDodge(s, u, ballLife, gx, gy);
      cmd.move = [mv.x, mv.y];
      cmds.push(cmd);
    }

    // taunts (only on commands of living snowmen)
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const sayRnd = text => { const c = cmds[Math.floor(rnd() * cmds.length)]; if (c) c.say = text; };
    if (koNow && s.t - mem.koT > 4) { mem.koT = s.t; sayRnd(pick(TAUNTS_KO)); }
    else if (s.t < 0.05 && cmds[0]) cmds[0].say = TAUNTS_START[s.round % TAUNTS_START.length];
    else if (rnd() < 0.003) sayRnd(pick(TAUNTS));

    const out = new Array(s.me.length).fill(null);
    let k = 0;
    for (let i = 0; i < s.me.length; i++) out[i] = s.me[i].alive ? cmds[k++] : {};
    return out;
  }
});

const TAUNTS_START = ['Here comes the avalanche.', 'Cold front incoming.', 'Three of us. Three of you. One storm.', 'Avalanche!'];
const TAUNTS_KO = ['Melted!', 'One down.', 'Snow place to hide.', 'Chill out. Permanently.'];
const TAUNTS = ['Is that all?', 'Too slow.', 'Catch!', 'Snow body hits us.', 'Our snowball, your face.'];

// ---------- helpers (module scope, pure) ----------
const TAU = Math.PI * 2;
function hyp(x, y) { return Math.sqrt(x * x + y * y); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function circleRect(cx, cy, r, w) {
  const nx = clamp(cx, w.x, w.x + w.w), ny = clamp(cy, w.y, w.y + w.h);
  const dx = cx - nx, dy = cy - ny, d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  if (d2 > 1e-9) { const d = Math.sqrt(d2); return { x: dx / d * (r - d), y: dy / d * (r - d) }; }
  const l = cx - w.x, rr = w.x + w.w - cx, t = cy - w.y, b = w.y + w.h - cy, m = Math.min(l, rr, t, b);
  if (m === l) return { x: -(l + r), y: 0 };
  if (m === rr) return { x: rr + r, y: 0 };
  if (m === t) return { x: 0, y: -(t + r) };
  return { x: 0, y: b + r };
}
function segRect(ax, ay, bx, by, rx, ry, rw, rh) {
  const dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dy, dy], q = [ax - rx, rx + rw - ax, ay - ry, ry + rh - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return -1; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
    else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }
  return t0;
}
function lineClear(s, ax, ay, bx, by, pad) {
  for (const w of s.walls) if (segRect(ax, ay, bx, by, w.x - pad, w.y - pad, w.w + 2 * pad, w.h + 2 * pad) >= 0) return false;
  return true;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const k = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return { d: hyp(ax + dx * k - px, ay + dy * k - py), k };
}
function friendInLine(s, u, tx, ty) {
  for (const o of s.me) {
    if (!o.alive || o.id === u.id) continue;
    const r = distSeg(o.x, o.y, u.x, u.y, tx, ty);
    const margin = 18 + 6 + 0.085 * (r.k * hyp(tx - u.x, ty - u.y)) + 4;
    if (r.d < margin && r.k > 0.05) return true;
  }
  return false;
}
function lead(u, e, v, sp) {
  let T = hyp(e.x - u.x, e.y - u.y) / sp;
  let px = e.x, py = e.y;
  for (let i = 0; i < 3; i++) { px = e.x + v.x * T * 0.6; py = e.y + v.y * T * 0.6; T = hyp(px - u.x, py - u.y) / sp; }
  return { x: px, y: py };
}
// pick the move direction (16 + stand + goal) that avoids every ball longest, then keeps the margin
function bestDodge(s, u, ballLife, gx, gy) {
  const R = s.rules, dt = 1 / 30, ur = R.unitRadius, W = s.field.w, H = s.field.h;
  const K = 14;
  const rel = [];
  for (let i = 0; i < s.balls.length; i++) {
    const b = s.balls[i];
    const rx = u.x - b.x, ry = u.y - b.y, vv = b.vx * b.vx + b.vy * b.vy;
    if (vv < 1) continue;
    const tc = (rx * b.vx + ry * b.vy) / vv;
    if (tc < -0.1 || tc > K * dt) continue;
    const miss = hyp(b.x + b.vx * tc - u.x, b.y + b.vy * tc - u.y);
    const reach = R.speed * Math.max(0, tc) + ur + (b.big ? 12 : 6) + 12;
    if (miss > reach) continue;
    rel.push({ b, life: ballLife[i], r: b.big ? R.bigBallRadius : R.ballRadius });
  }
  if (!rel.length) return { x: gx, y: gy };
  let best = null;
  const cand = [];
  for (let c = 0; c < 16; c++) { const a = c * TAU / 16; cand.push([Math.cos(a), Math.sin(a)]); }
  cand.push([0, 0]); cand.push([gx, gy]);
  if (gx || gy) { const ga = Math.atan2(gy, gx); for (const da of [-0.35, 0.35]) cand.push([Math.cos(ga + da), Math.sin(ga + da)]); }
  for (let c = 0; c < cand.length; c++) {
    const mx = cand[c][0], my = cand[c][1];
    let x = u.x, y = u.y, hitStep = K + 1, margin = 1e9;
    for (let k = 1; k <= K; k++) {
      x += mx * R.speed * dt; y += my * R.speed * dt;
      for (const w of s.walls) { const p = circleRect(x, y, ur, w); if (p) { x += p.x; y += p.y; } }
      x = clamp(x, ur, W - ur); y = clamp(y, ur, H - ur);
      for (const rb of rel) {
        if (k > rb.life) continue;
        const d = hyp(rb.b.x + rb.b.vx * k * dt - x, rb.b.y + rb.b.vy * k * dt - y) - rb.r;
        if (d < ur && k < hitStep) hitStep = k;
        if (d < margin) margin = d;
      }
      if (hitStep <= k) break;
    }
    const align = mx * gx + my * gy;
    const score = hitStep * 1000 + Math.min(margin, 50) + align * 3;
    if (!best || score > best.score) best = { score, x: mx, y: my };
  }
  return { x: best.x, y: best.y };
}

})();
