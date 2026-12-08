// PORT SABLE — entry point: boots every system, runs the state machine
// (title → play ⇄ pause / map → dead → ending) and the frame loop.
import * as THREE from 'three';
import * as A from './assets.js';
import { World, districtOf } from './world.js';
import { StaticBuilder } from './builder.js';
import { makeMaterials, U } from './materials.js';
import { Props } from './props.js';
import { buildCity, makeSign } from './city.js';
import { buildOutskirts } from './outskirts.js';
import { Gfx } from './render.js';
import { Sky } from './sky.js';
import { cars } from './vehicle.js';
import {
  START_HOUR, TIME_SCALE_MISSION, TIME_SCALE_FREE, DISTRICTS, NI, NJ, PITCH, roadX, roadZ, BEACH_Z0,
} from './config.js';
import { bus, clamp, damp } from './util.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';
import { Fx } from './fx.js';
import { Fleet } from './fleet.js';
import { Traffic } from './traffic.js';
import { Peds } from './peds.js';
import { Police } from './police.js';
import { Player } from './player.js';
import { Mission, START } from './mission.js';
import { People, preloadCharacters, HERO, FIXER, MECHANIC, COP, PED_MODELS } from './people.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const QUALITY = ['LOW', 'MEDIUM', 'HIGH'];

const game = {
  state: 'boot',            // boot | title | play | pause | map | dead | ending
  time: 0,
  hour: START_HOUR,
  timeScale: 1,
  cutscene: false,
  controlsLocked: true,
  god: false,
  money: 250,
  stats: { stolen: 0, pedsDown: 0, explosions: 0, maxStars: 0, wasted: 0, busted: 0, jumps: 0 },
};

let gfx, world, P, mats, sky, city, out, people, input, audio, hud, fx, fleet, traffic, peds, police, player, mission;
let forceSkip = false;
let stateAt = 0;
let last = performance.now(), fpsT = 0, fpsN = 0, fps = 60, slowT = 0;
let hornT = 0, wasLocked = false, deadT = 0, deadKind = 'wasted', deadFaded = false;

// ------------------------------------------------------------------ helpers
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _v = new THREE.Vector3();
const _focus = { x: 0, z: 0 };
const _sirens = [];

function districtName(x, z) {
  if (z > BEACH_Z0) return 'Ocean Drive';
  const c = clamp(Math.floor((x - roadX(0)) / PITCH), 0, NI - 2);
  const r = clamp(Math.floor((z - roadZ(0)) / PITCH), 0, NJ - 2);
  return DISTRICTS[districtOf(c, r)].name;
}

/** Is a world point inside the camera frustum?  Used to spawn things out of sight. */
game.visible = (x, y, z) => {
  const cam = gfx.camera;
  cam.updateMatrixWorld();
  _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  _fr.setFromProjectionMatrix(_pm);
  return _fr.containsPoint(_v.set(x, y, z));
};

game.beginCutscene = () => {
  game.cutscene = true;
  game.controlsLocked = true;
  hud.prompt('');
};

game.endCutscene = () => {
  game.cutscene = false;
  game.controlsLocked = game.state !== 'play';
  gfx.setCine(null);
};

game.skipPressed = () => {
  if (forceSkip) { forceSkip = false; return true; }
  return input.hit('Enter', 'Space', 'KeyF');
};

game.onWanted = (n) => {
  if (n > game.stats.maxStars) game.stats.maxStars = n;
  if (n > 0) audio.blip(520 + n * 90, 0.09);
};

game.onEnterCar = () => {
  const st = audio.stationInfo();
  if (st) hud.radio(st.name, st.tag);
};
game.onExitCar = () => {};

game.onPlayerDown = (kind) => {
  if (game.state !== 'play') return;
  if (mission.active && !mission.finished) { mission.playerDown(kind); return; }
  // free roam: WASTED / BUSTED, then a short trip to the hospital or the precinct
  game.stats[kind]++;
  game.state = 'dead';
  deadT = 0; deadKind = kind; deadFaded = false;
  if (player.car) player.exit(true);
  hud.wasted(kind === 'busted' ? 'BUSTED' : 'WASTED',
    kind === 'busted' ? 'The 9th Precinct will let you out in a minute.' : 'St. Elmo General will have you patched up in a minute.');
  audio.wasted();
};

game.showEnding = (title, stats, tease) => {
  game.state = 'ending';
  game.controlsLocked = true;
  game.timeScale = 1;
  hud.ending(title, stats, tease);
  input.unlock();
  audio.passed();
};

// ------------------------------------------------------------------ state changes
function startGame() {
  if (game.state !== 'title') return;
  game.state = 'play';
  stateAt = performance.now();
  hud.screen('title', false);
  hud.show(true);
  audio.init();
  input.lock();
  game.hour = START_HOUR;
  mission.start();
}

function setPause(on) {
  if (on && game.state === 'play') {
    game.state = 'pause';
    hud.screen('pause', true);
    input.unlock();
    audio.pause(true);
  } else if (!on && game.state === 'pause') {
    game.state = 'play';
    hud.screen('pause', false);
    input.lock();
    audio.pause(false);
  }
  stateAt = performance.now();
}

function setMap(on) {
  if (on && game.state === 'play') {
    game.state = 'map';
    hud.drawBigMap();
    hud.screen('bigmap', true);
  } else if (!on && game.state === 'map') {
    game.state = 'play';
    hud.screen('bigmap', false);
  }
  stateAt = performance.now();
}

function setQualityLabel() { $('btn-quality').textContent = 'GRAPHICS: ' + QUALITY[gfx.quality]; }

function bindUi() {
  $('btn-start').addEventListener('click', startGame);
  $('btn-resume').addEventListener('click', () => setPause(false));
  $('btn-quality').addEventListener('click', () => {
    gfx.setQuality((gfx.quality + 2) % 3);          // HIGH → MEDIUM → LOW → HIGH
    setQualityLabel();
  });
  $('btn-sound').addEventListener('click', () => {
    audio.setEnabled(!audio.enabled);
    $('btn-sound').textContent = 'SOUND: ' + (audio.enabled ? 'ON' : 'OFF');
  });
  $('btn-restart').addEventListener('click', () => {
    mission.restart();
    setPause(false);
  });
  $('btn-free').addEventListener('click', () => {
    hud.screen('ending', false);
    mission.freeRoam();
    game.state = 'play';
    game.controlsLocked = false;
    stateAt = performance.now();
    input.lock();
  });
  $('btn-again').addEventListener('click', () => location.reload());
  gfx.renderer.domElement.addEventListener('click', () => { if (game.state === 'play') input.lock(); });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === gfx.renderer.domElement;
    // Esc releases the mouse before the page sees the key: treat losing the lock as "pause" / "close the map"
    if (!locked && wasLocked) {
      if (game.state === 'play') setPause(true);
      else if (game.state === 'map') setMap(false);
    }
    wasLocked = locked;
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.state === 'play') setPause(true); });
}

// ------------------------------------------------------------------ world events → sound, particles, crime
function bindBus() {
  bus.on('crash', (e) => {
    const c = e.car;
    audio.crash(e.x, e.z, clamp(e.speed / 18, 0.15, 1));
    if (e.hard) fx.sparks(e.x, c.y + 0.5, e.z, 8);
    if (c.isPlayer) {
      gfx.addShake(clamp(e.speed / 40, 0.05, 0.5));
      if (e.hard) police.crime('property', e.x, e.z, 3);
    }
  });
  bus.on('carhit', (e) => {
    audio.crash(e.x, e.z, clamp(e.speed / 14, 0.2, 1));
    fx.sparks(e.x, (e.a.y + e.b.y) / 2 + 0.6, e.z, e.speed > 6 ? 10 : 4);
    const mine = e.a.isPlayer ? e.a : e.b.isPlayer ? e.b : null;
    if (!mine) return;
    const other = mine === e.a ? e.b : e.a;
    gfx.addShake(clamp(e.speed / 30, 0.06, 0.6));
    if (other.cop) police.crime('ramCop', e.x, e.z);
    else if (other.occupied) police.crime('property', e.x, e.z, 4);
  });
  bus.on('smash', (e) => {
    audio.smash(e.x, e.z, e.sound);
    if (e.item.lamp) fx.lampSmashed(e.item.lamp);
    else fx.dust(e.x, e.item.y + 0.4, e.z, 3);
  });
  bus.on('wrecked', (e) => {
    peds.scare(e.car.x, e.car.z, 22, 5);
    traffic.scare(e.car.x, e.car.z, 22, 5);
  });
  bus.on('splash', (e) => {
    const k = clamp(e.speed / 14, 0.5, 1.6);
    fx.splash(e.x, e.z, k);
    audio.splash(e.x, e.z, k);
  });
  bus.on('land', (e) => {
    const c = e.car;
    audio.thump(clamp(e.impact / 16, 0.2, 1), e.x, e.z);
    fx.dust(e.x, c.y + 0.2, e.z, 6);
    if (!c.isPlayer) return;
    gfx.addShake(clamp(e.impact / 24, 0.1, 0.7));
    if (e.air > 0.85 && !game.cutscene) {
      const bonus = Math.round(e.air * 10) * 10;
      game.stats.jumps++;
      game.money += bonus;
      hud.toast(`<b>STUNT JUMP</b> · ${e.air.toFixed(1)} s of air · +$${bonus}`);
      audio.cash();
    }
  });
  bus.on('damage', (e) => { if (e.car.isPlayer) gfx.addShake(0.12); });
}

// ------------------------------------------------------------------ boot
async function boot() {
  const canvas = $('game');
  gfx = game.gfx = new Gfx(canvas);
  await A.loadAll((p) => { $('loadbar').style.width = (p * 100).toFixed(0) + '%'; });
  $('loadtext').textContent = 'Building the city…';
  await new Promise((r) => setTimeout(r, 0));

  mats = game.mats = makeMaterials();
  world = game.world = new World();
  const B = new StaticBuilder();
  P = game.P = new Props(world, mats);
  city = game.city = buildCity(world, B, P);
  out = game.out = buildOutskirts(world, B, P, mats);
  const meshes = B.build(mats);
  for (const m of meshes) gfx.scene.add(m);
  P.build();
  gfx.scene.add(P.group, out.dyn, out.water, city.signals.parent);
  for (const s of city.signs) gfx.scene.add(makeSign(s));
  sky = game.sky = new Sky(gfx.scene, gfx.renderer);

  $('loadtext').textContent = 'Waking the locals…';
  await preloadCharacters();
  people = game.people = new People(gfx.scene);
  const counts = { [HERO]: 1, [FIXER]: 1, [MECHANIC]: 1, [COP]: 6 };
  for (const m of PED_MODELS) counts[m] = 3;
  await people.init(counts);

  input = game.input = new Input(canvas);
  audio = game.audio = new Sound(game);
  hud = game.hud = new Hud(game);
  fx = game.fx = new Fx(game);
  fleet = game.fleet = new Fleet(game);
  traffic = game.traffic = new Traffic(game);
  peds = game.peds = new Peds(game);
  police = game.police = new Police(game);
  player = game.player = new Player(game, people.take(HERO));
  mission = game.mission = new Mission(game);
  player.teleport(START.x, START.z, START.yaw);
  traffic.populate();

  bindBus();
  bindUi();
  setQualityLabel();
  if (params.has('q')) gfx.setQuality(clamp(Number(params.get('q')) | 0, 0, 2));

  game.state = 'title';
  $('loading').classList.add('hidden');
  hud.screen('title', true);
  requestAnimationFrame(frame);

  // hooks for the automated playtests (tools/ and dev/)
  window.__ps = {
    game, cars,
    start: startGame,
    skip() { forceSkip = true; },
    tp(x, z, yaw = 0) { player.teleport(x, z, yaw); },
    stars(n) { police.setWanted(n, false); },
    god(on = true) { game.god = on; },
    checkpoint() { game.mission.jumpToCheckpoint(); },
    fps: () => Math.round(fps),
  };
}

// ------------------------------------------------------------------ frame
/** One failing subsystem must never freeze the whole game: report it (a few times) and carry on. */
const _errs = {};
function safe(name, fn) {
  try { fn(); } catch (e) {
    _errs[name] = (_errs[name] || 0) + 1;
    if (_errs[name] <= 3) console.error('[' + name + ']', e);
  }
}

function freeRoamDeath(rdt) {
  deadT += rdt;
  if (deadT > 3.3 && !deadFaded) { deadFaded = true; hud.fade(true); }
  if (deadT < 4.4) return;
  const busted = deadKind === 'busted';
  const s = busted ? world.spots.impound : world.spots.hospital;
  player.health = 100; player.alive = true;
  player.teleport(s.x, s.z + (busted ? 0 : 3), busted ? Math.PI : 0);
  police.clear();
  game.money = Math.floor(game.money * 0.9);
  hud.screen('wasted', false);
  hud.fade(false);
  game.state = 'play';
  hud.toast(busted ? '<b>RELEASED</b> · the cops kept 10% of your cash' : '<b>DISCHARGED</b> · the hospital kept 10% of your cash');
}

function keys(now) {
  const st = game.state;
  if (now - stateAt < 250) return;                  // one key press, one state change
  if (st === 'title') { if (input.hit('Enter', 'Space')) startGame(); return; }
  if (st === 'play') {
    if (input.hit('KeyP', 'Escape')) setPause(true);
    else if (input.hit('KeyM', 'Tab')) setMap(true);
    else if (input.hit('KeyR') && player.car) {
      const s = audio.nextStation();
      hud.radio(s ? s.name : '', s ? s.tag : '');
    } else if (input.hit('KeyT') && !mission.active) {
      game.hour = (game.hour + 3) % 24;
      hud.toast('<b>TIME SKIP</b> · three hours later');
    }
  } else if (st === 'pause') {
    if (input.hit('KeyP', 'Escape')) setPause(false);
  } else if (st === 'map') {
    if (input.hit('KeyM', 'Tab', 'Escape')) setMap(false);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  let rdt = (now - last) / 1000;
  last = now;
  if (!(rdt > 0)) rdt = 0.001;
  if (rdt > 0.05) rdt = 0.05;
  fpsT += rdt; fpsN++;
  if (fpsT >= 1) { fps = fpsN / fpsT; fpsT = 0; fpsN = 0; }

  input.pollPad();
  keys(now);
  const st = game.state;
  const simulate = st === 'title' || st === 'play' || st === 'dead' || st === 'ending';
  const dt = simulate ? rdt * game.timeScale : 0;

  if (simulate) {
    game.time += dt;
    U.uTime.value += dt;
    world.update(dt);
    city.signals.update(world);

    if (st === 'play') {
      safe('mission', () => mission.update(dt));
      safe('traffic', () => traffic.update(dt));
      safe('peds', () => peds.update(dt));
      safe('police', () => police.update(dt));
      safe('player', () => player.update(dt));
      gfx.applyCine(dt);
      hornT -= dt;
      if (hornT <= 0 && player.car && input.down('KeyH')) { hornT = 0.5; audio.horn(player.car.x, player.car.z, 1, 1); }
    } else if (st === 'dead') {
      safe('death', () => freeRoamDeath(rdt));
      safe('traffic', () => traffic.update(dt));
      safe('peds', () => peds.update(dt));
      safe('police', () => police.update(dt));
      safe('player', () => player.update(dt));
    } else if (st === 'ending') {
      if (player.car) { player.car.gas = 0; player.car.brake = 1; player.car.steerIn = 0; }
      safe('traffic', () => traffic.update(dt));
      safe('peds', () => peds.update(dt));
      safe('police', () => police.update(dt));
      safe('player', () => player.update(dt));
      gfx.applyCine(dt);
    } else {
      // title: the city goes about its evening while the camera circles downtown
      safe('traffic', () => traffic.update(dt));
      safe('peds', () => peds.update(dt));
      const a = game.time * 0.05 + 0.9;
      gfx.camera.position.set(-20 + Math.cos(a) * 150, 58, 60 + Math.sin(a) * 150);
      if (Math.abs(gfx.camera.fov - 52) > 0.05) { gfx.camera.fov = 52; gfx.camera.updateProjectionMatrix(); }
      gfx.camera.lookAt(-20, 10, 60);
    }

    safe('fleet', () => fleet.update(dt));
    safe('props', () => P.update(dt));
    safe('skids', () => fx.updateSkids(cars, dt));
    safe('fx', () => fx.update(dt, cars, sky.night, gfx.camera, police.heli));

    // slow motion while the player's car is properly airborne
    const pc = player.car;
    const air = !game.cutscene && pc && !pc.grounded && !pc.inWater && pc.airTime > 0.3 && pc.y > pc.onGroundY + 1.5;
    game.timeScale = damp(game.timeScale, air ? 0.55 : 1, air ? 10 : 4, rdt);

    game.hour = (game.hour + dt * (mission.active ? TIME_SCALE_MISSION : TIME_SCALE_FREE) / 3600) % 24;
    if (st === 'title') { _focus.x = -20; _focus.z = 60; } else { _focus.x = player.x; _focus.z = player.z; }
    sky.update(game.hour, _focus, dt, gfx.camera.position);
    out.update(dt, sky.night);
  }

  if (st !== 'title' && st !== 'boot') {
    hud.setClock(game.hour);
    hud.setDistrict(districtName(player.x, player.z));
    hud.setMoney(game.money);
    hud.setHealth(player.health);
    hud.prompt(st === 'play' && !game.cutscene ? player.prompt : null);
    hud.update(rdt);
  }

  audio.inCar = !!player.car;
  audio.setListener(player.x, player.z, player.car ? player.car.yaw : player.camYaw);
  _sirens.length = 0;
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (!c.siren || c.dead || c.sunk || c.inWater) continue;
    _sirens.push({ x: c.x, z: c.z, d: Math.hypot(c.x - player.x, c.z - player.z) });
  }
  _sirens.sort((a, b) => a.d - b.d);
  audio.update(rdt, player.car, _sirens, clamp((player.z - 300) / 70, 0, 1), st === 'pause' || st === 'map');

  gfx.render(sky, sky.night);
  input.endFrame();

  // keep it playable on weaker GPUs: step the graphics down when the frame rate stays low
  if (st === 'play' && !params.has('noauto')) {
    slowT = fps < 27 ? slowT + rdt : Math.max(0, slowT - rdt * 0.5);
    if (slowT > 5 && gfx.quality > 0) {
      gfx.setQuality(gfx.quality - 1);
      setQualityLabel();
      slowT = 0;
      hud.toast(`<b>GRAPHICS: ${QUALITY[gfx.quality]}</b> · lowered to keep the frame rate up`);
    }
  }
}

boot().catch((e) => {
  console.error(e);
  $('loadtext').textContent = 'Error: ' + (e && e.message ? e.message : e);
});
