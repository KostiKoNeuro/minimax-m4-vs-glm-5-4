/* TUBE RUSH — core: namespace, config, math helpers, seeded RNG, input,
   "curved world" shader patch and shared materials. */
(function () {
  'use strict';
  const G = window.G = {};

  // ------------------------------------------------------------------ config
  const C = G.cfg = {
    SLOPE: 0.30,        // gradient of the mountain (dy/ds): ~16.7 degrees
    HALF_W: 10,         // half width of the flat run
    BANK_W: 8,          // width of the banked wall on each side
    BANK_H: 4.6,        // height of the bank
    GRAV: 27,           // arcade gravity, m/s^2
    CHUNK: 48,          // length of one terrain chunk along the slope
    CHUNK_STEP: 3,      // vertex spacing along the slope
    VIEW_AHEAD: 384,    // how far ahead the world is built
    VIEW_BEHIND: 72,
    TUBE_R: 0.7,        // outer radius of the snow tube
    TUBE_Y: 0.2,        // height of the tube centre above the snow
    START_SPEED: 13,
    FREE_ZONE: 90,      // no obstacles before this distance
    SUB_DT: 1 / 120,
  };

  // -------------------------------------------------------------------- math
  G.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  G.lerp = (a, b, t) => a + (b - a) * t;
  G.smoothstep = (a, b, x) => {
    const t = G.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  // frame-rate independent exponential approach
  G.damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
  G.wrapAngle = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  G.approach = (v, target, maxStep) => (v < target ? Math.min(target, v + maxStep) : Math.max(target, v - maxStep));

  // seeded RNG (mulberry32)
  G.rng = function (seed) {
    let a = seed >>> 0;
    const f = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.range = (lo, hi) => lo + (hi - lo) * f();
    f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    f.chance = (p) => f() < p;
    f.sign = () => (f() < 0.5 ? -1 : 1);
    return f;
  };
  G.hash = function (a, b) {
    let h = (a ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (b + 0x7F4A7C15), 0x85EBCA6B) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  };

  // ------------------------------------------------------------------- input
  const input = G.input = {
    left: false, right: false, up: false, down: false,
    touchLeft: false, touchRight: false,
    axisX: 0, padX: 0, padY: 0,
    onAction: null,
    anyKey: false,
  };
  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
  };
  const ACTIONS = {
    Space: 'confirm', Enter: 'confirm', NumpadEnter: 'confirm',
    KeyR: 'restart', KeyM: 'mute', KeyP: 'pause', Escape: 'pause',
  };
  const downKeys = Object.create(null);

  function fire(name) {
    if (input.onAction) input.onAction(name);
  }
  function refresh() {
    let l = input.touchLeft, r = input.touchRight;
    for (const k in downKeys) {
      if (downKeys[k] === 'left') l = true;
      if (downKeys[k] === 'right') r = true;
    }
    input.left = l;
    input.right = r;
    input.axisX = (r ? 1 : 0) - (l ? 1 : 0);
  }
  input.reset = function () {
    for (const k in downKeys) delete downKeys[k];
    input.touchLeft = input.touchRight = false;
    input.up = input.down = false;
    refresh();
  };
  input.init = function () {
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const dir = KEYMAP[e.code];
      if (dir) {
        downKeys[e.code] = dir;
        if (dir === 'up') input.up = true;
        if (dir === 'down') input.down = true;
        refresh();
        e.preventDefault();
        if (!e.repeat) fire('any');
        return;
      }
      const act = ACTIONS[e.code];
      if (act) {
        e.preventDefault();
        if (!e.repeat) fire(act);
      }
    });
    window.addEventListener('keyup', (e) => {
      const dir = KEYMAP[e.code];
      if (dir) {
        delete downKeys[e.code];
        let u = false, d = false;
        for (const k in downKeys) {
          if (downKeys[k] === 'up') u = true;
          if (downKeys[k] === 'down') d = true;
        }
        input.up = u; input.down = d;
        refresh();
      }
    });
    window.addEventListener('blur', input.reset);
    document.addEventListener('visibilitychange', () => { if (document.hidden) input.reset(); });

    // touch / mouse: hold the left or right half of the screen to steer
    const pointers = new Map();
    const el = document.getElementById('game') || document.body;
    function setTouches() {
      let l = false, r = false;
      pointers.forEach((side) => { if (side < 0) l = true; else r = true; });
      input.touchLeft = l; input.touchRight = r;
      refresh();
    }
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const side = e.clientX < window.innerWidth / 2 ? -1 : 1;
      pointers.set(e.pointerId, side);
      const now = performance.now();
      const tap = now - (input._lastDown || 0) < 400 && Math.abs(e.clientX - (input._lastX || 0)) < 40;
      input._lastDown = now; input._lastX = e.clientX;
      setTouches();
      if (e.pointerType !== 'mouse') fire('touch');
      // a quick tap (or any click on a button) confirms
      if (e.pointerType === 'mouse' || tap) fire('pointerConfirm');
    });
    const up = (e) => { pointers.delete(e.pointerId); setTouches(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    window.addEventListener('pointerup', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  // gamepad: left stick steers, A / Start confirm
  input.pollGamepad = function () {
    let x = 0, y = 0;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || !p.connected) continue;
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      if (Math.abs(ax) > 0.18) x = ax;
      if (Math.abs(ay) > 0.3) y = ay;
      if (p.buttons[14] && p.buttons[14].pressed) x = -1;
      if (p.buttons[15] && p.buttons[15].pressed) x = 1;
      const a = (p.buttons[0] && p.buttons[0].pressed) || (p.buttons[9] && p.buttons[9].pressed);
      if (a && !input._padA) fire('confirm');
      input._padA = a;
      break;
    }
    input.padX = x; input.padY = y;
  };

  // ------------------------------------------------- curved-world bend patch
  // Every world material is bent in the vertex shader as a function of the
  // distance to the camera, so the run appears to roll left/right and drop
  // away over the next crest. Physics stays in straight coordinates.
  G.bend = {
    uBend: { value: new THREE.Vector3(0, -0.0012, 0) },
    uBendZ: { value: 0 },
  };
  const BEND_PARS = 'uniform vec3 uBend;\nuniform float uBendZ;\n';
  const BEND_FN = 'float bd = wB.z - uBendZ; wB.x += uBend.x * bd * bd; wB.y += uBend.y * bd * bd;\n';
  G.patchBend = function (shader) {
    shader.uniforms.uBend = G.bend.uBend;
    shader.uniforms.uBendZ = G.bend.uBendZ;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + BEND_PARS)
      .replace('#include <project_vertex>',
        'vec4 mvPosition = vec4( transformed, 1.0 );\n' +
        '#ifdef USE_BATCHING\n mvPosition = batchingMatrix * mvPosition;\n#endif\n' +
        '#ifdef USE_INSTANCING\n mvPosition = instanceMatrix * mvPosition;\n#endif\n' +
        'vec4 wB = modelMatrix * mvPosition;\n' + BEND_FN +
        'mvPosition = viewMatrix * wB;\n' +
        'gl_Position = projectionMatrix * mvPosition;\n')
      .replace('#include <worldpos_vertex>',
        '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\n' +
        'vec4 worldPosition = vec4( transformed, 1.0 );\n' +
        '#ifdef USE_BATCHING\n worldPosition = batchingMatrix * worldPosition;\n#endif\n' +
        '#ifdef USE_INSTANCING\n worldPosition = instanceMatrix * worldPosition;\n#endif\n' +
        'worldPosition = modelMatrix * worldPosition;\n' +
        '{ vec4 wB = worldPosition; ' + BEND_FN + ' worldPosition = wB; }\n#endif\n');
  };
  G.depthMat = new THREE.MeshDepthMaterial();
  G.depthMat.onBeforeCompile = G.patchBend;
  G.depthMatDS = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  G.depthMatDS.onBeforeCompile = G.patchBend;

  function mk(type, color, opts) {
    const m = new THREE[type](Object.assign({ color: color }, opts || {}));
    m.onBeforeCompile = G.patchBend;
    return m;
  }
  G.mat = {
    lambert: (c, o) => mk('MeshLambertMaterial', c, o),
    phong: (c, o) => mk('MeshPhongMaterial', c, o),
    standard: (c, o) => mk('MeshStandardMaterial', c, o),
    basic: (c, o) => mk('MeshBasicMaterial', c, o),
  };
  // cast/receive shadows with the bent depth material
  G.shadow = function (mesh, cast, receive) {
    mesh.castShadow = cast !== false;
    mesh.receiveShadow = receive !== false;
    if (mesh.castShadow) {
      const ds = mesh.material && mesh.material.side === THREE.DoubleSide;
      mesh.customDepthMaterial = ds ? G.depthMatDS : G.depthMat;
    }
    return mesh;
  };

  // ------------------------------------------------------------- canvas textures
  G.canvasTex = function (w, h, draw, opts) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (opts && opts.repeat) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(opts.repeat[0], opts.repeat[1]);
    }
    return t;
  };

  // small scratch objects shared across modules (never hold across calls)
  G.tmp = {
    v1: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(),
    v4: new THREE.Vector3(), v5: new THREE.Vector3(),
    q1: new THREE.Quaternion(), q2: new THREE.Quaternion(),
    m1: new THREE.Matrix4(), m2: new THREE.Matrix4(),
    e1: new THREE.Euler(),
  };
  G.UP = new THREE.Vector3(0, 1, 0);
})();
