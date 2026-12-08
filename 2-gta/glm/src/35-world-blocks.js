// ---------------------------------------------------------------------------
// Blocks, buildings, landmarks
// ---------------------------------------------------------------------------
const blockCenter = (ix, iz) => [-280 + ix * 80, -280 + iz * 80];
const SPECIAL = { police: [2, 2], hospital: [5, 2], garage: [6, 5], gas: [1, 5], park: [2, 5], marina: [5, 7], impound: [7, 4], plaza: [4, 3] };
const COMMERCIAL = [...'abcdefghijklmn'].map((c) => 'bld-' + c).concat([...'abcdefgh'].map((c) => 'low-' + c));
const SKY = ['sky-a', 'sky-b', 'sky-c', 'sky-d', 'sky-e'];
const HOUSES = [...'abcdefghijklmn'].map((c) => 'house-' + c);
const WAREHOUSE = ['low-wide-a', 'low-wide-b', 'low-a', 'low-d', 'low-f'];
const TREE_SPOTS = [];

function blockType(ix, iz) {
  for (const k in SPECIAL) if (SPECIAL[k][0] === ix && SPECIAL[k][1] === iz) return k;
  if (ix === 7) return 'industrial';
  if ((ix === 3 || ix === 4) && (iz === 3 || iz === 4)) return 'downtown';
  if (ix <= 1 || (ix === 2 && (iz <= 1 || iz === 3 || iz >= 6))) return 'residential';
  return 'commercial';
}

// Fill one side of a block with buildings. side: 0=N (faces -z), 1=S, 2=W, 3=E.
function fillSide(cx, cz, side, pool, sMin, sMax, rng, opts = {}) {
  const alongX = side < 2, sign = (side === 0 || side === 2) ? -1 : 1;
  const edge = alongX ? cz + sign * GRID.buildHalf : cx + sign * GRID.buildHalf;
  const ry = side === 0 ? PI : side === 1 ? 0 : side === 2 ? -PI / 2 : PI / 2;
  const inset = opts.inset || 0, yard = opts.yard || 0;
  let a = (alongX ? cx : cz) - GRID.buildHalf + inset;
  const end = (alongX ? cx : cz) + GRID.buildHalf - inset;
  const placed = [];
  while (a < end - 5) {
    const name = pool[Math.floor(rng() * pool.length)];
    const s = lerp(sMin, sMax, rng());
    const m = Assets.models[name]; if (!m) break;
    const w = (alongX ? m.size.x : m.size.z) * s, d = (alongX ? m.size.z : m.size.x) * s;
    if (a + w > end) break;
    const along = a + w / 2, depthPos = edge - sign * (yard + d / 2);
    const x = alongX ? along : depthPos, z = alongX ? depthPos : along;
    placeModel(name, x, z, ry, s, { kind: 'building' });
    placed.push({ x, z, w, d, side });
    a += w + lerp(0.6, 3, rng());
  }
  return placed;
}

function buildCommercial(cx, cz, rng) {
  const sides = [0, 1, 2, 3];
  for (const side of sides) {
    const inset = side < 2 ? 0 : 13;
    const pool = rng() < 0.3 ? ['low-a', 'low-b', 'low-c', 'low-d', 'low-e', 'low-f', 'low-g', 'low-h'] : COMMERCIAL;
    const placed = fillSide(cx, cz, side, pool, 9, 12, rng, { inset });
    // awnings / parasols in front of some shops
    for (const p of placed) {
      if (rng() < 0.35) {
        const ax = side < 2 ? p.x : p.x + (side === 2 ? -(p.d / 2 + 1) : p.d / 2 + 1);
        const az = side < 2 ? p.z + (side === 0 ? -(p.d / 2 + 1) : p.d / 2 + 1) : p.z;
        placeModel(rng() < 0.5 ? 'awning' : 'awning-wide', ax, az, side === 0 ? PI : side === 1 ? 0 : side === 2 ? -PI / 2 : PI / 2, 8, { collide: false, y: 3.2 });
      }
    }
  }
  // dumpsters in the alley
  if (rng() < 0.6) placeModel('dumpster', cx + lerp(-10, 10, rng()), cz + lerp(-10, 10, rng()), rng() * PI, 2.2, { kind: 'prop' });
}

function buildResidential(cx, cz, rng) {
  for (const side of [0, 1]) {
    const placed = fillSide(cx, cz, side, HOUSES, 6.4, 7.6, rng, { inset: 4, yard: 5 });
    for (const p of placed) {
      // front yard tree + driveway + fence pieces
      if (rng() < 0.7) TREE_SPOTS.push({ x: p.x + lerp(-6, 6, rng()), z: p.z + (side === 0 ? -4 : 4) + lerp(-1, 1, rng()), s: lerp(4, 6, rng()), ry: rng() * PI });
      if (rng() < 0.5) placeModel('driveway', p.x + p.w / 2 - 2.5, p.z + (side === 0 ? -(p.d / 2 + 3) : p.d / 2 + 3), side === 0 ? PI : 0, 6, { collide: false });
      if (rng() < 0.4) placeModel('fence', p.x - p.w / 2 - 1.5, p.z + (side === 0 ? -(p.d / 2 + 2) : p.d / 2 + 2), 0, 5, { collide: false });
      if (rng() < 0.3) placeModel('planter', p.x + p.w / 2 + 1.2, p.z + (side === 0 ? -(p.d / 2 + 2) : p.d / 2 + 2), 0, 2.5, { kind: 'prop' });
    }
  }
  // big backyard trees
  for (let i = 0; i < 5; i++) TREE_SPOTS.push({ x: cx + lerp(-24, 24, rng()), z: cz + lerp(-8, 8, rng()), s: lerp(5, 8, rng()), ry: rng() * PI });
}

function tower(x, z, w, d, h, rng) {
  const variant = h > 70 ? 2 : h > 50 ? 0 : h > 36 ? 1 : 3;
  const mat = M.facades[variant];
  const g = new THREE.BoxGeometry(w, h, d);
  // scale facade UVs so a floor is ~3.2 m and windows keep their width
  const floors = [18, 14, 22, 12][variant];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(w / 18)), uv.getY(i) * (h / (3.2 * floors)));
  g.translate(x, h / 2, z);
  const mesh = new THREE.Mesh(g, [mat, mat, M.roof, M.roof, mat, mat]);
  mesh.castShadow = mesh.receiveShadow = true; Render.scene.add(mesh);
  addSolid(x, z, w / 2, d / 2, h, 'building');
  // rooftop details
  batch(M.roof, boxGeo(w * 0.3, 3, d * 0.3, x + w * 0.2, h, z - d * 0.2));
  batch(M.metal, boxGeo(0.6, 12, 0.6, x - w * 0.25, h, z + d * 0.25));
  batch(M.dark, boxGeo(w * 0.5, 1.2, 0.4, x, h + 0.2, z + d / 2 - 0.3));
}

function buildDowntown(cx, cz, rng) {
  const q = [[-15, -15], [15, -15], [-15, 15], [15, 15]];
  const order = q.sort(() => rng() - 0.5);
  // two Kenney skyscrapers
  for (let i = 0; i < 2; i++) { const [ox, oz] = order[i]; placeModel(SKY[Math.floor(rng() * SKY.length)], cx + ox, cz + oz, rng() < 0.5 ? 0 : PI, lerp(14, 17, rng())); }
  // one procedural tower
  { const [ox, oz] = order[2]; tower(cx + ox, cz + oz, lerp(20, 26, rng()), lerp(20, 26, rng()), lerp(45, 95, rng()), rng); }
  // plaza corner
  { const [ox, oz] = order[3]; batch(M.concrete, planeGeo(28, 28, cx + ox, 0.03, cz + oz, 0, 7, 7)); for (let i = 0; i < 3; i++) TREE_SPOTS.push({ x: cx + ox + lerp(-10, 10, rng()), z: cz + oz + lerp(-10, 10, rng()), s: lerp(4, 6, rng()), ry: rng() * PI }); }
}

function buildIndustrial(cx, cz, rng) {
  fillSide(cx, cz, 3, WAREHOUSE, 13, 15, rng, { inset: 2 });
  fillSide(cx, cz, 0, WAREHOUSE, 12, 14, rng, { inset: 14 });
  // container stacks inside the block
  for (let i = 0; i < 4; i++) {
    const x = cx - 18 + i * 12, z = cz + lerp(4, 14, rng()), n = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k++) batch(M.containers[Math.floor(rng() * M.containers.length)], boxGeo(11, 2.6, 2.6, x, 0.1 + k * 2.6, z, rng() < 0.5 ? 0 : PI / 2));
    addSolid(x, z, 5.6, 5.6, n * 2.6, 'building');
  }
  if (rng() < 0.5) placeModel('cone', cx + 10, cz - 6, 0, 1.5, { collide: false });
  if (rng() < 0.5) placeModel('barrier', cx - 22, cz - 10, 0, 2, { kind: 'prop' });
}

// ---- landmarks -------------------------------------------------------------
function signPlane(tex, w, h, x, y, z, ry, emissive = 0.6) {
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: emissive, roughness: 0.6, transparent: false });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; Render.scene.add(m); return m;
}
function poleSign(tex, x, z, ry, w = 7, h = 1.8, poleH = 7) {
  batch(M.metal, boxGeo(0.35, poleH, 0.35, x, 0, z));
  const g = boxGeo(w, h, 0.3, x, poleH, z, ry); batch(M.dark, g);
  const off = 0.17, fx = x + Math.sin(ry) * off, fz = z + Math.cos(ry) * off;
  signPlane(tex, w, h, fx, poleH + h / 2, fz, ry);
  addCircle(x, z, 0.5, poleH, 'prop');
}

function buildGarage() {
  const [cx, cz] = blockCenter(6, 5); // (200, 120)
  const x0 = 186, x1 = 214, z0 = 92, z1 = 112, h = 8;
  const wall = (w, d, x, z, y = 0, hh = h) => { batch(M.concrete, boxGeo(w, hh, d, x, y, z)); };
  wall(x1 - 204, 0.6, (204 + x1) / 2, z1 - 0.3); wall(196 - x0, 0.6, (x0 + 196) / 2, z1 - 0.3); // front pieces beside the 8 m door (x 196..204); the door faces the lot (+z)
  wall(8, 0.6, 200, z1 - 0.3, 5.5, 2.5); // lintel
  wall(x1 - x0, 0.6, 200, z0 + 0.3); wall(0.6, z1 - z0, x0 + 0.3, (z0 + z1) / 2); wall(0.6, z1 - z0, x1 - 0.3, (z0 + z1) / 2);
  batch(M.roof, boxGeo(x1 - x0 + 0.6, 0.5, z1 - z0 + 0.6, 200, h, (z0 + z1) / 2));
  batch(M.concrete, planeGeo(x1 - x0 - 1, z1 - z0 - 1, 200, 0.05, (z0 + z1) / 2, 0, 6, 6));
  // solids
  addSolid((204 + x1) / 2, z1 - 0.3, (x1 - 204) / 2, 0.3, h, 'building'); addSolid((x0 + 196) / 2, z1 - 0.3, (196 - x0) / 2, 0.3, h, 'building');
  addSolid(200, z0 + 0.3, 14, 0.3, h, 'building'); addSolid(x0 + 0.3, 101, 0.3, 10, h, 'building'); addSolid(x1 - 0.3, 101, 0.3, 10, h, 'building');
  // roller door (animated)
  const doorMat = new THREE.MeshStandardMaterial({ map: Assets.tex.signs.garageDoor, roughness: 0.6, metalness: 0.3 });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(8, 5.5), doorMat); door.position.set(200, 2.75, z1 + 0.02); Render.scene.add(door);
  const doorSolid = addSolid(200, z1, 4, 0.4, 5.5, 'door');
  World.garage = { door, doorSolid, x: 200, z: z1, doorOpen: 0, lot: { x: 200, z: 131 } };
  // sign
  signPlane(Assets.tex.signs.reyes, 12, 3, 200, 10, z1 + 0.3, 0, 0.9);
  batch(M.dark, boxGeo(12.4, 3.4, 0.4, 200, 8.3, z1 + 0.1));
  // interior workbench + lamp
  batch(M.dark, boxGeo(6, 0.9, 1, 190, 0, 108)); batch(M.lampBulb, boxGeo(2.4, 0.2, 0.4, 200, 6.5, 102));
  const lamp = new THREE.PointLight(0xffe0b0, 60, 26, 1.6); lamp.position.set(200, 5.8, 102); lamp.castShadow = false; Render.scene.add(lamp);
  // parking lot, with its own lamps and a door light so the entrance reads at night
  batch(M.asphalt, planeGeo(56, 38, 200, 0.03, 131, 0, 12, 8));
  World.lamps.push({ x: 214, z: 137, ry: PI / 2 }, { x: 186, z: 137, ry: -PI / 2 });
  // real light under each lot lamp (no shadows: cheap) + a door light
  for (const lx of [211.8, 188.2]) { const l = new THREE.PointLight(0xffd9a0, 70, 34, 1.5); l.position.set(lx, 6.2, 137); l.castShadow = false; Render.scene.add(l); }
  const doorLamp = new THREE.PointLight(0xffe0b0, 40, 22, 1.6); doorLamp.position.set(200, 5.2, z1 + 2.5); doorLamp.castShadow = false; Render.scene.add(doorLamp);
  batch(M.dark, boxGeo(1.4, 0.25, 0.6, 200, 5.4, z1 + 0.5)); batch(M.lampBulb, boxGeo(1.0, 0.15, 0.4, 200, 5.25, z1 + 0.5));
  for (const px of [186, 194, 206, 214]) batch(M.line, planeGeo(0.25, 10, px, 0.05, 142, 0));
  World.parkingSpots.push({ x: 190, z: 142, ry: PI, kind: 'tow' }, { x: 198, z: 142, ry: PI, kind: 'traffic' }, { x: 210, z: 142, ry: PI, kind: 'traffic' });
  World.places.garage = { x: 200, z: 118 };
  World.places.garageInside = { x: 200, z: 102 };
}

function buildPolice() {
  const [cx, cz] = blockCenter(2, 2);
  placeModel('bld-g', cx, cz - 14, 0, 11);
  signPlane(Assets.tex.signs.police, 10, 2.5, cx, 8.5, cz - 14 + Assets.models['bld-g'].size.z * 11 / 2 + 0.1, 0, 1.2);
  batch(M.asphalt, planeGeo(52, 24, cx, 0.03, cz + 18, 0, 10, 5));
  for (const px of [-18, -6, 6, 18]) batch(M.line, planeGeo(0.25, 10, cx + px, 0.05, cz + 20, 0));
  World.parkingSpots.push({ x: cx - 12, z: cz + 20, ry: 0, kind: 'police' }, { x: cx + 12, z: cz + 20, ry: 0, kind: 'police' });
  // rooftop beacon
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), new THREE.MeshStandardMaterial({ color: 0x4d8dff, emissive: 0x4d8dff, emissiveIntensity: 2 }));
  beacon.position.set(cx, Assets.models['bld-g'].size.y * 11 + 0.6, cz - 14); Render.scene.add(beacon); World.policeBeacon = beacon;
  batch(M.metal, boxGeo(0.2, 3, 0.2, cx, Assets.models['bld-g'].size.y * 11, cz - 14));
  for (const fx of [-6, 0, 6]) { batch(M.metal, boxGeo(0.15, 9, 0.15, cx + fx, 0, cz + 6)); }
  batch(M.red, boxGeo(1.2, 0.7, 0.05, cx - 6, 8, cz + 6)); batch(M.blue, boxGeo(1.2, 0.7, 0.05, cx, 8, cz + 6)); batch(M.white, boxGeo(1.2, 0.7, 0.05, cx + 6, 8, cz + 6));
  World.places.police = { x: cx, z: cz + 14 };
}

function buildHospital() {
  const [cx, cz] = blockCenter(5, 2);
  placeModel('bld-c', cx, cz - 14, 0, 12);
  signPlane(Assets.tex.signs.hospital, 10, 2.5, cx, 10, cz - 14 + Assets.models['bld-c'].size.z * 12 / 2 + 0.1, 0, 1.0);
  batch(M.asphalt, planeGeo(40, 20, cx, 0.03, cz + 20, 0, 8, 4));
  World.parkingSpots.push({ x: cx - 8, z: cz + 20, ry: 0, kind: 'ambulance' }, { x: cx + 8, z: cz + 20, ry: 0, kind: 'traffic' });
  World.places.hospital = { x: cx, z: cz + 10 };
}

function buildGas() {
  const [cx, cz] = blockCenter(1, 5);
  for (const [ox, oz] of [[-8, -5], [8, -5], [-8, 5], [8, 5]]) batch(M.white, boxGeo(0.5, 5.5, 0.5, cx + ox, 0, cz + oz));
  batch(M.red, boxGeo(20, 0.6, 14, cx, 5.5, cz));
  batch(M.white, boxGeo(20.4, 0.3, 14.4, cx, 6.1, cz));
  for (const ox of [-4, 4]) { batch(M.white, boxGeo(1.2, 1.6, 0.6, cx + ox, 0.15, cz)); batch(M.red, boxGeo(1.2, 0.3, 0.62, cx + ox, 1.3, cz)); addCircle(cx + ox, cz, 0.8, 1.6, 'prop'); }
  batch(M.concrete, planeGeo(30, 24, cx, 0.04, cz, 0, 6, 5));
  placeModel('low-wide-a', cx + 2, cz + 22, PI, 7);
  poleSign(Assets.tex.signs.gas, cx - 24, cz - 14, PI / 2, 7, 1.8, 8);
  World.parkingSpots.push({ x: cx + 14, z: cz + 12, ry: PI / 2, kind: 'traffic' });
}

function buildPark() {
  const [cx, cz] = blockCenter(2, 5);
  batch(M.grass, planeGeo(60, 60, cx, 0.04, cz, 0, 12, 12));
  batch(M.concrete, planeGeo(60, 3, cx, 0.06, cz, 0, 15, 1)); batch(M.concrete, planeGeo(3, 60, cx, 0.06, cz, 0, 1, 15));
  const pond = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshStandardMaterial({ color: 0x2b6f80, roughness: 0.2, metalness: 0.2 }));
  pond.rotation.x = -PI / 2; pond.position.set(cx + 14, 0.08, cz - 12); Render.scene.add(pond);
  batch(M.curb, new THREE.TorusGeometry(9.2, 0.35, 6, 32).rotateX(PI / 2).translate(cx + 14, 0.12, cz - 12));
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; TREE_SPOTS.push({ x: cx + Math.cos(a) * lerp(20, 27, Math.random()), z: cz + Math.sin(a) * lerp(20, 27, Math.random()), s: lerp(5, 8, Math.random()), ry: Math.random() * PI }); }
  for (const [ox, oz] of [[-6, 6], [6, -6], [-6, -16], [16, 10]]) { batch(M.wood, boxGeo(2.4, 0.1, 0.6, cx + ox, 0.5, cz + oz)); batch(M.dark, boxGeo(0.1, 0.5, 0.5, cx + ox - 1, 0, cz + oz)); batch(M.dark, boxGeo(0.1, 0.5, 0.5, cx + ox + 1, 0, cz + oz)); }
  World.places.park = { x: cx, z: cz };
}

function buildPlaza() {
  const [cx, cz] = blockCenter(4, 3);
  batch(M.concrete, planeGeo(60, 60, cx, 0.04, cz, 0, 15, 15));
  batch(M.curb, new THREE.CylinderGeometry(6, 6.4, 0.9, 32).translate(cx, 0.45, cz));
  const water = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32), new THREE.MeshStandardMaterial({ color: 0x3a8ea0, roughness: 0.15, metalness: 0.3 }));
  water.rotation.x = -PI / 2; water.position.set(cx, 0.8, cz); Render.scene.add(water);
  batch(M.concrete, new THREE.CylinderGeometry(1, 1.4, 2.4, 16).translate(cx, 1.2, cz));
  addCircle(cx, cz, 6.5, 1, 'prop');
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; TREE_SPOTS.push({ x: cx + Math.cos(a) * 24, z: cz + Math.sin(a) * 24, s: lerp(6, 8, Math.random()), ry: Math.random() * PI }); }
  World.places.plaza = { x: cx, z: cz };
}

function buildMarina() {
  const [cx, cz] = blockCenter(5, 7);
  batch(M.asphalt, planeGeo(60, 58, cx, 0.03, cz, 0, 12, 12));
  for (const px of [-20, -8, 4, 16]) batch(M.line, planeGeo(0.25, 12, cx + px, 0.05, cz + 10, 0));
  placeModel('low-wide-b', cx + 18, cz - 20, PI, 7);
  poleSign(Assets.tex.signs.marina, cx - 24, cz - 22, PI, 8, 2, 8);
  World.parkingSpots.push({ x: cx - 14, z: cz + 10, ry: PI, kind: 'duchess' }, { x: cx - 2, z: cz + 10, ry: PI, kind: 'traffic' }, { x: cx + 10, z: cz + 10, ry: PI, kind: 'traffic' }, { x: cx + 16, z: cz - 8, ry: PI / 2, kind: 'traffic' });
  World.places.marina = { x: cx - 14, z: cz + 10 };
  // fishing boats in the marina basin (west of the pier)
  for (let i = 0; i < 5; i++) {
    const bx = -40 + i * 26, bz = 378 + (i % 2) * 14;
    batch(M.white, boxGeo(4, 1.6, 10, bx, -0.2, bz)); batch(M.blue, boxGeo(3, 1.4, 3.5, bx, 1.4, bz - 1)); batch(M.dark, boxGeo(4.2, 0.3, 10.2, bx, 1.4, bz));
    batch(M.wood, boxGeo(2, 0.4, 40, bx + 13, 0.4, 375));
  }
}

function buildImpound() {
  const [cx, cz] = blockCenter(7, 4);
  const fence = (x, z, w, d) => batch(M.metal, boxGeo(w, 2.2, d, x, 0, z));
  fence(cx, cz - 28, 56, 0.2); fence(cx, cz + 28, 56, 0.2); fence(cx + 28, cz, 0.2, 56);
  fence(cx - 28, cz - 16, 0.2, 24); fence(cx - 28, cz + 16, 0.2, 24);
  addSolid(cx, cz - 28, 28, 0.3, 2.2, 'fence'); addSolid(cx, cz + 28, 28, 0.3, 2.2, 'fence'); addSolid(cx + 28, cz, 0.3, 28, 2.2, 'fence');
  addSolid(cx - 28, cz - 16, 0.3, 12, 2.2, 'fence'); addSolid(cx - 28, cz + 16, 0.3, 12, 2.2, 'fence');
  batch(M.asphalt, planeGeo(56, 56, cx, 0.03, cz, 0, 10, 10));
  batch(M.concrete, boxGeo(4, 3, 4, cx - 22, 0, cz - 8)); signPlane(Assets.tex.signs.impound, 8, 1.5, cx - 28, 4.2, cz, -PI / 2, 0.8);
  for (let i = 0; i < 6; i++) World.parkingSpots.push({ x: cx - 8 + (i % 3) * 12, z: cz - 10 + Math.floor(i / 3) * 14, ry: PI, kind: i === 0 ? 'traffic-fast' : 'traffic' });
  World.places.impound = { x: cx, z: cz };
}

function buildDocks() {
  // container yard on the concrete pad east of the city (x 336..426)
  const rng = mulberry32(5);
  for (let row = 0; row < 8; row++) {
    const z = -290 + row * 68;
    for (let i = 0; i < 6; i++) {
      const x = 344 + i * 13, n = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) batch(M.containers[Math.floor(rng() * M.containers.length)], boxGeo(12.2, 2.6, 2.6, x, 0.1 + k * 2.6, z));
      addSolid(x, z, 6.1, 1.4, n * 2.6, 'building');
      if (rng() < 0.6) { for (let k = 0; k < n; k++) batch(M.containers[Math.floor(rng() * M.containers.length)], boxGeo(12.2, 2.6, 2.6, x, 0.1 + k * 2.6, z + 4)); addSolid(x, z + 4, 6.1, 1.4, n * 2.6, 'building'); }
    }
  }
  // gantry cranes
  for (const cz of [-200, -20, 160]) {
    for (const dz of [-14, 14]) for (const dx of [-2, 2]) batch(M.orange, boxGeo(1.2, 26, 1.2, 416 + dx, 0, cz + dz));
    batch(M.orange, boxGeo(3, 2.2, 36, 416, 26, cz)); batch(M.dark, boxGeo(4, 3, 4, 416, 22, cz)); batch(M.metal, boxGeo(0.2, 14, 0.2, 416, 8, cz));
    addSolid(416, cz - 14, 3, 1.5, 26, 'building'); addSolid(416, cz + 14, 3, 1.5, 26, 'building');
  }
  batch(M.concrete, boxGeo(1.2, 0.8, 700, 431, 0, 10)); addSolid(431, 10, 0.8, 350, 0.8, 'fence');
  poleSign(Assets.tex.signs.docks, 338, 120, -PI / 2, 14, 1.8, 9);
  World.places.docks = { x: 380, z: -60 };
}

function buildHill() {
  // Mount Ciruela: plateau with radio tower, reached by a ramp from the north avenue
  const H = 30;
  const plateau = new THREE.BoxGeometry(160, H, 160);
  const mesh = new THREE.Mesh(plateau, [M.rock, M.rock, M.grass, M.rock, M.rock, M.rock]);
  mesh.position.set(0, H / 2, -480); mesh.castShadow = mesh.receiveShadow = true; Render.scene.add(mesh);
  batch(M.rock, boxGeo(176, 5, 176, 0, 0, -480));
  // plateau edge barriers (invisible-ish low walls) except the ramp opening
  addSolid(-44.25, -401.5, 35.75, 1.5, 3, 'fence', H); addSolid(44.25, -401.5, 35.75, 1.5, 3, 'fence', H);
  addSolid(-40.5, -480, 1.5, 80, 3, 'fence', H); addSolid(40.5, -480, 1.5, 80, 3, 'fence', H); addSolid(0, -558.5, 80, 1.5, 3, 'fence', H);
  batch(M.concrete, boxGeo(71.5, 1, 0.6, -44.25, H, -400.6)); batch(M.concrete, boxGeo(71.5, 1, 0.6, 44.25, H, -400.6)); batch(M.concrete, boxGeo(0.6, 1, 160, -79.6, H, -480)); batch(M.concrete, boxGeo(0.6, 1, 160, 79.6, H, -480)); batch(M.concrete, boxGeo(160, 1, 0.6, 0, H, -559.4));
  // ramp: a wedge from z=-320 (y=0) to z=-400 (y=30), 17 m wide
  const L = Math.hypot(80, H), ang = Math.atan2(H, 80);
  const rampTop = new THREE.PlaneGeometry(17, L); { const uv = rampTop.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * L / 11.4); }
  rampTop.rotateX(-PI / 2); rampTop.rotateX(ang); rampTop.translate(0, H / 2 + 0.02, -360); batch(M.road, rampTop);
  // ramp body (rock) as two side wedges + bottom
  const wedge = new THREE.BufferGeometry();
  const v = new Float32Array([-8.5, 0, -320, 8.5, 0, -320, -8.5, 0, -400, 8.5, 0, -400, -8.5, H, -400, 8.5, H, -400]);
  wedge.setAttribute('position', new THREE.BufferAttribute(v, 3)); wedge.setIndex([0, 4, 2, 1, 3, 5, 0, 5, 4, 0, 1, 5, 0, 3, 1, 0, 2, 3]);
  wedge.computeVertexNormals(); const wm = new THREE.Mesh(wedge, M.rock); wm.position.y = 0; Render.scene.add(wm);
  // ramp side walls
  for (const sx of [-1, 1]) {
    const wall = new THREE.BoxGeometry(0.8, 1.2, L); wall.rotateX(ang); wall.translate(sx * 8.9, H / 2 + 0.7, -360); batch(M.concrete, wall);
    addSolid(sx * 8.9, -360, 0.5, 40, 40, 'fence');
  }
  // radio tower
  const tx = 0, tz = -500, base = H, th = 78;
  const legMat = M.metal;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const a = new THREE.Vector3(tx + sx * 5, base, tz + sz * 5), b = new THREE.Vector3(tx + sx * 1.1, base + th, tz + sz * 1.1);
    strut(a, b, 0.5, legMat); addCircle(a.x, a.z, 0.6, th, 'building');
  }
  for (let y = 8; y < th; y += 8) {
    const f = 1 - y / th, r = lerp(1.1, 5, f);
    for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) strut(new THREE.Vector3(tx + ax * r, base + y, tz + az * r), new THREE.Vector3(tx + bx * r, base + y, tz + bz * r), 0.25, legMat);
    if (y % 16 === 0) for (const [ax, az, bx, bz] of [[-1, -1, 1, 1], [1, -1, -1, 1]]) strut(new THREE.Vector3(tx + ax * r, base + y, tz + az * r), new THREE.Vector3(tx + bx * lerp(1.1, 5, 1 - (y + 8) / th), base + y + 8, tz + bz * lerp(1.1, 5, 1 - (y + 8) / th)), 0.18, legMat);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff2020, emissiveIntensity: 3 }));
  beacon.position.set(tx, base + th + 1, tz); Render.scene.add(beacon); World.towerBeacon = beacon;
  for (const [ox, oz] of [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) batch(M.white, boxGeo(0.6, 6, 1.6, tx + ox, base + th - 14, tz + oz));
  batch(M.concrete, boxGeo(14, 4.5, 9, 16, base, tz + 10)); addSolid(16, tz + 10, 7, 4.5, 4.5, 'building');
  signPlane(Assets.tex.signs.tower, 12, 1.5, 16, base + 3.2, tz + 5.45, 0, 1.0);
  batch(M.concrete, planeGeo(40, 30, 6, base + 0.03, tz + 6, 0, 8, 6));
  World.places.tower = { x: 4, z: tz + 16 };
  World.hill = { H };
}
function strut(a, b, t, mat) {
  const len = a.distanceTo(b); const g = new THREE.BoxGeometry(t, len, t);
  const mid = a.clone().add(b).multiplyScalar(0.5); const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  g.applyQuaternion(q); g.translate(mid.x, mid.y, mid.z); batch(mat, g, true);
}

function buildPier() {
  const x = 120, w = 26;
  // sloped entry from the promenade onto the deck
  const entry = new THREE.PlaneGeometry(w, 16); { const uv = entry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * 4); }
  entry.rotateX(-PI / 2); entry.rotateX(Math.atan2(0.5, 16)); entry.translate(x, 0.55, 336); batch(M.wood, entry);
  batch(M.wood, boxGeo(w, 0.6, 102, x, 0.2, 395, 0));
  for (let z = 346; z <= 446; z += 12) for (const sx of [-1, 1]) { batch(M.concrete, new THREE.CylinderGeometry(0.7, 0.8, 2.2, 10).translate(x + sx * (w / 2 - 1), -0.6, z)); }
  // railings
  for (const sx of [-1, 1]) { batch(M.metal, boxGeo(0.15, 1.1, 118, x + sx * (w / 2 - 0.3), 0.8, 387)); for (let z = 330; z <= 446; z += 6) batch(M.metal, boxGeo(0.15, 1.1, 0.15, x + sx * (w / 2 - 0.3), 0.8, z)); addSolid(x + sx * (w / 2 - 0.3), 387, 0.3, 60, 1.2, 'fence'); }
  // lamp posts along the pier
  for (let z = 356; z <= 436; z += 26) for (const sx of [-1, 1]) World.lamps.push({ x: x + sx * (w / 2 - 1.2), z, ry: sx > 0 ? PI / 2 : -PI / 2, pier: true });
  // lighthouse
  const lz = 446, ly = 0.8;
  batch(M.concrete, new THREE.CylinderGeometry(5.5, 6, 2.2, 24).translate(x, ly + 1.1, lz)); batch(M.rock, new THREE.CylinderGeometry(6.2, 6.6, 3, 24).translate(x, ly - 1.5, lz));
  const stripes = [[0, 8, M.white], [8, 4, M.red], [12, 7, M.white], [19, 3, M.red]];
  for (const [y0, hh, mat] of stripes) batch(mat, new THREE.CylinderGeometry(lerp(2.8, 2.1, (y0 + hh) / 22), lerp(2.8, 2.1, y0 / 22), hh, 24).translate(x, ly + 2.2 + y0 + hh / 2, lz));
  batch(M.dark, new THREE.CylinderGeometry(3.4, 3.4, 0.6, 24).translate(x, ly + 24.5, lz));
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 2.6, 16), new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffd070, emissiveIntensity: 0.3, transparent: true, opacity: 0.85 }));
  lantern.position.set(x, ly + 26.1, lz); Render.scene.add(lantern); World.lighthouseLantern = lantern;
  batch(M.dark, new THREE.ConeGeometry(2.4, 2.2, 16).translate(x, ly + 28.5, lz));
  const beam = new THREE.Mesh(new THREE.BoxGeometry(60, 0.9, 0.9), new THREE.MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.set(x + 30, ly + 26.1, lz); Render.scene.add(beam); World.lighthouseBeam = beam; World.lighthouse = { x, z: lz, y: ly + 26.1 };
  addCircle(x, lz, 5.8, 30, 'building');
  World.places.lighthouse = { x, z: 424 };
  World.places.pierStart = { x, z: 340 };
}

function buildBillboards() {
  const T = Assets.tex;
  const spots = [
    [-250, 160, PI / 2], [250, -160, -PI / 2], [160, -250, 0], [-160, 250, PI], [-250, -80, PI / 2], [250, 80, -PI / 2],
  ];
  World.billboardMats = [];
  spots.forEach(([x, z, ry], i) => {
    batch(M.metal, boxGeo(0.5, 10, 0.5, x, 0, z)); addCircle(x, z, 0.6, 10, 'prop');
    const g = new THREE.BoxGeometry(13, 6.5, 0.5); g.rotateY(ry); g.translate(x + Math.sin(ry) * 0.5, 12.5, z + Math.cos(ry) * 0.5);
    const mat = new THREE.MeshStandardMaterial({ map: T.billboards[i % T.billboards.length], emissiveMap: T.billboards[i % T.billboards.length], emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.5 });
    const back = Mat.std(0x2a2d33);
    const mesh = new THREE.Mesh(g, [back, back, back, back, mat, back]); mesh.castShadow = true; Render.scene.add(mesh);
    World.billboardMats.push(mat);
    addSolid(x + Math.sin(ry) * 0.5, z + Math.cos(ry) * 0.5, Math.abs(Math.sin(ry)) < 0.5 ? 6.5 : 0.5, Math.abs(Math.sin(ry)) < 0.5 ? 0.5 : 6.5, 16, 'building');
  });
  // welcome sign on the west entrance
  const T2 = Assets.tex.signs.calypso;
  for (const z of [-10, 10]) batch(M.metal, boxGeo(0.6, 8, 0.6, -344, 0, z));
  batch(M.green, boxGeo(0.6, 3, 24, -344, 8, 0)); signPlane(T2, 22, 2.75, -343.6, 9.5, 0, PI / 2, 0.7);
}

function buildBackdrop() {
  const rng = mulberry32(77);
  const mat = Mat.std(0x3e5a3a, { roughness: 1 });
  for (let i = 0; i < 16; i++) {
    const a = rng() * TAU, s = lerp(160, 320, rng());
    const r = 560 + s + rng() * 260; // far enough out that the foot never reaches the city
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > 330 || x > 400) continue; // keep the sea horizon open
    batch(mat, new THREE.SphereGeometry(1, 14, 10).scale(s, s * lerp(0.18, 0.3, rng()), s).translate(x, -12, z));
  }
}

function buildProps() {
  const rng = mulberry32(11);
  // street lamps (instanced) + light pools + bulbs
  instancedModel('lamp', World.lamps.map((l) => ({ x: l.x, z: l.z, ry: l.ry, s: 11, y: l.pier ? 0.8 : World.groundY(l.x, l.z) })), { cast: true });
  const pools = World.lamps.map((l) => { const ax = -Math.sin(l.ry), az = -Math.cos(l.ry); return { x: l.x + ax * 2.2, z: l.z + az * 2.2, y: (l.pier ? 0.8 : World.groundY(l.x, l.z)) + 0.25, s: 1 }; });
  const poolGeo = new THREE.PlaneGeometry(12, 12); poolGeo.rotateX(-PI / 2);
  const poolMesh = new THREE.InstancedMesh(poolGeo, M.pool, pools.length); const mtx = new THREE.Matrix4();
  pools.forEach((p, i) => { mtx.makeTranslation(p.x, p.y, p.z); poolMesh.setMatrixAt(i, mtx); }); poolMesh.renderOrder = 2; Render.scene.add(poolMesh);
  const bulbGeo = new THREE.BoxGeometry(0.9, 0.5, 0.9);
  const bulbs = new THREE.InstancedMesh(bulbGeo, M.lampBulb, pools.length);
  pools.forEach((p, i) => { mtx.makeTranslation(p.x, (p.y - 0.25) + 6.4, p.z); bulbs.setMatrixAt(i, mtx); }); Render.scene.add(bulbs);
  // stop signs at some intersections
  for (let i = 1; i < 8; i += 2) for (let k = 1; k < 8; k += 2) {
    const X = GRID.L[i], Z = GRID.L[k];
    placeModel('sign-stop', X + 6.6, Z - 6.6, 0, 2.4, { kind: 'prop' });
  }
  // trees
  for (let i = 0; i < 40; i++) { const a = rng() * TAU, r = lerp(360, 700, rng()); TREE_SPOTS.push({ x: Math.cos(a) * r - 100, z: Math.sin(a) * r - 200, s: lerp(6, 11, rng()), ry: rng() * PI }); }
  for (let x = -320; x <= 320; x += 16) { if (Math.abs(x - 120) > 18) TREE_SPOTS.push({ x, z: 337, s: lerp(4.5, 6, rng()), ry: rng() * PI }); }
  const big = TREE_SPOTS.filter((_, i) => i % 2 === 0), small = TREE_SPOTS.filter((_, i) => i % 2 === 1);
  instancedModel('tree-large', big.map((t) => ({ ...t, y: World.groundY(t.x, t.z) })), { cast: true });
  instancedModel('tree-small', small.map((t) => ({ ...t, y: World.groundY(t.x, t.z) })), { cast: true });
  for (const t of TREE_SPOTS) addCircle(t.x, t.z, 0.45 * t.s / 5, 6, 'prop');
  // hydrants / cones / barriers scattered
  for (let i = 0; i < 12; i++) { const X = pick(GRID.L), Z = pick(GRID.L); placeModel('cone', X + rand(-6, 6), Z + rand(10, 30), 0, 1.6, { collide: false }); }
}

function finalizeStatic() {
  for (const b of Batches.values()) {
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!geo) { console.warn('batch merge failed', b.mat.name); continue; }
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.cast; mesh.receiveShadow = true;
    Render.scene.add(mesh);
  }
  Batches.clear();
}

World.build = function () {
  initMaterials();
  buildGround(); buildRoads();
  const rng = mulberry32(2024);
  for (let ix = 0; ix < 8; ix++) for (let iz = 0; iz < 8; iz++) {
    const [cx, cz] = blockCenter(ix, iz); const t = blockType(ix, iz);
    if (t === 'commercial') buildCommercial(cx, cz, rng);
    else if (t === 'residential') buildResidential(cx, cz, rng);
    else if (t === 'downtown') buildDowntown(cx, cz, rng);
    else if (t === 'industrial') buildIndustrial(cx, cz, rng);
  }
  buildGarage(); buildPolice(); buildHospital(); buildGas(); buildPark(); buildPlaza(); buildMarina(); buildImpound(); buildDocks();
  buildHill(); buildPier(); buildBillboards(); buildBackdrop(); buildProps();
  finalizeStatic();
  buildMinimap();
};
