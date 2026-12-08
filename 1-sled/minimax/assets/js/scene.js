/* TUBE RUSH — scene: renderer, lights with a shadow frustum that follows the hero,
   sky dome, distant mountains, clouds and the "curved world" bend. */
(function () {
  'use strict';
  const G = window.G, C = G.cfg;
  const S = G.scene = {};
  let renderer, scene, camera, sun, hemi, sky, backdrop, clouds;
  const FOG = 0xd6e9fb;
  // direction from the scene towards the sun (upper left, a little behind the camera)
  const sunDir = new THREE.Vector3(-0.55, 0.78, 0.34).normalize();
  const lr = new THREE.Vector3().crossVectors(G.UP, sunDir).normalize();
  const lu = new THREE.Vector3().crossVectors(sunDir, lr).normalize();
  const SH = { w: 52, h: 70, map: 2048 };
  const _f = new THREE.Vector3(), _p = new THREE.Vector3();

  S.sunDir = sunDir;

  S.init = function (container) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(renderer.domElement);
    S.renderer = renderer;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(FOG);
    scene.fog = new THREE.Fog(FOG, 120, 410);
    S.scene = scene;

    camera = new THREE.PerspectiveCamera(64, 1, 0.3, 6000);
    scene.add(camera);
    S.camera = camera;

    hemi = new THREE.HemisphereLight(0xf1f7ff, 0x8ea8d8, 1.7);
    scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SH.map, SH.map);
    const sc = sun.shadow.camera;
    sc.left = -SH.w; sc.right = SH.w; sc.top = SH.h; sc.bottom = -SH.h;
    sc.near = 20; sc.far = 380;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.06;
    scene.add(sun, sun.target);

    // sky dome: gradient that fades into the fog colour below the horizon
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0x4f9df0) },
        uHorizon: { value: new THREE.Color(FOG) },
        uSun: { value: sunDir },
      },
      vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: [
        'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; varying vec3 vDir;',
        'void main(){',
        '  vec3 d = normalize(vDir);',
        '  float t = smoothstep(-0.34, 0.22, d.y);',
        '  vec3 c = mix(uHorizon, uTop, t);',
        '  float s = max(dot(d, uSun), 0.0);',
        '  c += vec3(1.0, 0.92, 0.75) * (pow(s, 500.0) * 1.4 + pow(s, 14.0) * 0.1);',
        '  gl_FragColor = vec4(c, 1.0);',
        '  #include <colorspace_fragment>',
        '}',
      ].join('\n'),
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 14), skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    scene.add(sky);

    buildBackdrop();
    S.resize();
    window.addEventListener('resize', S.resize);
  };

  function buildBackdrop() {
    backdrop = new THREE.Group();
    const rnd = G.rng(2024);
    const parts = [];
    const haze = new THREE.Color(0xc4dcf6), snow = new THREE.Color(0xfbfdff), rock = new THREE.Color(0x8fa6cc);
    const N = 26;
    for (let k = 0; k < N; k++) {
      const az = (k + rnd.range(-0.35, 0.35)) / N * Math.PI * 2;
      const dist = rnd.range(1700, 2500);
      const rad = rnd.range(300, 640), h = rnd.range(420, 900);
      const m = new THREE.Matrix4().makeRotationY(rnd() * 6.28)
        .setPosition(Math.sin(az) * dist, -780 - rnd() * 60, -Math.cos(az) * dist);
      parts.push({
        geo: new THREE.ConeGeometry(rad, h, 7, 4), matrix: m,
        color: haze, color2: k % 3 === 0 ? rock : snow, y0: -780, y1: -780 + h * 0.8,
      });
      if (rnd() < 0.6) {
        const m2 = new THREE.Matrix4().makeRotationY(rnd() * 6.28)
          .setPosition(Math.sin(az + 0.09) * dist * 0.94, -800, -Math.cos(az + 0.09) * dist * 0.94);
        parts.push({ geo: new THREE.ConeGeometry(rad * 0.7, h * 0.72, 6, 3), matrix: m2, color: haze, color2: snow, y0: -800, y1: -800 + h * 0.6 });
      }
    }
    const mm = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false });
    const mountains = new THREE.Mesh(G.mergeParts(parts), mm);
    mountains.frustumCulled = false;
    backdrop.add(mountains);

    // a few chunky clouds hanging over the valley
    clouds = [];
    const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false });
    const white = new THREE.Color(0xffffff);
    for (let k = 0; k < 13; k++) {
      const parts2 = [];
      const n = rnd.int(4, 6);
      for (let j = 0; j < n; j++) {
        const sx = rnd.range(80, 150), sy = rnd.range(26, 42), sz = rnd.range(60, 100);
        const m = new THREE.Matrix4().makeScale(sx, sy, sz)
          .setPosition((j - n / 2) * 85 + rnd.range(-20, 20), rnd.range(-14, 14), rnd.range(-30, 30));
        parts2.push({ geo: new THREE.SphereGeometry(1, 7, 5), matrix: m, color: white });
      }
      const mesh = new THREE.Mesh(G.mergeParts(parts2), cm);
      mesh.frustumCulled = false;
      const az = rnd.range(-1.25, 1.25), dist = rnd.range(1400, 2300);
      mesh.position.set(Math.sin(az) * dist, rnd.range(-330, 120), -Math.cos(az) * dist);
      mesh.userData.speed = rnd.range(3, 9);
      backdrop.add(mesh);
      clouds.push(mesh);
    }
    scene.add(backdrop);
  }

  S.resize = function () {
    const el = renderer.domElement.parentElement || document.body;
    const w = Math.max(2, el.clientWidth), h = Math.max(2, el.clientHeight);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  // per-frame: bend of the world, shadow frustum, backdrop
  S.update = function (dt, focus, time) {
    const s = -focus.z;
    camera.updateMatrixWorld();
    // the world rolls slowly left/right and drops away over the next crest
    G.bend.uBendZ.value = camera.position.z;
    G.bend.uBend.value.set(
      1.15e-4 * Math.sin(s * 0.0031 + 0.6),
      -6.2e-5,
      0);
    // shadow camera follows the hero, snapped to shadow-map texels so it does not shimmer
    _f.set(focus.x, focus.y - 8, focus.z - 28);
    const ts = 2 * SH.w / SH.map, ts2 = 2 * SH.h / SH.map;
    const fx = Math.round(_f.dot(lr) / ts) * ts, fy = Math.round(_f.dot(lu) / ts2) * ts2, fz = _f.dot(sunDir);
    _p.set(0, 0, 0).addScaledVector(lr, fx).addScaledVector(lu, fy).addScaledVector(sunDir, fz);
    sun.target.position.copy(_p);
    sun.position.copy(_p).addScaledVector(sunDir, 190);
    sun.target.updateMatrixWorld();
    // backdrop is glued to the camera, like a skybox
    backdrop.position.copy(camera.position);
    sky.position.copy(camera.position);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 2400) c.position.x = -2400;
    }
  };

  S.render = function () { renderer.render(scene, camera); };
})();
