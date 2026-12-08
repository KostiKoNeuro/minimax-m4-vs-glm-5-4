// ---------------------------------------------------------------------------
// Mission: Episode 1 — Duchess. Stages, dialogue, cutscenes, checkpoints, choice.
// ---------------------------------------------------------------------------
const Mission = {
  stage: -1, stageName: null, t: 0, timer: 0, waitT: 0, checkpoint: null, cutscene: false, noHeat: false, duchessBlip: false, done: false,
  gotDuchess: false, lostCops: false, metMother: false, choice: null, flags: {}, radioT: 0, step: 0, sub: [],
  init() {
    this.checkpoint = { x: 200, z: 142, h: PI, car: null, stage: 0 };
    this.startStage(0);
  },
  // ---- helpers --------------------------------------------------------------------
  startStage(i) {
    this.stage = i; this.t = 0; this.step = 0; this.waitT = 0; this.cutscene = false;
    const S = this.stages[i]; if (!S) return;
    this.stageName = S.name; S.enter?.();
  },
  next() { this.startStage(this.stage + 1); },
  saveCheckpoint(car) { this.checkpoint = { x: Player.x, z: Player.z, h: Player.ry, car: car || (Player.driving ? Player.car.model : null), duchess: Player.driving && Player.car && Player.car.duchess, stage: this.stage }; },
  say(who, text, dur) { HUD.say(who, text, dur); },
  line(who, text, dur) { HUD.subtitle(who, text, dur); },
  cine(on) {
    this.cutscene = on; Game.paused = false; HUD.setCine(on); Input.enabled = !on;
    if (on) Input.releaseLock();
    else { if (Camera.mode === 'cine') Camera.endCutscene(); if (!Game.paused) Input.requestLock(); }
  },
  at(x, z, r) { return Math.hypot(Player.x - x, Player.z - z) < r; },
  // ---- stages ---------------------------------------------------------------------
  stages: [
    { // 0: intro — Nico outside Reyes Motors, Mother calls
      name: 'Prologue', enter() {
        HUD.objective('Meet Mother at Reyes Motors', World.places.garage.x, World.places.garage.z, 'Walk to the garage door');
        HUD.hint.textContent = 'WASD to walk · mouse to look · Shift to sprint';
      },
      update(dt) {
        if (Mission.at(World.places.garage.x, World.places.garage.z, 11) && !Player.driving) Mission.next();
      },
    },
    { // 1: cutscene — Mother gives the job
      name: 'The Job', enter() {
        Mission.cine(true);
        const g = World.places.garageInside;
        Mother.place(g.x + 3, g.z + 4, -PI / 2);
        Mother.show(true);
        Player.teleport(g.x - 2.2, g.z + 3.5, PI / 2);
        Camera.cutscene({ from: new THREE.Vector3(g.x + 0.5, 1.9, g.z + 9.5), to: new THREE.Vector3(g.x + 0.5, 1.55, g.z + 6.6), dur: 18, look: new THREE.Vector3(g.x + 0.5, 1.25, g.z + 3.6) });
        Mission.line('mother', 'Nico. You look terrible. You owe Voss forty grand, and you brought me flowers.');
        Mission.line('nico', "I brought a plan. The marina. There's a car there — a Duchess. Red. Voss's people can't insure what they can't find.");
        Mission.line('mother', 'That car belongs to a man who makes people disappear. You steal it, every cop in Calypso will come down on you.');
        Mission.line('nico', "Then I'll lose them. I always do.");
        Mission.line('mother', "One more thing. When you bring it back, don't look in the trunk.");
        Mission.waitT = 16; Mission.step = 0;
        HUD.objective(null);
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT < 9 && Mission.step === 0) { Mission.step = 1; }
        if (Mission.waitT <= 0) { Mother.hide(); Player.teleport(200, 116, 0); Mission.cine(false); Mission.next(); }
      },
    },
    { // 2: drive to the marina
      name: 'Marina', enter() {
        Mission.saveCheckpoint();
        HUD.objective('Drive to the marina', World.places.marina.x, World.places.marina.z, 'Steal any car (F) — or walk, if you like pain');
        HUD.ticker('KCAL 88.1', 'Nightdrive. All night. Till dawn.');
        if (!Player.driving) Mission.say('nico', 'I need wheels. Anything parked will do.', 4);
      },
      update(dt) {
        if (Player.driving && Mission.step === 0) { Mission.step = 1; Mission.say('nico', "Right-hand drive. Left-hand city. Let's go.", 4); }
        if (Mission.at(World.places.marina.x, World.places.marina.z, 40) && Mission.step < 2) { Mission.step = 2; Mission.say('nico', 'There she is. The red one. Try not to fall in love.', 4); }
        if (Mission.at(World.places.marina.x, World.places.marina.z, 14)) Mission.next();
      },
    },
    { // 3: steal the Duchess
      name: 'Duchess', enter() {
        HUD.objective('Steal the Duchess', World.places.marina.x, World.places.marina.z, 'Get in and drive. Her owner is watching.');
        Mission.duchessBlip = true;
        Mission.line('marina', "Hey! That's Diaz's car! I'm calling the cops, you lunatic!", 4);
      },
      update(dt) {
        if (Player.driving && Player.car && Player.car.duchess) Mission.next();
        else if (Player.driving && Mission.step === 0) { Mission.step = 1; Mission.say('nico', 'Wrong car. The red one. Try again.', 3); }
      },
    },
    { // 4: flagged — the car is reported, heat 2, cops come
      name: 'Flagged', enter() {
        Mission.saveCheckpoint('duchess');
        Police.reportCrime('carjack', 0); Police.heat = Math.max(Police.heat, 2); Police.stars = 2; Police.inPursuit = true; Police.seen = 2; Police.lastKnown = { x: Player.x, z: Player.z };
        HUD.card('FLAGGED', 'the Duchess is reported stolen', '', 2.2);
        HUD.ticker('DISPATCH', 'Be on the lookout: red Duchess, stolen from the marina. Suspect armed and stupid.');
        Mission.line('nico', "Okay. Okay. That's a lot of sirens.", 4);
        HUD.objective('Lose the cops', undefined, undefined, 'Break line of sight, then stay hidden — or reach the garage');
        Mission.lostCops = false;
      },
      update(dt) {
        if (Police.stars === 0 && !Mission.lostCops) { Mission.lostCops = true; Mission.next(); }
        if (Player.driving && Player.car && !Player.car.duchess) { HUD.objective('Get back in the Duchess', Vehicles.duchess.x, Vehicles.duchess.z); }
        if (!Player.driving && Vehicles.duchess && Mission.at(Vehicles.duchess.x, Vehicles.duchess.z, 6)) HUD.prompt('STEAL THE DUCHESS', 'F');
      },
    },
    { // 5: back to the garage
      name: 'Respray', enter() {
        Mission.saveCheckpoint('duchess');
        HUD.card('LOST THEM', 'the heat is off', '', 1.6);
        HUD.objective('Bring the Duchess to Reyes Motors', World.places.garage.x, World.places.garage.z, "Don't scratch her — the buyer's particular");
        Mission.line('nico', 'Mother, I have her. The Duchess. She drives like a lie.', 4);
        Mission.line('mother', "Bring her in. And Nico — the trunk.", 3);
      },
      update(dt) {
        if (Mission.at(World.places.garage.x, World.places.garage.z, 12) && Player.driving && Player.car.duchess) Mission.next();
        else if (Mission.at(World.places.garage.x, World.places.garage.z, 12) && !Player.driving) HUD.prompt('BRING THE DUCHESS', 'F');
      },
    },
    { // 6: garage cutscene — Mother opens the trunk; the twist
      name: 'The Trunk', enter() {
        Mission.cine(true);
        const g = World.places.garageInside;
        Player.car.x = g.x; Player.car.z = g.z; Player.car.ry = 0; Player.car.vx = Player.car.vz = 0; Player.car.y = 0.05;
        Player.x = g.x - 3; Player.z = g.z + 5; Player.ry = PI / 2;
        Mother.place(g.x + 4, g.z - 2, -PI / 2 + PI); Mother.show(true);
        Camera.cutscene({ from: new THREE.Vector3(g.x - 8, 2.6, g.z - 6), to: new THREE.Vector3(g.x - 4, 1.8, g.z + 1), dur: 14, look: new THREE.Vector3(g.x + 1, 1.0, g.z - 2) });
        Mission.line('mother', 'Beautiful. Voss will pay a fortune for her... what is that smell?', 4);
        Mission.line('nico', "I didn't look. You told me not to look.", 3);
        Mission.line('mother', 'Copper. Burnt copper. Somebody wired this car to listen, not to drive.', 5);
        Mission.line('nico', 'To listen to who?', 2);
        Mission.line('mother', 'Whoever had it last. Diaz works for Voss. If this car was recording Voss... then Voss does not want this car back. He wants it gone. And you with it.', 7);
        Mission.line('nico', "So we respray her, and I drive away very fast?", 3);
        Mission.line('mother', "No. We drive her to the lighthouse and we sell her recording back to the one man who's scared of it. Voss's rival. Cal Voss's own brother — well, that's a story for later. Go.", 8);
        Mission.waitT = 36;
        HUD.objective(null);
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT < 12 && Mission.step === 0) { Mission.step = 1; World.garage.doorOpen = 1; }
        if (Mission.waitT <= 0) {
          Mission.cine(false); Mother.hide();
          Player.car.duchess = false; Player.car.setPaint(0x1b2a5a, 0.85); Player.car.duchess = true; Player.car.resprayed = true;
          HUD.objective('Drive to the lighthouse', World.places.lighthouse.x, World.places.lighthouse.z, "It's a pier. Cars don't float.");
          Mission.next();
        }
      },
    },
    { // 7: lighthouse — the choice
      name: 'The Lighthouse', enter() {
        Mission.saveCheckpoint('duchess');
        HUD.objective('Go to the lighthouse', World.places.lighthouse.x, World.places.lighthouse.z, 'Park at the pier and walk to the light');
        HUD.ticker('KCAL 88.1', "Coming up: the sunset hour. Don't do anything stupid out there.");
        Mission.line('nico', "A car that records. A mayor who listens. I'm starting to like this town.", 4);
      },
      update(dt) {
        if (Mission.at(World.places.pierStart.x, World.places.pierStart.z, 10) && Player.driving) { Mission.step = 1; HUD.objective('Walk to the lighthouse', World.places.lighthouse.x, World.places.lighthouse.z, 'Leave the car. Go on.'); }
        if (Mission.at(World.places.lighthouse.x, World.places.lighthouse.z, 9) && !Player.driving) Mission.next();
      },
    },
    { // 8: the choice at the lighthouse — Voss
      name: 'Voss', enter() {
        Mission.cine(true);
        const L = World.places.lighthouse;
        Voss.place(L.x + 3, L.z - 4, -PI / 2 + PI / 2);
        Voss.show(true);
        Player.teleport(L.x - 2, L.z - 6, -PI / 2 + PI / 2);
        Camera.cutscene({ from: new THREE.Vector3(L.x - 10, 3, L.z - 12), to: new THREE.Vector3(L.x - 5, 2, L.z - 9), dur: 9, look: new THREE.Vector3(L.x + 1, 1.3, L.z - 5) });
        Mission.line('voss', "Nico Reyes. You have something of mine. The car. And everything it heard.", 5);
        Mission.line('nico', "I have a car. It's for sale. Half a million, and you never saw me.", 5);
        Mission.line('voss', "Half a million. I could do that. Or I could have you shot and take it. But there's a third option — you work for me now. Bring me the car, and I'll make your debt vanish.", 8);
        Mission.line('voss', 'Well?', 2);
        Mission.waitT = 22;
        HUD.objective(null);
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT <= 0 && Mission.step === 0) {
          Mission.step = 1;
          HUD.choice(['Take the money', 'Refuse. The recording goes to the whole city'], (i) => {
            Mission.choice = i;
            if (i === 0) { Mission.next(); } else { Mission.startStage(10); }
          });
        }
      },
    },
    { // 9: take the money — alternate ending branch (short)
      name: 'Sold', enter() {
        Mission.cine(true);
        Mission.line('voss', 'Smart. The money will be in your account by morning. And Nico — stay out of Calypso. The city belongs to me.', 6);
        Mission.line('nico', 'It always did. (Wait. What is Mother doing at the transmitter?)', 5);
        Mission.waitT = 11; Mission.flags.sold = true;
        HUD.objective(null);
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT <= 0) { HUD.addMoney(500000); Voss.hide(); Player.teleport(World.places.tower.x, World.places.tower.z, PI); Mission.cine(false); Mission.startStage(12); }
      },
    },
    {  // 10: refuse — Voss is not amused, heat 4, the sprint to the tower
      name: 'Broadcast', enter() {
        Mission.cine(false); Voss.hide();
        HUD.card('REFUSED', 'every cop in the city heard that', '', 2.2);
        Police.reportCrime('shoot', 0); Police.heat = Math.max(Police.heat, 4); Police.stars = 4; Police.inPursuit = true; Police.seen = 2; Police.lastKnown = { x: Player.x, z: Player.z };
        HUD.ticker('DISPATCH', 'Officer down at the lighthouse. All units, maximum response.');
        HUD.objective('Reach the transmitter on Mount Ciruela', World.places.tower.x, World.places.tower.z, 'Drive up the north avenue. The ramp is marked.');
        Mission.line('nico', "Then everyone hears it. Every word. Voss, the cops, Mother — everyone.", 5);
        Mission.line('nico', "The tower. If I can reach the transmitter, I can broadcast it. Let's move.", 5);
        Mission.flags.broadcast = true;
        Audio2.stinger('wanted');
      },
      update(dt) {
        if (Mission.at(World.places.tower.x, World.places.tower.z, 8) && !Player.driving) Mission.next();
        if (Player.car && Player.car.dead && !Mission.flags.carLost) { Mission.flags.carLost = true; Mission.say('nico', "No no no. Not her. Fine — I'll run.", 4); }
      },
    },
    { // 11: the broadcast — cutscene at the tower
      name: 'Broadcast', enter() {
        Mission.cine(true);
        const T = World.places.tower;
        Player.teleport(T.x, T.z, PI);
        Camera.cutscene({ from: new THREE.Vector3(T.x - 10, 36, T.z + 14), to: new THREE.Vector3(T.x - 3, 32.5, T.z + 7), dur: 10, look: new THREE.Vector3(T.x, 31, T.z) });
        Mission.line('nico', "Mother. I'm at the tower. Tell me the trunk records on KCAL's frequency.", 4);
        Mission.line('mother', "It does. Three years of Voss. Push the red switch. And Nico — once it's out, it's out. No going back.", 6);
        Mission.line('nico', "Good. I'm tired of going back.", 3);
        Mission.waitT = 14;
        HUD.objective(null);
        World.billboardMats.forEach((m) => { m.map = Assets.tex.broadcast; m.emissiveMap = Assets.tex.broadcast; m.needsUpdate = true; m.emissiveIntensity = 0.6; });
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT <= 0) { Mission.cine(false); Mission.next(); }
      },
    },
    { // 12: the Mother twist + TO BE CONTINUED
      name: 'The Twist', enter() {
        Mission.cine(true);
        const T = World.places.tower;
        Camera.cutscene({ from: new THREE.Vector3(T.x + 8, 33, T.z + 10), to: new THREE.Vector3(T.x + 3, 31.5, T.z + 6), dur: 12, look: new THREE.Vector3(T.x, 31, T.z) });
        if (Mission.flags.sold) Mission.line('radio', "We interrupt Nightdrive. A recording from an anonymous source, authenticated by KCAL engineers, appears to show Mayor Cal Voss ordering the drowning of a city inspector...", 7);
        else Mission.line('radio', "We interrupt Nightdrive. A recording, authenticated by KCAL engineers, appears to show Mayor Cal Voss ordering the drowning of a city inspector...", 7);
        Mission.line('radio', '...and a second voice. A woman. His partner. identified as — Reyes. Marisol Reyes.', 6);
        Mission.line('nico', "Mother. That's your voice. You were his partner. You made me steal my own mother's car?", 7);
        Mission.line('mother', "I needed it back in my hands before he could erase it. You were the only person he'd never suspect. I'm sorry, Nico. But the city is yours now. Use it.", 9);
        Mission.line('nico', "No. It's ours.", 3);
        Mission.waitT = 32;
        HUD.objective(null);
      },
      update(dt) {
        Mission.waitT -= dt;
        if (Mission.waitT <= 0) {
          Mission.cine(false);
          HUD.card('TO BE CONTINUED', 'Episode 2 · The Inspector', '', 5, () => { settings.completed = true; saveSettings(); Title.showCredits(); });
          Mission.done = true;
          Mission.startStage(13);
        }
      },
    },
    { // 13: free roam after the ending
      name: 'Free Roam', enter() {
        HUD.objective('Calypso City is yours', undefined, undefined, 'Steal cars. Raise hell. Nothing left to prove.');
        HUD.addMoney(25000);
        Mission.noHeat = false;
      },
      update(dt) {},
    },
  ],
  // ---- hooks ------------------------------------------------------------------------
  onEnterCar(c) {
    if (this.stage === 3 && c.duchess) this.next();
    if (this.stage === 4 && !c.duchess) HUD.say('nico', "This isn't her. I need the Duchess.", 3);
  },
  driving(c, dt) {},
  interact(near) {
    if (this.stage === 0 && near) HUD.prompt('STEAL CAR', 'F');
  },
  update(dt) {
    if (this.cutscene) { Input.enabled = false; } else if (!Input.enabled) Input.enabled = true;
    const S = this.stages[this.stage]; if (S && S.update) S.update(dt);
    Mother.update(dt); Voss.update(dt);
    // billboards flash back to normal after a while
    if (this.flags.broadcast && this.stage >= 12 && this.stage < 13) { this.radioT += dt; }
    // first-time hint about the wanted system
    if (Police.stars > 0 && !this.flags.heatHint) { this.flags.heatHint = true; HUD.ticker('WANTED', 'Cops chase you until they lose sight of you. Stay out of sight to cool off.'); }
    // garage door animates
    // the roller door opens for anyone standing near it on either side, for the player's car inside, and during the trunk cutscene
    if (World.garage) {
      const g = World.garage; const car = Player.car;
      const nearFoot = Mission.at(g.x, g.z, 10) && !Mission.cutscene && Mission.stage >= 2;
      const carInside = !!car && !car.dead && car.x > 184 && car.x < 216 && car.z > 90 && car.z < 114;
      const want = nearFoot || carInside || Mission.stage === 6 || (Mission.stage === 1 && Mission.cutscene) ? 1 : 0;
      g.doorOpen = damp(g.doorOpen, want, 2.2, dt); g.door.position.y = 2.75 + g.doorOpen * 5.2; g.doorSolid.y0 = g.doorOpen * 5.2;
    }
  },
};

// ---- NPCs: Mother and Voss (rigged Kenney characters with idle / talk anims) -----------
const Mother = {
  node: null, mixer: null, actions: {}, current: '', visible: false, x: 0, z: 0, ry: 0, t: 0,
  place(x, z, ry) {
    if (!this.node) this.init();
    this.x = x; this.z = z; this.ry = ry; this.node.position.set(x, World.groundY(x, z), z); this.node.rotation.y = ry;
  },
  init() {
    const m = Assets.models['char-female-a'];
    this.node = SkeletonUtils.clone(m.scene); this.node.scale.setScalar(PED_SCALE);
    Render.scene.add(this.node); this.node.visible = false;
    this.mixer = new THREE.AnimationMixer(this.node);
    for (const clip of m.animations) { const a = this.mixer.clipAction(clip); a.play(); a.enabled = false; a.setEffectiveWeight(0); this.actions[clip.name] = a; }
    this.setAnim('idle');
  },
  show(v) { this.visible = v; if (this.node) this.node.visible = v; },
  hide() { this.show(false); },
  setAnim(name, fade = 0.25) {
    if (this.current === name) return; const next = this.actions[name] || this.actions.idle; if (!next) return; const prev = this.actions[this.current];
    next.reset(); next.enabled = true; next.setEffectiveWeight(1); next.fadeIn(fade).play(); if (prev && prev !== next) prev.fadeOut(fade); this.current = name;
  },
  update(dt) {
    if (!this.visible || !this.mixer) return;
    this.t += dt; this.mixer.update(dt);
    // face the player while talking
    const want = Math.atan2(Player.x - this.x, Player.z - this.z);
    this.node.rotation.y = this.node.rotation.y + wrapAngle(want - this.node.rotation.y) * Math.min(1, dt * 3);
    // gesture while speaking
    if (HUD.subT > 0.6 && this.t % 5 < 2.2) this.setAnim('emote-yes', 0.3); else this.setAnim('idle', 0.3);
  },
};
const Voss = {
  ...Mother, node: null, mixer: null, actions: {}, current: '', visible: false, x: 0, z: 0, ry: 0, t: 0, init() {
    const m = Assets.models['char-male-f'];
    this.node = SkeletonUtils.clone(m.scene); this.node.scale.setScalar(PED_SCALE * 1.04);
    Render.scene.add(this.node); this.node.visible = false;
    this.mixer = new THREE.AnimationMixer(this.node);
    for (const clip of m.animations) { const a = this.mixer.clipAction(clip); a.play(); a.enabled = false; a.setEffectiveWeight(0); this.actions[clip.name] = a; }
    this.setAnim('idle');
  },
};
