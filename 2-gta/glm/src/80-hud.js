// ---------------------------------------------------------------------------
// HUD: stars, money, minimap, objective, prompts, subtitles, cards, big map
// ---------------------------------------------------------------------------
const HUD = {
  stars: 0, evading: false, promptText: null, sub: null, subT: 0, subQueue: [], tickerT: 0, mapRot: 0, shakeAmp: 0, flash: 0, cardT: 0, money: 0,
  init() {
    $('hud').classList.remove('hidden');
    this.starsEl = $('stars');
    for (let i = 0; i < 5; i++) this.starsEl.appendChild(el('div', 'star', `<svg viewBox="0 0 24 24"><path class="outline" d="${StarPath}" fill="none" stroke="rgba(255,244,224,.55)" stroke-width="1.6"/><path class="fill" d="${StarPath}" fill="#ffd166"/></svg>`));
    this.starEls = [...this.starsEl.children];
    this.mapCtx = $('minimap').getContext('2d');
    this.obj = $('objective'); this.objText = $('objText'); this.objDist = $('objDist'); this.hint = $('hint');
    this.speedEl = $('speed'); this.healthEl = $('health').firstElementChild; this.carHealthEl = $('carhealth').firstElementChild;
    this.subEl = $('subtitle'); this.promptEl = $('prompt'); this.moneyEl = $('money'); this.tickerEl = $('ticker'); this.radioEl = $('radio'); this.damageEl = $('damageflash'); this.choiceEl = $('choice'); this.cardEl = $('card');
    this.bigmap = $('bigmap'); this.mapCanvas = $('mapcanvas');
    $('health').parentElement.style.display = ''; $('carhealth').style.opacity = 0;
    this.radioEl.innerHTML = '<b>KCAL 88.1</b>NIGHTDRIVE<span class="eq"><span></span><span></span><span></span><span></span></span>';
    this.mapRot = 0;
  },
  setStars(n, evading) {
    if (n === this.stars && evading === this.evading) return;
    this.stars = n; this.evading = evading;
    this.starEls.forEach((e, i) => e.classList.toggle('on', i < n));
    this.starsEl.classList.toggle('evading', evading);
  },
  starsFlash(n) { this.obj.classList.remove('flash'); void this.obj.offsetWidth; this.obj.classList.add('flash'); },
  setEvading(on) { this.evading = on; this.starsEl.classList.toggle('evading', on); },
  objective(text, x, z, hint) {
    if (text) { this.objText.textContent = text; this.obj.classList.remove('flash'); void this.obj.offsetWidth; this.obj.classList.add('flash'); }
    this.target = x !== undefined ? { x, z } : null;
    if (hint !== undefined) this.hint.textContent = hint || '';
  },
  prompt(text, key) {
    if (!text) { if (this.promptText !== null) { this.promptEl.textContent = ''; this.promptText = null; } return; }
    if (this.promptText === text) return;
    this.promptText = text; this.promptEl.innerHTML = `<b>${key || 'F'}</b>${text}`;
  },
  subtitle(who, text, dur = 3.5) {
    this.subQueue.push({ who, text, dur });
  },
  say(who, text, dur) { this.subQueue.length = 0; this.subT = 0; this.subQueue.push({ who, text, dur }); },
  ticker(who, text) { this.tickerEl.innerHTML = `<span class="k">${who}</span> ${text}`; this.tickerEl.classList.add('show'); this.tickerT = 7; },
  flashDamage(a) { this.flash = Math.max(this.flash, a); },
  shake(a) { Camera.shakeBy(a); },
  setCine(on) { $('hud').classList.toggle('cine', on); },
  card(big, small, cls, dur, onDone) {
    this.cardEl.className = 'screen ' + (cls || ''); this.cardEl.classList.remove('hidden');
    this.cardEl.innerHTML = `<div class="big">${big}</div><div class="small">${small}</div>`;
    this.cardT = dur; this.cardDone = onDone;
    Audio2.stinger(cls && cls.includes('busted') ? 'busted' : cls && cls.includes('wasted') ? 'wasted' : 'card');
  },
  choice(options, cb) {
    this.choiceEl.innerHTML = ''; this.choiceEl.classList.remove('hidden'); this.choiceCb = cb;
    options.forEach((o, i) => { const b = el('button', '', `<span class="key">${i + 1}</span>${o}`); b.onclick = () => this.pickChoice(i); this.choiceEl.appendChild(b); });
    this.choiceN = options.length; Game.paused = true;
  },
  pickChoice(i) { this.choiceEl.classList.add('hidden'); Game.paused = false; const cb = this.choiceCb; this.choiceCb = null; if (cb) cb(i); },
  addMoney(n) { this.money += n; this.moneyEl.textContent = fmtMoney(this.money); this.moneyEl.dataset.delta = (n >= 0 ? '+' : '') + fmtMoney(n).replace('$', '$'); this.moneyEl.classList.remove('delta'); void this.moneyEl.offsetWidth; this.moneyEl.classList.add('delta'); },
  update(dt) {
    const P = Player;
    // stars (already set by police, keep in sync)
    // health bars
    this.healthEl.style.transform = `scaleX(${clamp(P.health / P.maxHealth, 0, 1)})`;
    if (P.driving && P.car) { $('carhealth').style.opacity = 1; this.carHealthEl.style.transform = `scaleX(${clamp(P.car.health / P.car.maxHealth, 0, 1)})`; }
    else $('carhealth').style.opacity = 0;
    // speed
    const sp = P.car ? Math.hypot(P.car.vx, P.car.vz) : 0;
    this.speedEl.innerHTML = P.driving ? `${Math.round(sp * 3.6)}<small>KM/H</small>` : (P.sprint ? `<small>SPRINT</small>` : '');
    // objective distance
    if (this.target) {
      const d = Math.hypot(this.target.x - P.x, this.target.z - P.z);
      this.objDist.textContent = d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
    } else this.objDist.textContent = '';
    // subtitles
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) { this.subEl.innerHTML = ''; } }
    if (this.subT <= 0 && this.subQueue.length) {
      const s = this.subQueue.shift(); this.subEl.innerHTML = `<span class="who ${s.who}">${SPEAKERS[s.who] || s.who}</span>${s.text}`;
      this.subT = s.dur || 3.5; Audio2.voice(s.who, s.text);
    }
    // ticker fade
    if (this.tickerT > 0) { this.tickerT -= dt; if (this.tickerT <= 0) this.tickerEl.classList.remove('show'); }
    // damage flash
    this.damageEl.style.opacity = this.flash.toFixed(2); this.flash = Math.max(0, this.flash - dt * 1.5);
    // card
    if (this.cardT > 0) { this.cardT -= dt; if (this.cardT <= 0) { this.cardEl.classList.add('hidden'); const cb = this.cardDone; this.cardDone = null; if (cb) cb(); } }
    this.drawMap();
    // death by health
    if (P.health <= 0 && !P.dead) P.die('health');
  },
  blip(ctx, x, z, k, color, r = 5, stroke = '#0b1220') {
    ctx.beginPath(); ctx.arc(x * k, z * k, r, 0, TAU); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke();
  },
  drawMap() {
    const ctx = this.mapCtx, W = 392, R = W / 2, k = 1.5; // screen px per metre
    const px = Player.x, pz = Player.z;
    const yaw = Player.driving && Player.car ? Player.car.ry : Camera.yaw;
    ctx.clearRect(0, 0, W, W);
    ctx.save(); ctx.beginPath(); ctx.arc(R, R, R - 2, 0, TAU); ctx.clip();
    ctx.fillStyle = '#0b1a22'; ctx.fillRect(0, 0, W, W);
    ctx.translate(R, R); ctx.rotate(yaw + PI);
    // static map: 1024 px covers 1200 m
    ctx.drawImage(World.mapCanvas, (-600 - px) * k, (-600 - pz) * k, 1200 * k, 1200 * k);
    // cops
    for (const c of Police.cars) if (!c.dead) this.blip(ctx, c.x - px, c.z - pz, k, '#4d8dff', 4);
    for (const o of Police.officers) if (!o.dead) this.blip(ctx, o.x - px, o.z - pz, k, '#4d8dff', 3);
    if (Police.heli && Police.heli.active) this.blip(ctx, Police.heli.x - px, Police.heli.z - pz, k, '#bcd4ff', 6);
    // mission target / Duchess / garage
    if (this.target) {
      const bx = this.target.x - px, bz = this.target.z - pz; let d = Math.hypot(bx, bz); const maxD = R / k - 14;
      const sx = d > maxD ? bx / d * maxD : bx, sz = d > maxD ? bz / d * maxD : bz;
      this.blip(ctx, sx, sz, k, '#ffd166', 6, '#1a1200');
    }
    if (Vehicles.duchess && !Player.car?.duchess && Mission && Mission.duchessBlip) this.blip(ctx, Vehicles.duchess.x - px, Vehicles.duchess.z - pz, k, '#ff3d8a', 5);
    ctx.restore();
    // player arrow (always up)
    ctx.save(); ctx.translate(R, R); ctx.fillStyle = '#fff4e0'; ctx.strokeStyle = '#0b1220'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  },
};
const SPEAKERS = { nico: 'NICO', duchess: 'DUCHESS', police: 'POLICE RADIO', mother: 'MOTHER', voss: 'VOSS', radio: 'KCAL 88.1', marina: 'DOCKWORKER', dispatch: 'DISPATCH', hers: 'MOTHER' };
