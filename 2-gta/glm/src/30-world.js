// ---------------------------------------------------------------------------
// World: Calypso City. 1 unit = 1 m. North = -z, East = +x.
// ---------------------------------------------------------------------------
const GRID = {
  L: [-320, -240, -160, -80, 0, 80, 160, 240, 320], // road center lines
  asphaltHalf: 5.7, laneOff: 1.65, parkOff: 4.5, walkIn: 5.7, walkOut: 8.0, blockHalf: 32, buildHalf: 30, span: 328,
};
const World = {
  solids: [], circles: [], hash: new Map(), CELL: 32, windowMats: [], lampPool: null, lampBulbs: [],
  parkingSpots: [], places: {}, signs: [], billboards: [], mapCanvas: null, roadNodes: [], time: 0,
};

// ---- collision -------------------------------------------------------------
function hashKey(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
function cellOf(v) { return Math.floor(v / World.CELL); }
function addSolid(cx, cz, hx, hz, h = 10, kind = 'building', y0 = 0) {
  const s = { x0: cx - hx, z0: cz - hz, x1: cx + hx, z1: cz + hz, y0, y1: y0 + h, kind, cx, cz };
  World.solids.push(s);
  for (let ix = cellOf(s.x0); ix <= cellOf(s.x1); ix++) for (let iz = cellOf(s.z0); iz <= cellOf(s.z1); iz++) {
    const k = hashKey(ix, iz); let c = World.hash.get(k); if (!c) { c = { solids: [], circles: [] }; World.hash.set(k, c); } c.solids.push(s);
  }
  return s;
}
function addCircle(x, z, r, h = 5, kind = 'prop') {
  const c = { x, z, r, h, kind };
  World.circles.push(c);
  for (let ix = cellOf(x - r); ix <= cellOf(x + r); ix++) for (let iz = cellOf(z - r); iz <= cellOf(z + r); iz++) {
    const k = hashKey(ix, iz); let cell = World.hash.get(k); if (!cell) { cell = { solids: [], circles: [] }; World.hash.set(k, cell); } cell.circles.push(c);
  }
  return c;
}
const _query = { solids: [], circles: [] };
function queryStatic(x0, z0, x1, z1) {
  _query.solids.length = 0; _query.circles.length = 0;
  for (let ix = cellOf(x0); ix <= cellOf(x1); ix++) for (let iz = cellOf(z0); iz <= cellOf(z1); iz++) {
    const c = World.hash.get(hashKey(ix, iz)); if (!c) continue;
    for (const s of c.solids) if (!_query.solids.includes(s)) _query.solids.push(s);
    for (const s of c.circles) if (!_query.circles.includes(s)) _query.circles.push(s);
  }
  return _query;
}
// Push a circle (x,z,r) out of static geometry. Returns the total push vector magnitude (impact info in out).
function resolveStatic(x, z, r, out, y = 0, h = 1.8) {
  const q = queryStatic(x - r, z - r, x + r, z + r);
  let px = 0, pz = 0, hit = 0;
  for (const s of q.solids) {
    if (y + h < s.y0 || y > s.y1) continue;
    const cx = clamp(x, s.x0, s.x1), cz = clamp(z, s.z0, s.z1);
    let dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-6) { const d = Math.sqrt(d2); const p = r - d; dx /= d; dz /= d; x += dx * p; z += dz * p; px += dx * p; pz += dz * p; }
      else { // inside the box: push out along the smallest axis
        const l = x - s.x0, rr = s.x1 - x, t = z - s.z0, b = s.z1 - z; const m = Math.min(l, rr, t, b);
        if (m === l) { x = s.x0 - r; px -= l + r; } else if (m === rr) { x = s.x1 + r; px += rr + r; } else if (m === t) { z = s.z0 - r; pz -= t + r; } else { z = s.z1 + r; pz += b + r; }
      }
      hit = 1; if (out) { out.solid = s; out.nx = px; out.nz = pz; }
    }
  }
  for (const c of q.circles) {
    const dx = x - c.x, dz = z - c.z; const rr = r + c.r; const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2); const p = rr - d; x += dx / d * p; z += dz / d * p; px += dx / d * p; pz += dz / d * p; hit = 1; if (out) out.circle = c; }
  }
  out.x = x; out.z = z; out.px = px; out.pz = pz; out.hit = hit;
  return out;
}
// line of sight between two points against buildings (for police vision)
function hasLineOfSight(ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az; const len = Math.hypot(dx, dz);
  const steps = Math.ceil(len / 6);
  for (let i = 1; i < steps; i++) {
    const t = i / steps; const x = ax + dx * t, z = az + dz * t;
    const q = queryStatic(x - 0.1, z - 0.1, x + 0.1, z + 0.1);
    for (const s of q.solids) if (s.kind !== 'low' && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return false;
  }
  return true;
}

// ---- safe placement ----------------------------------------------------------
// True when a standing actor (radius r) at (x,z) overlaps no solid/circle. Used by every teleport.
World.isFree = function (x, z, r = 0.45) {
  const q = queryStatic(x - r, z - r, x + r, z + r);
  for (const s of q.solids) { if (s.y0 > 1.9) continue; if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) return false; }
  for (const c of q.circles) { const rr = r + c.r; if (c.h < 1.2) continue; if ((x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) < rr * rr) return false; }
  if (World.isWater(x, z) && !World.onPier(x, z)) return false;
  return true;
};
World.onPier = function (x, z) { return z >= 326 && z <= 448 && x >= 106 && x <= 134; };
const _safeRes = {};
// Nearest free spot to (x,z): rings of candidates outward (0.6 m steps) in 16 directions, biased toward `dir` (optional [dx,dz]) when several are equally near. Returns {x,z}.
World.safeSpot = function (x, z, r = 0.45, dir = null, maxR = 14) {
  if (World.isFree(x, z, r)) return { x, z };
  // a slight push out of the wall first (handles the "just touching a wall" case cleanly)
  const p = resolveStatic(x, z, r, _safeRes, 0, 1.8);
  if (p.hit && World.isFree(p.x, p.z, r) && Math.hypot(p.x - x, p.z - z) < 1.5) return { x: p.x, z: p.z };
  let best = null, bd = Infinity;
  for (let ring = 0.6; ring <= maxR; ring += 0.6) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + (ring * 0.37); // rotate rings so samples don't line up
      const cx = x + Math.cos(a) * ring, cz = z + Math.sin(a) * ring;
      if (!World.isFree(cx, cz, r)) continue;
      let score = ring;
      if (dir) score -= (Math.cos(a) * dir[0] + Math.sin(a) * dir[1]) * 0.5; // prefer the requested side
      if (score < bd) { bd = score; best = { x: cx, z: cz }; }
    }
    if (best) return best;
  }
  return { x, z };
};

// ---- ground --------------------------------------------------------------
World.groundY = function (x, z) {
  // hill ramp & plateau
  if (z < -318 && z >= -402 && Math.abs(x) <= 8.5) return 30 * clamp((-320 - z) / 80, 0, 1);
  if (z < -400 && Math.abs(x) <= 80) return 30;
  // pier
  if (z >= 326 && z <= 448 && x >= 106 && x <= 134) return 0.3 + 0.5 * smoothstep(328, 344, z);
  // promenade
  if (z >= 328 && z <= 342 && x >= -330 && x <= 330) return 0.3;
  // beach slope
  if (z > 342 && z <= 362 && x >= -330 && x <= 330) return lerp(0.3, -0.5, (z - 342) / 20);
  // sidewalks
  if (Math.abs(x) <= GRID.span && Math.abs(z) <= GRID.span) {
    const dx = Math.abs(x - GRID.L[Math.round((x + 320) / 80)]), dz = Math.abs(z - GRID.L[Math.round((z + 320) / 80)]);
    if ((dx > GRID.walkIn && dx <= GRID.walkOut && dz > GRID.asphaltHalf) || (dz > GRID.walkIn && dz <= GRID.walkOut && dx > GRID.asphaltHalf)) return 0.15;
  }
  // docks concrete pad (slightly raised)
  if (x > 328 && x < 432) return 0.1;
  return 0;
};
World.isWater = function (x, z) {
  if (x > 432) return true;
  if (z > 360 && !(x >= 106 && x <= 134 && z <= 448)) return true;
  return false;
};

// ---- static geometry batching ----------------------------------------------
const Batches = new Map();
function batch(mat, geo, cast = false) {
  let b = Batches.get(mat); if (!b) { b = { mat, geos: [], cast }; Batches.set(mat, b); } if (cast) b.cast = true;
  b.geos.push(geo);
}
function boxGeo(w, h, d, x, yBottom, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, yBottom + h / 2, z); return g; }
function planeGeo(w, d, x, y, z, ry = 0, uRep = 1, vRep = 1) {
  const g = new THREE.PlaneGeometry(w, d); const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep, uv.getY(i) * vRep);
  g.rotateX(-PI / 2); if (ry) g.rotateY(ry); g.translate(x, y, z); return g;
}
function placeModel(name, x, z, ry, s, opts = {}) {
  const m = Assets.models[name]; if (!m) return null;
  const o = m.scene.clone(true);
  o.position.set(x, opts.y ?? 0, z); o.rotation.y = ry; o.scale.setScalar(s);
  if (opts.scaleY) o.scale.y = s * opts.scaleY;
  Render.scene.add(o);
  if (opts.collide !== false) {
    const hx = (Math.abs(Math.sin(ry)) > 0.5 ? m.size.z : m.size.x) * s / 2, hz = (Math.abs(Math.sin(ry)) > 0.5 ? m.size.x : m.size.z) * s / 2;
    addSolid(x, z, hx - 0.25, hz - 0.25, m.size.y * s * (opts.scaleY || 1), opts.kind || 'building');
  }
  return o;
}
function instancedModel(name, items, opts = {}) {
  const m = Assets.models[name]; if (!m || !items.length) return null;
  const geos = []; let mat = null;
  m.scene.updateMatrixWorld(true);
  m.scene.traverse((o) => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); geos.push(g); mat = mat || o.material; } });
  const geo = mergeGeometries(geos, false);
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  items.forEach((it, i) => { p.set(it.x, it.y || 0, it.z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.ry || 0); const s = it.s || opts.s || 1; sc.set(s, s * (it.sy || 1), s); mtx.compose(p, q, sc); mesh.setMatrixAt(i, mtx); });
  mesh.castShadow = opts.cast !== false; mesh.receiveShadow = true; mesh.instanceMatrix.needsUpdate = true;
  Render.scene.add(mesh); return mesh;
}

// ---- materials -------------------------------------------------------------
let M = {};
function initMaterials() {
  const T = Assets.tex;
  M.grass = Mat.std(0xffffff, { map: T.grass }); M.grass.map.repeat.set(180, 180);
  M.sand = Mat.std(0xffffff, { map: T.sand });
  M.asphalt = Mat.std(0xffffff, { map: T.asphalt, roughness: 0.95 });
  M.road = Mat.std(0xffffff, { map: T.road, roughness: 0.95 });
  M.sidewalk = Mat.std(0xffffff, { map: T.sidewalk, roughness: 0.9 });
  M.curb = Mat.std(0x8e8b84, { roughness: 0.9 });
  M.concrete = Mat.std(0xffffff, { map: T.concrete });
  M.wood = Mat.std(0xffffff, { map: T.wood, roughness: 0.8 });
  M.rock = Mat.std(0xffffff, { map: T.rock });
  M.white = Mat.std(0xf2eee6); M.dark = Mat.std(0x24272e); M.red = Mat.std(0xc7302c); M.blue = Mat.std(0x2f5fd0); M.green = Mat.std(0x2f8f4e); M.orange = Mat.std(0xe8742c); M.yellow = Mat.std(0xe9c14b);
  M.metal = Mat.std(0x9aa0a8, { roughness: 0.45, metalness: 0.6 });
  M.line = Mat.std(0xe6e2d6, { roughness: 0.9 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x9fd0ff, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55 });
  M.facades = T.facades.map((f) => { const mat = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.em, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.8 }); World.windowMats.push(mat); return mat; });
  M.roof = Mat.std(0x3a3d44, { roughness: 0.95 });
  M.lampBulb = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd9a0, emissiveIntensity: 0.2 }); World.lampBulbs.push(M.lampBulb);
  M.pool = new THREE.MeshBasicMaterial({ map: T.pool, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  M.containers = [M.red, M.blue, M.green, M.orange, Mat.std(0xd9c7a0), Mat.std(0x6b4fa0)];
}

// ---- ground, water, roads --------------------------------------------------
function buildGround() {
  const T = Assets.tex;
  // land (everything west of the docks quay and north of the beach)
  batch(M.grass, planeGeo(1852, 1780, -494, 0, -530, 0, 1, 1));
  // water everywhere else
  const water = makeWater(); water.position.set(0, -0.45, 0); Render.scene.add(water); World.water = water;
  // beach (sloping into the sea)
  const bg = new THREE.PlaneGeometry(660, 20); bg.rotateX(-PI / 2); const uv = bg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 60, uv.getY(i) * 2.2);
  bg.rotateX(Math.atan2(0.8, 18)); bg.translate(0, -0.1, 351); batch(M.sand, bg);
  // promenade (raised) + sea wall
  batch(M.curb, boxGeo(660, 0.3, 14, 0, 0, 335));
  batch(M.sidewalk, planeGeo(660, 14, 0, 0.302, 335, 0, 150, 3.5));
  batch(M.concrete, boxGeo(437, 0.7, 0.6, -111.5, 0.3, 342.3)); batch(M.concrete, boxGeo(197, 0.7, 0.6, 231.5, 0.3, 342.3)); batch(M.concrete, boxGeo(0.6, 0.7, 660, -330, 0.3, 335));
  // docks concrete pad
  batch(M.concrete, planeGeo(104, 700, 380, 0.1, 10, 0, 26, 170));
  batch(M.curb, boxGeo(104, 0.1, 700, 380, 0, 10));
}

function makeWater() {
  const mat = new THREE.ShaderMaterial({
    transparent: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, sunDir: { value: new THREE.Vector3(-1, 0.2, 0) }, sunColor: { value: new THREE.Color(0xffd9a0) },
      deep: { value: new THREE.Color(0x0c2a3a) }, shallow: { value: new THREE.Color(0x2c6f7a) }, skyColor: { value: new THREE.Color(0xffb070) }, night: { value: 0 },
    }]),
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float time; varying vec3 vPos; varying vec3 vNormal;
      void main(){
        vec3 p = position;
        float w = sin(p.x * 0.08 + time * 1.1) * 0.18 + sin(p.y * 0.11 - time * 0.9) * 0.14 + sin((p.x + p.y) * 0.05 + time * 0.6) * 0.2;
        p.z += w;
        float dx = cos(p.x * 0.08 + time * 1.1) * 0.08 * 0.18 + cos((p.x + p.y) * 0.05 + time * 0.6) * 0.05 * 0.2;
        float dy = cos(p.y * 0.11 - time * 0.9) * 0.11 * 0.14 + cos((p.x + p.y) * 0.05 + time * 0.6) * 0.05 * 0.2;
        vNormal = normalize(vec3(-dx, 1.0, -dy));
        vec4 wp = modelMatrix * vec4(p, 1.0); vPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 sunDir, sunColor, deep, shallow, skyColor; uniform float night, time; varying vec3 vPos; varying vec3 vNormal;
      void main(){
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vPos);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 col = mix(deep, shallow, 0.35 + 0.35 * n.x) + skyColor * fres * 0.55;
        vec3 h = normalize(sunDir + v);
        float spec = pow(max(dot(n, h), 0.0), 220.0);
        col += sunColor * spec * 2.2 * (1.0 - night);
        float glint = pow(max(dot(n, h), 0.0), 30.0) * 0.08 * (1.0 - night);
        col += sunColor * glint;
        col = mix(col, col * 0.35 + vec3(0.02, 0.04, 0.08), night * 0.7);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200, 160, 160), mat);
  mesh.rotation.x = -PI / 2; mesh.receiveShadow = false; mesh.frustumCulled = false;
  World.waterMat = mat;
  return mesh;
}

function buildRoads() {
  const L = GRID.L, half = GRID.asphaltHalf, walkIn = GRID.walkIn, walkOut = GRID.walkOut;
  // road segments between intersections
  for (let i = 0; i < L.length; i++) {
    for (let k = 0; k < L.length - 1; k++) {
      const a = L[k] + 8, b = L[k + 1] - 8, len = b - a, mid = (a + b) / 2;
      // vertical road (along z) at x = L[i]
      batch(M.road, planeGeo(11.4, len, L[i], 0.02, mid, 0, 1, len / 11.4));
      // horizontal road (along x) at z = L[i]
      batch(M.road, planeGeo(11.4, len, mid, 0.025, L[i], PI / 2, 1, len / 11.4));
      // sidewalks both sides
      for (const sgn of [-1, 1]) {
        const wx = L[i] + sgn * (walkIn + walkOut) / 2, wz = L[i] + sgn * (walkIn + walkOut) / 2;
        batch(M.curb, boxGeo(walkOut - walkIn, 0.15, len, wx, 0, mid));
        batch(M.sidewalk, planeGeo(walkOut - walkIn, len, wx, 0.152, mid, 0, 1, len / 2.3));
        batch(M.curb, boxGeo(len, 0.15, walkOut - walkIn, mid, 0, wz));
        batch(M.sidewalk, planeGeo(len, walkOut - walkIn, mid, 0.152, wz, 0, len / 2.3, 1));
        // lamps
        for (let d = a + 9; d < b - 4; d += 26) {
          World.lamps.push({ x: L[i] + sgn * 7.3, z: d, ry: sgn > 0 ? PI / 2 : -PI / 2 });
          World.lamps.push({ x: d, z: L[i] + sgn * 7.3, ry: sgn > 0 ? 0 : PI });
        }
      }
    }
  }
  // intersections + corners + crosswalks
  for (const X of L) for (const Z of L) {
    batch(M.asphalt, planeGeo(11.4, 11.4, X, 0.02, Z, 0, 1.3, 1.3));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      batch(M.curb, boxGeo(walkOut - walkIn, 0.15, walkOut - walkIn, X + sx * (walkIn + walkOut) / 2, 0, Z + sz * (walkIn + walkOut) / 2));
      batch(M.sidewalk, planeGeo(walkOut - walkIn, walkOut - walkIn, X + sx * (walkIn + walkOut) / 2, 0.152, Z + sz * (walkIn + walkOut) / 2, 0, 1, 1));
    }
    // crosswalk bars on 4 approaches
    for (const dir of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const cx = X + dir[0] * 6.9, cz = Z + dir[1] * 6.9;
      for (let b = -4; b <= 4; b++) {
        const off = b * 1.1;
        if (dir[0] === 0) batch(M.line, planeGeo(0.55, 2.4, cx + off, 0.04, cz, 0)); else batch(M.line, planeGeo(2.4, 0.55, cx, 0.04, cz + off, 0));
      }
    }
  }
  // street parking spots (parallel) on random segments
  const rng = mulberry32(99);
  for (let n = 0; n < 14; n++) {
    const i = randi(0, 8), k = randi(0, 7), sgn = rng() < 0.5 ? -1 : 1, vertical = rng() < 0.5;
    const along = L[k] + rand(16, 56);
    if (vertical) World.parkingSpots.push({ x: L[i] + sgn * GRID.parkOff, z: along, ry: sgn > 0 ? PI : 0, kind: 'traffic' });
    else World.parkingSpots.push({ x: along, z: L[i] + sgn * GRID.parkOff, ry: sgn > 0 ? PI / 2 : -PI / 2, kind: 'traffic' });
  }
}
World.lamps = [];
