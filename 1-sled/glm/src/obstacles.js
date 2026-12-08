// Everything that stands on the slope: trees, rocks, snowmen, ramps, skiers, flags.
// Each obstacle gets a plain data record used by the physics (type, x, z, radius).
import * as THREE from 'three';
import { groundHeight, mulberry32 } from './terrain.js';
import { mergeGeometries } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/utils/BufferGeometryUtils.js';

export const TYPES = { TREE: 0, ROCK: 1, SNOWMAN: 2, RAMP: 3, SKIER: 4, FLAG: 5 };

const mats = {
  needle: new THREE.MeshStandardMaterial({ color: 0x1e5a30, roughness: 0.9, flatShading: true }),
  needleSnow: new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.85, flatShading: true }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x5b3a22, roughness: 0.95 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x7d818c, roughness: 0.95, flatShading: true }),
  snow: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
  coal: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 }),
  carrot: new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.7 }),
  wood: new THREE.MeshStandardMaterial({ color: 0xa9733f, roughness: 0.85 }),
  rampSnow: new THREE.MeshStandardMaterial({ color: 0xf6f9ff, roughness: 0.85, flatShading: true }),
  stripe: new THREE.MeshStandardMaterial({ color: 0xff3b3b, roughness: 0.6 }),
  pole: new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6 }),
  flagA: new THREE.MeshStandardMaterial({ color: 0xff3b3b, roughness: 0.7, side: THREE.DoubleSide }),
  flagB: new THREE.MeshStandardMaterial({ color: 0x2f7dff, roughness: 0.7, side: THREE.DoubleSide }),
};

// Fir: trunk + three stacked cones + snow caps on each tier. Merged into one geometry for instancing.
function buildTreeGeometry() {
  const parts = [];
  const push = (geo, mat, y, s = 1) => { parts.push({ geo, mat, y, s }); };
  push(new THREE.CylinderGeometry(0.16, 0.26, 1.1, 7), mats.trunk, 0.55);
  const tiers = [[1.7, 1.9, 1.15], [1.35, 1.6, 2.2], [0.98, 1.4, 3.2]];
  for (const [r, h, y] of tiers) push(new THREE.ConeGeometry(r, h, 9), mats.needle, y);
  for (const [r, h, y] of tiers) push(new THREE.ConeGeometry(r * 0.72, h * 0.55, 9), mats.needleSnow, y + h * 0.28);
  return mergeParts(parts);
}

function buildRockGeometry() {
  const parts = [{ geo: new THREE.DodecahedronGeometry(0.75, 0), mat: mats.rock, y: 0.35, s: 1 }];
  parts.push({ geo: new THREE.DodecahedronGeometry(0.45, 0), mat: mats.rock, y: 0.3, s: 1, x: 0.7, z: 0.2 });
  return mergeParts(parts);
}

function buildSnowmanGeometry() {
  const parts = [];
  const r = [0.62, 0.48, 0.36];
  let y = 0;
  for (let i = 0; i < 3; i++) {
    parts.push({ geo: new THREE.SphereGeometry(r[i], 18, 14), mat: mats.snow, y: y + r[i] * 0.92 });
    y += r[i] * 1.5;
  }
  const headY = r[0] * 0.92 + r[1] * 1.5 + r[2] * 0.92;
  parts.push({ geo: new THREE.SphereGeometry(0.05, 6, 6), mat: mats.coal, y: headY + 0.06, x: -0.12, z: 0.3 });
  parts.push({ geo: new THREE.SphereGeometry(0.05, 6, 6), mat: mats.coal, y: headY + 0.06, x: 0.12, z: 0.3 });
  parts.push({ geo: new THREE.ConeGeometry(0.06, 0.35, 6), mat: mats.carrot, y: headY - 0.04, z: 0.45, s: 1, rx: Math.PI / 2 });
  parts.push({ geo: new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5), mat: mats.wood, y: r[0] * 0.92 + r[1] * 0.6, z: -0.05, s: 1, rz: Math.PI / 2.4 });
  return mergeParts(parts);
}

function mergeParts(parts) {
  // Merge transformed parts into one geometry with one group per material.
  // Every part is converted to non-indexed first so the concatenation is a plain vertex copy.
  const byMat = new Map();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    e.set(p.rx || 0, p.ry || 0, p.rz || 0);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(p.x || 0, p.y || 0, p.z || 0), q, new THREE.Vector3(p.s || 1, p.s || 1, p.s || 1));
    g.applyMatrix4(m);
    if (!byMat.has(p.mat)) byMat.set(p.mat, []);
    byMat.get(p.mat).push(g);
  }
  const geos = [], materials = [];
  for (const [mat, list] of byMat) {
    geos.push(mergeGeometries(list, false));
    materials.push(mat);
    for (const g of list) g.dispose();
  }
  const out = mergeGeometries(geos, true);
  out.userData.materials = materials;
  return out;
}

export function createWorld(scene, length) {
  const rnd = mulberry32(7);
  const obstacles = []; // data records for physics
  const dynamic = [];    // objects that need per-frame update (skiers, hit things)

  // ---- Trees: instanced, along the edges and in clusters inside the run.
  const treeGeo = buildTreeGeometry();
  const TREE_MAX = 2600;
  const treeMesh = new THREE.InstancedMesh(treeGeo, treeGeo.userData.materials, TREE_MAX);
  treeMesh.castShadow = true; treeMesh.receiveShadow = true;
  let ti = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const placeTree = (x, z, s) => {
    if (ti >= TREE_MAX) return;
    q.setFromAxisAngle(v.set(0, 1, 0), rnd() * Math.PI * 2);
    m4.compose(new THREE.Vector3(x, groundHeight(x, z) - 0.1, z), q, sc.set(s, s * (0.9 + rnd() * 0.25), s));
    treeMesh.setMatrixAt(ti++, m4);
    obstacles.push({ type: TYPES.TREE, x, z, r: 0.55 * s + 0.25, solid: true, live: true });
  };
  for (let z = 20; z > -length; z -= 6) {
    // dense forest outside the run, both sides
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const x = side * (23 + Math.pow(rnd(), 1.6) * 70);
        placeTree(x, z + (rnd() - 0.5) * 8, 0.9 + rnd() * 0.9);
      }
    }
    // shoulder trees right at the edge of the groomed run: riding out of the track is a bad idea
    for (const side of [-1, 1]) {
      if (rnd() < 0.45) placeTree(side * (17.5 + rnd() * 3.5), z + (rnd() - 0.5) * 5, 0.85 + rnd() * 0.5);
    }
  }
  // true when (x, z) is at least `r` away from every obstacle already placed inside the run,
  // and outside the landing zone of every kicker (the corridor downhill of its lip).
  const clearOf = (x, z, r) => {
    for (const o of obstacles) {
      if (Math.abs(o.x) > 17) continue;
      const dx = o.x - x, dz = o.z - z;
      if (o.type === TYPES.RAMP) {
        // landing corridor: from the lip to 34 m downhill (more negative z), 3.5 m either side,
        // plus a short clear approach uphill so the kicker can be lined up
        if (Math.abs(dx) < 3.5 + r && dz > -RAMP.d / 2 - 8 && dz < 34 + r) return false;
      }
      if (dx * dx + dz * dz < (r + o.r) * (r + o.r)) return false;
    }
    return true;
  };

  // ---- Ramps: a wedge with a striped lip; going over it launches the tube. Instanced.
  // Placed first so everything else can keep its approach and landing clear.
  const rampGeo = buildRampGeometry();
  const RAMPS = 26;
  const rampMesh = new THREE.InstancedMesh(rampGeo, rampGeo.userData.materials, RAMPS);
  rampMesh.castShadow = true; rampMesh.receiveShadow = true;
  for (let i = 0; i < RAMPS; i++) {
    let x = 0;
    const z = -110 - i * ((length - 160) / RAMPS) - rnd() * 12;
    for (let tries = 0; tries < 12; tries++) {
      x = (rnd() * 2 - 1) * 11;
      if (clearOf(x, z, 6)) break;
    }
    m4.compose(new THREE.Vector3(x, groundHeight(x, z), z), new THREE.Quaternion(), sc.set(1, 1, 1));
    rampMesh.setMatrixAt(i, m4);
    obstacles.push({ type: TYPES.RAMP, x, z, r: 2.6, w: RAMP.w, d: RAMP.d, solid: false, live: true, instance: i });
  }
  scene.add(rampMesh);

  // ---- Rocks
  const rockGeo = buildRockGeometry();
  const rockCount = 90;
  const rockMesh = new THREE.InstancedMesh(rockGeo, [mats.rock], rockCount);
  rockMesh.castShadow = true; rockMesh.receiveShadow = true;
  for (let i = 0; i < rockCount; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 12; tries++) {
      z = -60 - rnd() * (length - 80); x = (rnd() * 2 - 1) * 17;
      if (clearOf(x, z, 3.2)) break;
    }
    const s = 0.7 + rnd() * 0.9;
    q.setFromAxisAngle(v.set(0, 1, 0), rnd() * Math.PI * 2);
    m4.compose(new THREE.Vector3(x, groundHeight(x, z) - 0.15, z), q, sc.set(s, s * (0.7 + rnd() * 0.4), s));
    rockMesh.setMatrixAt(i, m4);
    obstacles.push({ type: TYPES.ROCK, x, z, r: 0.6 * s, solid: true, live: true });
  }
  scene.add(rockMesh);

  // ---- Snowmen: instanced; a hit one is hidden by scaling its instance to zero.
  const snowmanProto = buildSnowmanGeometry();
  const SNOWMEN = 40;
  const snowmanMesh = new THREE.InstancedMesh(snowmanProto, snowmanProto.userData.materials, SNOWMEN);
  snowmanMesh.castShadow = true;
  const mZero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SNOWMEN; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 12; tries++) {
      z = -90 - rnd() * (length - 100); x = (rnd() * 2 - 1) * 12;
      if (clearOf(x, z, 4.5)) break;
    }
    const rot = rnd() * Math.PI * 2;
    q.setFromAxisAngle(v.set(0, 1, 0), rot);
    m4.compose(new THREE.Vector3(x, groundHeight(x, z), z), q, sc.set(1, 1, 1));
    snowmanMesh.setMatrixAt(i, m4);
    obstacles.push({ type: TYPES.SNOWMAN, x, z, r: 0.7, solid: true, live: true, instance: i, mesh: snowmanMesh, rot });
  }
  scene.add(snowmanMesh);

  // ---- Trees inside the run, placed last so they keep clear of ramps, snowmen and rocks.
  // Density thins with distance so the player has room but never a free lane.
  for (let z = -40; z > -length; z -= 6) {
    const d = -z;
    const density = d < 60 ? 0.22 : d < 200 ? 0.42 : d < 500 ? 0.6 : 0.72;
    if (rnd() < density) {
      let x = 0;
      for (let tries = 0; tries < 8; tries++) {
        x = (rnd() * 2 - 1) * 15;
        if (clearOf(x, z + (rnd() - 0.5) * 5, 3.4)) break;
      }
      placeTree(x, z + (rnd() - 0.5) * 5, 0.8 + rnd() * 0.5);
    }
  }
  treeMesh.count = ti;
  scene.add(treeMesh);

  // ---- Skiers: simple figures carving across the slope; they swerve, and knock you off your tube.
  const skierProto = buildSkierGeometry();
  for (let i = 0; i < 22; i++) {
    const z = -80 - i * ((length - 120) / 22) - rnd() * 10;
    let x = (rnd() * 2 - 1) * 12;
    // start clear of the kickers' landing zones; from there they carve wherever they like
    for (let tries = 0; tries < 10 && !clearOf(x, z, 2); tries++) x = (rnd() * 2 - 1) * 12;
    const mesh = new THREE.Mesh(skierProto, skierProto.userData.materials);
    mesh.castShadow = true;
    scene.add(mesh);
    const rec = { type: TYPES.SKIER, x, z, x0: x, z0: z, r: 0.75, solid: true, live: true, mesh, vx: (rnd() < 0.5 ? -1 : 1) * (2.2 + rnd() * 2.5), vz: -(5 + rnd() * 4), phase: rnd() * 6.28, fall: 0 };
    obstacles.push(rec); dynamic.push(rec);
  }

  // ---- Slalom flags (gates): two poles per gate, instanced.
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6);
  const flagGeo = new THREE.PlaneGeometry(0.55, 0.4);
  const GATES = 24;
  const poleMesh = new THREE.InstancedMesh(poleGeo, mats.pole, GATES * 2);
  const flagMeshA = new THREE.InstancedMesh(flagGeo, mats.flagA, GATES);
  const flagMeshB = new THREE.InstancedMesh(flagGeo, mats.flagB, GATES);
  const gatePairs = [];
  for (let i = 0; i < GATES; i++) {
    let x = (rnd() * 2 - 1) * 9;
    const gap = 3.2 + rnd() * 1.6;
    const gateClear = (gx, gz) => clearOf(gx - gap, gz, 1.5) && clearOf(gx + gap, gz, 1.5) && clearOf(gx, gz, 6);
    // slide the gate downhill until both poles stand clear of everything else; if a ramp's landing
    // zone runs the whole way down, step sideways instead
    let z = -70 - i * ((length - 110) / GATES);
    for (let tries = 0; tries < 14 && !gateClear(x, z); tries++) z -= 2.5;
    for (let tries = 0; tries < 8 && !gateClear(x, z); tries++) { x = (rnd() * 2 - 1) * 9; z -= 2.5; }
    for (; z > -length + 20 && !gateClear(x, z); ) z -= 2.5;
    for (const side of [-1, 1]) {
      const px = x + side * gap;
      m4.compose(new THREE.Vector3(px, groundHeight(px, z) + 0.8, z), new THREE.Quaternion(), sc.set(1, 1, 1));
      poleMesh.setMatrixAt(i * 2 + (side < 0 ? 0 : 1), m4);
      const fm = side < 0 ? flagMeshA : flagMeshB;
      m4.compose(new THREE.Vector3(px + 0.3, groundHeight(px, z) + 1.3, z), new THREE.Quaternion(), sc.set(1, 1, 1));
      fm.setMatrixAt(i, m4);
      obstacles.push({ type: TYPES.FLAG, x: px, z, r: 0.1, solid: true, live: true });
    }
    gatePairs.push({ x, z, gap, passed: false });
  }
  scene.add(poleMesh); scene.add(flagMeshA); scene.add(flagMeshB);

  return { obstacles, dynamic, gatePairs, treeMesh, snowmanMesh, rampMesh, mZero };
}

export const RAMP = { w: 3.2, d: 4.6, h: 1.5 };
// Height of the kicker's surface above the snow at u = 0 (back edge) .. 1 (lip).
export function rampHeightAt(u) { return RAMP.h * Math.pow(Math.max(0, Math.min(1, u)), 1.7); }

function buildRampGeometry() {
  // Kicker: a curved snow wedge with red side boards and a lip, so it reads against the slope.
  const { w, d, h } = RAMP;
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  for (let i = 1; i <= 10; i++) { const u = i / 10; shape.lineTo(-d / 2 + u * d, rampHeightAt(u)); }
  shape.lineTo(d / 2, 0); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  // Extrude goes along +z; rotate so the width is along x and the lip faces downhill (−z).
  geo.rotateY(Math.PI / 2);
  geo.translate(-w / 2, 0, 0);
  geo.computeVertexNormals();
  const parts = [{ geo, mat: mats.rampSnow, y: 0 }];
  // side boards follow the wedge outline
  for (const sx of [-1, 1]) {
    const side = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
    side.rotateY(Math.PI / 2);
    side.translate(-0.04, 0.02, 0);
    parts.push({ geo: side, mat: mats.stripe, x: sx * (w / 2 + 0.04) });
  }
  const lip = new THREE.BoxGeometry(w + 0.2, 0.16, 0.32);
  parts.push({ geo: lip, mat: mats.stripe, y: h - 0.04, z: -d / 2 + 0.1 });
  return mergeParts(parts);
}

function buildSkierGeometry() {
  const parts = [];
  const jacket = new THREE.MeshStandardMaterial({ color: 0xff4f9a, roughness: 0.7 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xf3c9a6, roughness: 0.7 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0xffd11a, roughness: 0.5 });
  const ski = new THREE.MeshStandardMaterial({ color: 0x30c5ff, roughness: 0.5 });
  parts.push({ geo: new THREE.CapsuleGeometry(0.22, 0.42, 6, 10), mat: jacket, y: 1.0 });
  parts.push({ geo: new THREE.CapsuleGeometry(0.2, 0.3, 6, 10), mat: pants, y: 0.55 });
  parts.push({ geo: new THREE.SphereGeometry(0.2, 14, 12), mat: skin, y: 1.48 });
  parts.push({ geo: new THREE.SphereGeometry(0.22, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat: helmet, y: 1.5 });
  parts.push({ geo: new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), mat: jacket, y: 1.0, x: -0.3, rz: 1.1 });
  parts.push({ geo: new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), mat: jacket, y: 1.0, x: 0.3, rz: -1.1 });
  parts.push({ geo: new THREE.BoxGeometry(0.1, 0.04, 1.9), mat: ski, y: 0.02, x: -0.14 });
  parts.push({ geo: new THREE.BoxGeometry(0.1, 0.04, 1.9), mat: ski, y: 0.02, x: 0.14 });
  return mergeParts(parts);
}

export function updateDynamic(dynamic, dt, t) {
  for (const s of dynamic) {
    if (s.fall > 0) {
      // knocked over: tumble forward, slide a little, then lie still
      s.fall += dt;
      const k = Math.min(1, s.fall * 3);
      s.mesh.rotation.x = k * 1.5;
      s.mesh.position.y = groundHeight(s.x, s.z) + (1 - k) * 0.4;
      if (s.fall < 0.5) { s.x += s.vx * dt * 0.5; s.z += s.vz * dt * 0.5; }
      continue;
    }
    if (!s.live) continue;
    s.phase += dt * 3;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    if (Math.abs(s.x) > 14) s.vx = -Math.sign(s.x) * Math.abs(s.vx);
    s.mesh.position.set(s.x, groundHeight(s.x, s.z), s.z);
    const heading = Math.atan2(s.vx, -s.vz);
    s.mesh.rotation.y = heading;
    s.mesh.rotation.z = Math.sin(s.phase) * 0.18;
  }
}

// Put everything back after a crash: popped snowmen, knocked skiers, passed gates, hit flags.
export function resetWorld(world) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
  for (const o of world.obstacles) {
    if (o.hit) o.hit = false;
    if (o.type === TYPES.SNOWMAN && !o.live) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot || 0);
      m4.compose(new THREE.Vector3(o.x, groundHeight(o.x, o.z), o.z), q, sc);
      world.snowmanMesh.setMatrixAt(o.instance, m4);
      world.snowmanMesh.instanceMatrix.needsUpdate = true;
    }
    o.live = true;
  }
  for (const s of world.dynamic) {
    s.x = s.x0; s.z = s.z0; s.fall = 0; s.live = true;
    s.mesh.rotation.set(0, 0, 0);
    s.mesh.position.set(s.x, groundHeight(s.x, s.z), s.z);
  }
  for (const g of world.gatePairs) g.passed = false;
}

