// ---------------------------------------------------------------------------
// Boot + main loop
// ---------------------------------------------------------------------------
const Game = {
  state: 'loading', ready: false, time: 0, paused: false, lastView: 'street',
  update(dt) {
    World.time += dt;
    if (World.waterMat) { World.waterMat.uniforms.time.value = Game.time; World.waterMat.uniforms.night.value = Render.night; World.waterMat.uniforms.sunDir.value.copy(Render.sunDir); World.waterMat.uniforms.sunColor.value.copy(Render.sun.color); World.waterMat.uniforms.skyColor.value.copy(Render.sky.material.uniforms.horizonColor.value); }
    if (World.lighthouseBeam) { World.lighthouseBeam.rotation.y = Game.time * 0.6; World.lighthouseBeam.material.opacity = Render.night * 0.28; World.lighthouseLantern.material.emissiveIntensity = 0.3 + Render.night * 2.5; }
    if (World.towerBeacon) World.towerBeacon.material.emissiveIntensity = 2 + Math.sin(Game.time * 4) * 1.5;
    if (World.policeBeacon) World.policeBeacon.material.emissiveIntensity = 1.5 + Math.sin(Game.time * 6) * 1.5;
    Player.update(dt);
    Vehicles.update(dt);
    Peds.update(dt);
    Police.update(dt);
    Mission.update(dt);
    HUD.update(dt);
    Audio2.update(dt);
    // time of day drifts slowly from sunset into night as the episode plays
    if (this.state === 'play') Render.setDayTime(Render.dayTime + dt * 0.00055);
    // police tracers
    if (Police.tracers) for (let i = Police.tracers.length - 1; i >= 0; i--) { const t = Police.tracers[i]; t.t += dt; t.line.material.opacity = 1 - t.t / 0.12; if (t.t > 0.12) { Render.scene.remove(t.line); t.line.geometry.dispose(); Police.tracers.splice(i, 1); } }
  },
  // respawn at the last checkpoint (after WASTED / BUSTED)
  restartCheckpoint() {
    const cp = Mission.checkpoint || { x: 200, z: 142, h: PI, stage: 0 };
    Player.dead = false; Player.health = Player.maxHealth; Player.vy = 0; Player.vx = Player.vz = 0;
    if (Player.driving) Player.exitCar(true);
    Player.teleport(cp.x, cp.z, cp.h || 0); Player.node.visible = true; Player.setAnim('idle');
    Police.clearWanted();
    Camera.mode = 'foot'; Camera.snapBehind();
    // give back a car when the checkpoint had one
    // the car comes back next to the player, never inside a wall
    const cs = World.safeSpot(cp.x + Math.cos(cp.h || 0) * 4, cp.z - Math.sin(cp.h || 0) * 4, 1.3, null, 10);
    if (cp.duchess && Vehicles.duchess) { const d = Vehicles.duchess; d.x = cs.x; d.z = cs.z; d.ry = cp.h || 0; d.vx = d.vz = 0; d.dead = false; d.onFire = 0; d.health = d.maxHealth; d.node.visible = true; }
    else if (cp.car) { const c = Vehicles.spawn(cp.car, cs.x, cs.z, cp.h || 0, {}); if (c) c.setPaint(0xd8102f, 0.5); }
    if (Mission.stage >= 4 && Mission.stage <= 6 && !Player.car) HUD.objective('Get back to the Duchess', Vehicles.duchess ? Vehicles.duchess.x : cp.x, Vehicles.duchess ? Vehicles.duchess.z : cp.z);
    HUD.setStars(0, false);
    Input.requestLock();
  },
  onPointerUnlock() { if (Game.state === 'play' && !Mission.cutscene && !HUD.choiceCb) Title.pause(); },
};

const VIEWS = {
  aerial: { pos: [-330, 230, 420], look: [40, 0, -60] },
  street: { pos: [212, 3.2, 82], look: [196, 2, 100] },
  downtown: { pos: [-120, 40, 180], look: [40, 20, -40] },
  marina: { pos: [60, 10, 240], look: [110, 2, 290] },
  pier: { pos: [150, 14, 400], look: [120, 6, 446] },
  hill: { pos: [60, 50, -300], look: [0, 40, -480] },
  residential: { pos: [-220, 12, 150], look: [-260, 4, 220] },
  docks: { pos: [300, 30, 100], look: [400, 8, -100] },
  police: { pos: [-90, 8, -100], look: [-120, 10, -130] },
};
// debug/fly views: a static camera that ignores gameplay
let freeCam = false;
function setView(name) {
  const v = VIEWS[name]; if (!v) return;
  Camera.cine = null; Camera.mode = 'free'; freeCam = true;
  Render.camera.position.set(...v.pos); Render.camera.lookAt(...v.look); Game.lastView = name;
}

async function boot() {
  const status = $('loadStatus'), bar = document.querySelector('#loading .bar i');
  try {
    Input.init($('gl'));
    status.textContent = 'Loading models';
    await Assets.load((p, name) => { bar.style.width = Math.round(p * 80) + '%'; if (name) status.textContent = 'Loading · ' + name; });
    status.textContent = 'Building Calypso City';
    await new Promise((r) => setTimeout(r, 20));
    Render.init();
    World.build();
    Render.setDayTime(0.02);
    status.textContent = 'Waking up the city';
    await new Promise((r) => setTimeout(r, 10));
    const mark = (n) => { if (DEBUG) console.log('boot: ' + n + ' ' + performance.now().toFixed(0) + 'ms'); };
    mark('hud'); HUD.init(); mark('audio'); Audio2.init(); mark('camera'); Camera.init(); mark('player'); Player.init(); mark('vehicles'); Vehicles.init(); mark('peds'); Peds.init(); mark('police'); Police.init(); mark('mission'); Mission.init(); mark('done');
    Game.ready = true;
    if (DEBUG) { $('stats').style.display = 'block'; $('fps').style.display = 'block'; }
    requestAnimationFrame(animate);
    if (typeof Title !== 'undefined' && Title.show) Title.show(); else { $('loading').classList.add('hidden'); setView('street'); }
  } catch (e) {
    console.error(e); status.textContent = 'Error: ' + e.message; status.style.color = '#ff6b6b';
  }
}

let _last = performance.now(), _acc = 0, _fpsAcc = 0, _fpsN = 0;
function animate(now) {
  requestAnimationFrame(animate);
  let dt = (now - _last) / 1000; _last = now;
  if (dt > 0.1) dt = 0.1;
  Game.time += dt;
  _fpsAcc += dt; _fpsN++;
  if (_fpsAcc > 0.5) { const fps = _fpsN / _fpsAcc; if (DEBUG) $('fps').textContent = fps.toFixed(0) + ' fps · ' + Render.renderer.info.render.calls + ' calls · ' + (Render.renderer.info.render.triangles / 1000).toFixed(0) + 'k tris'; _fpsAcc = 0; _fpsN = 0; }
  // global keys
  if (Game.state !== 'title' && Game.state !== 'loading') {
    if (Input.hit('Escape')) { if (Game.state === 'pause') Title.resume(); else if (Game.state === 'play') Title.pause(); }
    if (Input.hit('Tab')) Title.toggleMap();
    if (Input.hit('KeyM')) { const on = Audio2.toggleMute(); HUD.ticker('AUDIO', on ? 'Sound on' : 'Sound off'); }
    if (Input.hit('Digit1') && HUD.choiceCb) HUD.pickChoice(0);
    if (Input.hit('Digit2') && HUD.choiceCb) HUD.pickChoice(1);
  }
  if (Game.state === 'title') {
    // slow orbit behind the title screen
    freeCam = true; Camera.mode = 'free';
    Render.camera.position.set(-100 + Math.cos(Game.time * 0.03) * 260, 150, 120 + Math.sin(Game.time * 0.03) * 260); Render.camera.lookAt(0, 10, -40);
  } else if (freeCam && Game.state === 'play' && Game.lastView && Game.lastView !== 'street') { /* debug view stays until the player moves */ }
  if (!Game.paused && Game.state === 'play') {
    const steps = dt > 1 / 40 ? 2 : 1;
    for (let i = 0; i < steps; i++) Game.update(dt / steps);
  }
  Render.focus.set(Render.camera.position.x, 0, Render.camera.position.z);
  if (Game.state !== 'title' && !freeCam) Camera.update(dt);
  Render.update(dt, Game.time);
  Render.renderer.render(Render.scene, Render.camera);
  Input.endFrame();
}

// debug api (development only)
if (DEBUG) {
  window.__game = {
    get ready() { return Game.ready; },
    state: () => ({ state: Game.state, view: Game.lastView, calls: Render.renderer.info.render.calls, tris: Render.renderer.info.render.triangles, player: Player.state(), cars: Vehicles.all.length, cops: Police.cars.length, officers: Police.officers.length, heat: Police.heat, stars: Police.stars, evading: Police.evading, mission: Mission.stageName, stage: Mission.stage, time: +Game.time.toFixed(1), day: +Render.dayTime.toFixed(3), subs: HUD.subQueue.length, subT: +HUD.subT.toFixed(1), cutscene: Mission.cutscene, traffic: Vehicles.all.filter((c) => c.ai && c.ai.type === 'traffic').length }),
    setView: (n) => setView(n),
    scene: () => Render.scene, THREE,
    view: (px, py, pz, lx, ly, lz) => { Camera.cine = null; Camera.mode = 'free'; freeCam = true; Render.camera.position.set(px, py, pz); Render.camera.lookAt(lx, ly, lz); },
    setDayTime: (t) => Render.setDayTime(t),
    teleport: (x, z, h) => { Player.teleport(x, z, h); },
    stats: () => ({ ...Render.renderer.info.render, mem: Render.renderer.info.memory, solids: World.solids.length, circles: World.circles.length }),
    skipCutscene: () => { if (Camera.cine) { HUD.subQueue.length = 0; HUD.subT = 0; Mission.waitT = 0.01; } },
    crime: (n = 1) => Police.reportCrime('carjack', n),
    start: () => { Title.start(); freeCam = false; Camera.mode = 'foot'; },
    world: () => World, police: () => Police, missionObj: () => Mission, hud: () => HUD, player: () => Player, input: () => Input,
    cars: () => Vehicles.all.map((c) => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1), model: c.model, parked: c.parked, dead: c.dead, ai: c.ai ? c.ai.type : null, duchess: !!c.duchess })),
    car: (model, opts) => { const fx = Math.sin(Player.ry), fz = Math.cos(Player.ry); const c = Vehicles.spawn(model || 'sedan-sports', Player.x + fx * 2.6, Player.z + fz * 2.6, Player.ry, opts || {}); return c; },
    place: (x, z, h) => { Player.teleport(x, z, h); Camera.pos.set(x, Player.y + 3, z + 7); Camera.look.set(x, Player.y + 1.2, z); },
    mission: (i) => Mission.startStage(i),
    cams: () => ({ mode: Camera.mode, pos: Camera.pos.toArray().map((v) => +v.toFixed(1)), look: Camera.look.toArray().map((v) => +v.toFixed(1)), cam: Render.camera.position.toArray().map((v) => +v.toFixed(1)) }),
  };
}

boot();
