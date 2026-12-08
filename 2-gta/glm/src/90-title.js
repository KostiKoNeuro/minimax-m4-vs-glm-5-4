// ---------------------------------------------------------------------------
// Title screen, pause menu, big map, settings, restart/quit
// ---------------------------------------------------------------------------
const Title = {
  shown: false, credits: false,
  show() {
    this.shown = true; Game.state = 'title';
    $('title').classList.remove('hidden'); $('hud').classList.add('hidden');
    $('loading').classList.add('hidden');
    // slow aerial orbit behind the title
    setView('aerial'); Game.lastView = 'title';
    $('title').onclick = () => this.start();
    addEventListener('keydown', this._onKey = (e) => { if (this.shown && (e.code === 'Enter' || e.code === 'Space')) this.start(); }, { once: false });
    this.setQualityUI();
  },
  start() {
    if (!this.shown) return;
    this.shown = false; Game.state = 'play'; freeCam = false; Camera.mode = 'foot';
    $('title').classList.add('hidden'); $('hud').classList.remove('hidden');
    Audio2.start();
    if (settings.voice === 'on' && 'speechSynthesis' in window) speechSynthesis.getVoices(); // warm up voice list
    Camera.mode = "foot"; Camera.snapBehind();
    Input.requestLock();
    HUD.objective('Meet Mother at Reyes Motors', World.places.garage.x, World.places.garage.z, 'WASD to walk · mouse to look · Shift to sprint');
  },
  setQualityUI() {
    $('selQuality').value = settings.quality; $('selSound').value = settings.sound; $('selVoice').value = settings.voice; $('selInvert').value = settings.invert;
    $('selQuality').onchange = (e) => { settings.quality = e.target.value; saveSettings(); location.reload(); };
    $('selSound').onchange = (e) => { Audio2.setOn(e.target.value === 'on'); };
    $('selVoice').onchange = (e) => { settings.voice = e.target.value; Audio2.voiceOn = settings.voice === 'on'; saveSettings(); if (!Audio2.voiceOn) Audio2.stopVoice(); };
    $('selInvert').onchange = (e) => { settings.invert = e.target.value; saveSettings(); };
    $('btnResume').onclick = () => this.resume();
    $('btnRestart').onclick = () => { this.resume(); Game.restartCheckpoint(); };
    $('btnQuit').onclick = () => { this.resume(); this.quitToTitle(); };
  },
  pause() {
    if (Game.state !== 'play' || Game.paused) return;
    Game.paused = true; Game.state = 'pause';
    $('pause').classList.remove('hidden');
    Input.releaseLock(); Input.enabled = false;
    Audio2.stopVoice();
  },
  resume() {
    if (Game.state !== 'pause') return;
    Game.paused = false; Game.state = 'play';
    $('pause').classList.add('hidden');
    Input.enabled = !Mission.cutscene;
    Input.requestLock();
  },
  quitToTitle() {
    Game.paused = false; Police.clearWanted(); Audio2.stopVoice();
    if (Player.driving) Player.exitCar();
    $('hud').classList.add('hidden');
    this.show();
  },
  toggleMap() {
    const m = $('bigmap');
    if (m.classList.contains('hidden')) {
      m.classList.remove('hidden');
      const c = $('mapcanvas'), ctx = c.getContext('2d');
      ctx.drawImage(World.mapCanvas, 0, 0);
      const k = 1024 / 1200;
      const blip = (x, z, color, r = 9) => { ctx.beginPath(); ctx.arc((x + 600) * k, (z + 600) * k, r, 0, TAU); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#0b1220'; ctx.stroke(); };
      blip(Player.x, Player.z, '#fff4e0', 10);
      if (HUD.target) blip(HUD.target.x, HUD.target.z, '#ffd166', 11);
      for (const cc of Police.cars) if (!cc.dead) blip(cc.x, cc.z, '#4d8dff', 7);
      if (Vehicles.duchess && !(Player.car && Player.car.duchess)) blip(Vehicles.duchess.x, Vehicles.duchess.z, '#ff3d8a', 8);
      ctx.font = "700 26px 'Barlow Condensed', sans-serif"; ctx.fillStyle = '#fff4e0'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
      const label = (t, x, z) => { ctx.strokeText(t, (x + 600) * k + 14, (z + 600) * k + 8); ctx.fillText(t, (x + 600) * k + 14, (z + 600) * k + 8); };
      label('Reyes Motors', 200, 92); label('Marina', 120, 290); label('Lighthouse', 120, 440); label('Mt. Ciruela Tower', 0, -500); label('Police HQ', -120, -136); label('Docks', 380, -60); label('Hospital', 120, -120); label('Hospital', 120, -136);
    } else m.classList.add('hidden');
  },
  showCredits() {
    this.credits = true;
    $('title').classList.remove('hidden'); $('title').querySelector('.kicker').textContent = 'Episode 1 complete';
    $('title').querySelector('.start').textContent = 'Click to keep playing';
    $('title').onclick = () => { this.credits = false; $('title').classList.add('hidden'); $('hud').classList.remove('hidden'); Game.state = 'play'; Input.requestLock(); };
    $('title').querySelector('.sub').textContent = 'Episode 2 · The Inspector — coming when you demand it';
  },
};
