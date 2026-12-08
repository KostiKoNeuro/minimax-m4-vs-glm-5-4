// The hero on his tube. Every part is a separate mesh so that in a crash the same meshes
// become free rigid bodies (the ragdoll). Poses are set from named joint angles.
import * as THREE from 'three';

const mat = {
  tube: new THREE.MeshStandardMaterial({ color: 0xd1262c, roughness: 0.5, metalness: 0.05 }),
  tubeDark: new THREE.MeshStandardMaterial({ color: 0x7d161a, roughness: 0.6 }),
  jacket: new THREE.MeshStandardMaterial({ color: 0x1f6fd1, roughness: 0.75 }),
  jacketStripe: new THREE.MeshStandardMaterial({ color: 0xffd84a, roughness: 0.7 }),
  pants: new THREE.MeshStandardMaterial({ color: 0x27314a, roughness: 0.85 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xf3c9a6, roughness: 0.7 }),
  cap: new THREE.MeshStandardMaterial({ color: 0xffb300, roughness: 0.8 }),
  capPompom: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
  mitten: new THREE.MeshStandardMaterial({ color: 0xff3b3b, roughness: 0.8 }),
  boot: new THREE.MeshStandardMaterial({ color: 0x2b1d12, roughness: 0.8 }),
  eye: new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.3 }),
};

function mesh(geo, m, parent, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
}

export function buildRider() {
  const root = new THREE.Group();
  // Tube: torus + a flat bottom disc with a darker inside.
  const tube = new THREE.Group();
  const torus = mesh(new THREE.TorusGeometry(0.78, 0.3, 20, 48), mat.tube, tube);
  torus.rotation.x = Math.PI / 2;
  torus.position.y = 0.3;
  const bottom = mesh(new THREE.CylinderGeometry(0.78, 0.7, 0.12, 32), mat.tubeDark, tube, 0, 0.12, 0);
  // 6 small handles around the rim
  const handleGeo = new THREE.TorusGeometry(0.08, 0.03, 6, 10, Math.PI);
  for (let i = 0; i < 6; i++) {
    const h = mesh(handleGeo, mat.tubeDark, tube, Math.cos(i / 6 * Math.PI * 2) * 0.8, 0.5, Math.sin(i / 6 * Math.PI * 2) * 0.8);
    h.rotation.y = -i / 6 * Math.PI * 2;
  }
  root.add(tube);

  // Body parts: pivots at the joints.
  const body = new THREE.Group(); body.position.y = 0.4; root.add(body);  // hips
  const torsoPivot = new THREE.Group(); body.add(torsoPivot);
  const torso = mesh(new THREE.CapsuleGeometry(0.3, 0.42, 6, 16), mat.jacket, torsoPivot, 0, 0.42, 0);
  const stripe = mesh(new THREE.CylinderGeometry(0.305, 0.305, 0.09, 16), mat.jacketStripe, torsoPivot, 0, 0.45, 0);
  const neck = new THREE.Group(); neck.position.set(0, 0.78, 0); torsoPivot.add(neck);
  const headPivot = new THREE.Group(); neck.add(headPivot);
  const head = mesh(new THREE.SphereGeometry(0.25, 20, 16), mat.skin, headPivot, 0, 0.22, 0);
  const cap = mesh(new THREE.SphereGeometry(0.265, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.cap, headPivot, 0, 0.25, 0);
  const brim = mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 20), mat.cap, headPivot, 0, 0.26, 0); brim.rotation.x = Math.PI / 2;
  const pompom = mesh(new THREE.SphereGeometry(0.08, 10, 8), mat.capPompom, headPivot, 0, 0.5, 0);
  // face: eyes and a grin, on the front (+z is downhill for the rider once we rotate the root)
  mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.eye, headPivot, -0.08, 0.25, 0.23);
  mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.eye, headPivot, 0.08, 0.25, 0.23);
  const grin = mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI), mat.eye, headPivot, 0, 0.16, 0.24); grin.rotation.z = Math.PI;

  // Arms
  const arms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 0.32, 0.68, 0); torsoPivot.add(shoulder);
    mesh(new THREE.CapsuleGeometry(0.085, 0.42, 4, 10), mat.jacket, shoulder, 0, -0.24, 0);
    const hand = mesh(new THREE.SphereGeometry(0.1, 10, 8), mat.mitten, shoulder, 0, -0.5, 0);
    arms.push({ shoulder, hand, side });
  }
  // Legs
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.17, 0, 0); body.add(hip);
    mesh(new THREE.CapsuleGeometry(0.1, 0.5, 4, 10), mat.pants, hip, 0, -0.25, 0);
    const knee = new THREE.Group(); knee.position.set(0, -0.5, 0); hip.add(knee);
    mesh(new THREE.CapsuleGeometry(0.09, 0.42, 4, 10), mat.pants, knee, 0, -0.22, 0);
    mesh(new THREE.BoxGeometry(0.18, 0.16, 0.34), mat.boot, knee, 0, -0.48, 0.08);
    legs.push({ hip, knee, side });
  }

  const parts = { root, tube, body, torsoPivot, neck, headPivot, arms, legs, torso, head, cap, stripe };

  // Pose from parameters: lean (x tilt), crouch (0..1), steer (-1..1), air (0..1), wave (anim)
  function pose(p) {
    const crouch = p.crouch || 0, steer = p.steer || 0, air = p.air || 0, t = p.t || 0;
    torsoPivot.rotation.x = -0.35 + crouch * 0.5 + (p.lean || 0);
    torsoPivot.rotation.z = -steer * 0.35;
    torsoPivot.rotation.y = -steer * 0.25;
    headPivot.rotation.z = steer * 0.25;
    headPivot.rotation.x = -0.1 + crouch * 0.3;
    for (const a of arms) {
      // arms hold the tube handles; in the air they go up; when braking they drag in the snow
      const airLift = air * 2.4;
      a.shoulder.rotation.z = a.side * (0.95 + airLift * 0.9) ;
      a.shoulder.rotation.x = -0.9 - airLift + (p.brake ? 0.6 : 0) + Math.sin(t * 9 + a.side) * 0.06;
    }
    for (const l of legs) {
      l.hip.rotation.x = -1.35 + crouch * 0.55 - air * 0.3;
      l.knee.rotation.x = 0.9 - crouch * 0.4 + air * 0.4;
      l.hip.rotation.z = l.side * (0.18 + steer * 0.2);
    }
    body.position.y = 0.4 - crouch * 0.08;
    body.rotation.x = -0.1 + (p.pitch || 0);
    body.rotation.z = -steer * 0.18;
  }
  pose({});

  return { parts, pose };
}

// Ragdoll rendering: a jointed doll driven by the Verlet particles in physics.js.
// Limbs are capsules stretched between two joints; torso and head are meshes at their joints.
export function buildRagdoll(scene, jointIndex) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  const g = new THREE.Group(); root.add(g);
  // a capsule of unit length along +Y, scaled to the distance between two joints
  const limbGeo = new THREE.CapsuleGeometry(1, 1, 4, 10);
  const mk = (a, b, radius, m) => {
    const mesh = new THREE.Mesh(limbGeo, m);
    mesh.castShadow = true;
    mesh.userData = { a: jointIndex[a], b: jointIndex[b], radius };
    g.add(mesh);
    return mesh;
  };
  const limbs = [
    mk('neck', 'chest', 0.17, mat.jacket), mk('chest', 'hips', 0.2, mat.jacket),   // torso in two segments
    mk('head', 'neck', 0.11, mat.skin),
    mk('neck', 'elbowL', 0.085, mat.jacket), mk('elbowL', 'handL', 0.075, mat.jacket),
    mk('neck', 'elbowR', 0.085, mat.jacket), mk('elbowR', 'handR', 0.075, mat.jacket),
    mk('hips', 'kneeL', 0.1, mat.pants), mk('kneeL', 'footL', 0.09, mat.pants),
    mk('hips', 'kneeR', 0.1, mat.pants), mk('kneeR', 'footR', 0.09, mat.pants),
  ];
  const hands = ['handL', 'handR'].map((n) => { const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mat.mitten); h.castShadow = true; h.userData = { j: jointIndex[n] }; g.add(h); return h; });
  const boots = ['footL', 'footR'].map((n) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.34), mat.boot); b.castShadow = true; b.userData = { j: jointIndex[n] }; g.add(b); return b; });
  const head = new THREE.Group();
  const headMesh = mesh(new THREE.SphereGeometry(0.25, 20, 16), mat.skin, head);
  const cap = mesh(new THREE.SphereGeometry(0.265, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat.cap, head, 0, 0.03);
  const brim = mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 20), mat.cap, head, 0, 0.04); brim.rotation.x = Math.PI / 2;
  const pom = mesh(new THREE.SphereGeometry(0.08, 10, 8), mat.capPompom, head, 0, 0.3);
  mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.eye, head, -0.08, 0.0, 0.23);
  mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.eye, head, 0.08, 0.0, 0.23);
  g.add(head);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.09, 16), mat.jacketStripe); stripe.castShadow = true; g.add(stripe);
  // the tube as a free body
  const tube = new THREE.Group();
  const torus = mesh(new THREE.TorusGeometry(0.78, 0.3, 20, 48), mat.tube, tube);
  torus.rotation.x = Math.PI / 2;
  const bottom = mesh(new THREE.CylinderGeometry(0.78, 0.7, 0.12, 32), mat.tubeDark, tube, 0, -0.18, 0);
  g.add(tube);

  const va = new THREE.Vector3(), vb = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mid = new THREE.Vector3(), dir = new THREE.Vector3();
  function placeLimb(mesh, p) {
    const a = mesh.userData.a, b = mesh.userData.b;
    va.set(p[a * 3], p[a * 3 + 1], p[a * 3 + 2]); vb.set(p[b * 3], p[b * 3 + 1], p[b * 3 + 2]);
    mid.addVectors(va, vb).multiplyScalar(0.5);
    dir.subVectors(vb, va);
    const len = dir.length();
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(up, dir.normalize());
    mesh.scale.set(mesh.userData.radius, Math.max(0.05, len - mesh.userData.radius * 1.2), mesh.userData.radius);
  }
  function placeAt(mesh, p, j) { mesh.position.set(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]); }

  function update(rag) {
    const p = rag.p;
    for (const l of limbs) placeLimb(l, p);
    for (const h of hands) placeAt(h, p, h.userData.j);
    for (const b of boots) placeAt(b, p, b.userData.j);
    // boots point along the shin
    for (const b of boots) {
      const j = b.userData.j, knee = jointIndex[j === jointIndex.footL ? 'kneeL' : 'kneeR'];
      va.set(p[knee * 3], p[knee * 3 + 1], p[knee * 3 + 2]); vb.set(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
      dir.subVectors(vb, va).normalize();
      b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    }
    // head: oriented from neck to head
    const nh = jointIndex.head, nn = jointIndex.neck;
    va.set(p[nn * 3], p[nn * 3 + 1], p[nn * 3 + 2]); vb.set(p[nh * 3], p[nh * 3 + 1], p[nh * 3 + 2]);
    head.position.copy(vb);
    dir.subVectors(vb, va).normalize();
    head.quaternion.setFromUnitVectors(up, dir);
    // torso stripe between chest and hips
    const nc = jointIndex.chest, hi = jointIndex.hips;
    va.set(p[nc * 3], p[nc * 3 + 1], p[nc * 3 + 2]); vb.set(p[hi * 3], p[hi * 3 + 1], p[hi * 3 + 2]);
    mid.addVectors(va, vb).multiplyScalar(0.55); stripe.position.copy(mid);
    dir.subVectors(vb, va).normalize(); stripe.quaternion.setFromUnitVectors(up, dir);
    // tube
    tube.position.set(rag.tube.pos[0], rag.tube.pos[1], rag.tube.pos[2]);
    tube.quaternion.set(rag.tube.q.x, rag.tube.q.y, rag.tube.q.z, rag.tube.q.w);
  }
  return { root, update };
}
export { mat as riderMaterials };
