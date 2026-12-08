// ---------------------------------------------------------------------------
// Assets: embedded Kenney models + procedural textures
// ---------------------------------------------------------------------------
const Assets = { models: {}, sharedTex: {}, ready: false };

const KIT_OF = {}; // model name -> kit (for shared colormap)
for (const name of Object.keys(window.GAME_ASSETS.glb)) {
  KIT_OF[name] = name.startsWith('char-') ? 'mini-characters' : name.startsWith('house-') || name === 'tree-large' || name === 'tree-small' || name === 'fence' || name === 'planter' || name === 'driveway' ? 'city-kit-suburban'
    : ['lamp', 'lamp-double', 'lamp-curved', 'sign-stop', 'sign-street', 'barrier', 'cone', 'dumpster', 'pole', 'sign-empty'].includes(name) ? 'city-kit-roads' : 'city-kit-commercial';
}

function b64ToBuffer(b64) { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; }

Assets.load = async function (onProgress) {
  const manager = new THREE.LoadingManager();
  const texByKit = {};
  for (const k in GAME_ASSETS.tex) texByKit['colormap-' + k + '.png'] = GAME_ASSETS.tex[k];
  manager.setURLModifier((url) => { for (const k in texByKit) if (url.endsWith(k)) return texByKit[k]; return url; });
  const loader = new GLTFLoader(manager);
  const names = Object.keys(GAME_ASSETS.glb);
  let done = 0;
  await Promise.all(names.map((name) => new Promise((resolve) => {
    loader.parse(b64ToBuffer(GAME_ASSETS.glb[name].split(',')[1]), '', (gltf) => {
      const kit = KIT_OF[name];
      const scene = gltf.scene;
      scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          o.material.roughness = 0.78; o.material.metalness = 0.05;
          if (o.material.map) {
            // share one texture per kit
            if (!Assets.sharedTex[kit]) { Assets.sharedTex[kit] = o.material.map; }
            else { o.material.map.dispose(); o.material.map = Assets.sharedTex[kit]; }
            o.material.map.colorSpace = THREE.SRGBColorSpace;
          }
        }
      });
      const bbox = new THREE.Box3().setFromObject(scene);
      const wheels = {};
      const byName = {};
      scene.traverse((o) => { if (o.name) byName[o.name] = o; });
      for (const n in byName) if (n.startsWith('wheel')) wheels[n] = byName[n];
      Assets.models[name] = { scene, animations: gltf.animations || [], bbox, wheels, byName, size: bbox.getSize(new THREE.Vector3()) };
      done++; onProgress?.(done / names.length, name);
      resolve();
    }, (e) => { console.error('GLB parse failed', name, e); done++; resolve(); });
  })));
  // shared textures
  Assets.tex = await buildTextures(onProgress ? (p) => onProgress(1 + p * 0.001) : null);
  Assets.ready = true;
};

// ---------------------------------------------------------------------------
// Procedural textures
// ---------------------------------------------------------------------------
function makeSignTexture(text, bg, fg, opts = {}) {
  return canvasTexture(opts.w || 512, opts.h || 128, (ctx, w, h) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    if (opts.border) { ctx.strokeStyle = opts.border; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12); }
    ctx.fillStyle = fg; ctx.font = `${opts.weight || 800} ${opts.size || Math.floor(h * 0.55)}px ${opts.font || "'Barlow Condensed', 'Arial Narrow', Impact, sans-serif"}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
  }, { wrap: THREE.ClampToEdgeWrapping, aniso: 8 });
}

function makeFacade(seed, base, lit, floors = 16, cols = 6) {
  const rng = mulberry32(seed);
  const w = 512, h = 1024;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
  noiseFill(ctx, w, h, base, 14, 4, seed);
  const e = document.createElement('canvas'); e.width = w; e.height = h; const ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, w, h);
  const mx = 40, my = 36; const cw = (w - mx * 2) / cols, ch = (h - my * 2) / floors;
  for (let f = 0; f < floors; f++) {
    // floor slab line
    ctx.fillStyle = `rgba(0,0,0,0.18)`; ctx.fillRect(0, my + f * ch + ch - 4, w, 3);
    for (let k = 0; k < cols; k++) {
      const x = mx + k * cw + cw * 0.18, y = my + f * ch + ch * 0.2, ww = cw * 0.64, hh = ch * 0.56;
      const glass = ctx.createLinearGradient(0, y, 0, y + hh);
      glass.addColorStop(0, '#6f8fb0'); glass.addColorStop(1, '#2a3b52');
      ctx.fillStyle = glass; ctx.fillRect(x, y, ww, hh);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x, y, ww, 3);
      if (rng() < 0.55) { ectx.fillStyle = rng() < 0.5 ? lit : '#ffd9a0'; ectx.fillRect(x, y, ww, hh); }
    }
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const em = new THREE.CanvasTexture(e); em.colorSpace = THREE.SRGBColorSpace;
  return { map, em };
}

async function buildTextures() {
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  const T = {};
  T.asphalt = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [46, 48, 54], 16, 2, 3); ctx.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 60; i++) ctx.fillRect(rand(0, w), rand(0, h), 2, 2); }, { aniso: 8 });
  T.road = canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, [46, 48, 54], 16, 2, 3);
    const px = w / 11.4; // 1 m in px (asphalt is 11.4 m wide)
    ctx.fillStyle = '#dcd8cc';
    ctx.fillRect(w / 2 - 3.3 * px, 0, 0.12 * px, h); ctx.fillRect(w / 2 + 3.3 * px - 0.12 * px, 0, 0.12 * px, h); // lane / parking divide
    ctx.fillRect(w / 2 - 5.6 * px, 0, 0.12 * px, h); ctx.fillRect(w / 2 + 5.6 * px - 0.12 * px, 0, 0.12 * px, h); // curb edge
    ctx.fillStyle = '#e9c14b'; ctx.fillRect(w / 2 - 0.22 * px, 0, 0.12 * px, h * 0.45); ctx.fillRect(w / 2 + 0.1 * px, 0, 0.12 * px, h * 0.45);
  }, { aniso: 8 });
  T.roadCross = T.asphalt;
  T.sidewalk = canvasTexture(256, 256, (ctx, w, h) => {
    noiseFill(ctx, w, h, [168, 164, 156], 14, 2, 5);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 3;
    const step = h / 4; for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(w, i * step); ctx.stroke(); ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, h); ctx.stroke(); }
  }, { aniso: 8 });
  T.grass = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [92, 128, 62], 26, 2, 7); ctx.fillStyle = 'rgba(30,60,20,0.25)'; for (let i = 0; i < 300; i++) ctx.fillRect(rand(0, w), rand(0, h), 1, 3); }, { aniso: 8 });
  T.sand = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [226, 208, 162], 18, 2, 9); }, { aniso: 8 });
  T.concrete = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [150, 146, 140], 14, 2, 11); ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 2; for (let i = 0; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * w / 2, 0); ctx.lineTo(i * w / 2, h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * h / 2); ctx.lineTo(w, i * h / 2); ctx.stroke(); } }, { aniso: 8 });
  T.wood = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [150, 110, 70], 22, 2, 13); ctx.strokeStyle = 'rgba(60,35,15,0.5)'; ctx.lineWidth = 3; for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(0, i * h / 8); ctx.lineTo(w, i * h / 8); ctx.stroke(); } }, { aniso: 8 });
  T.rock = canvasTexture(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [120, 104, 92], 30, 3, 15); ctx.fillStyle = 'rgba(0,0,0,0.2)'; for (let i = 0; i < 80; i++) ctx.fillRect(rand(0, w), rand(0, h), rand(4, 14), rand(2, 6)); }, { aniso: 8 });
  T.cloud = canvasTexture(256, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.6, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, { wrap: THREE.ClampToEdgeWrapping });
  T.pool = canvasTexture(128, 128, (ctx, w, h) => { const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,210,140,0.9)'); g.addColorStop(0.5, 'rgba(255,190,110,0.35)'); g.addColorStop(1, 'rgba(255,180,100,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }, { wrap: THREE.ClampToEdgeWrapping });
  T.skid = canvasTexture(64, 64, (ctx, w, h) => { ctx.fillStyle = 'rgba(0,0,0,0.0)'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = 'rgba(15,15,18,0.75)'; ctx.fillRect(18, 0, 28, h); }, { wrap: THREE.ClampToEdgeWrapping });
  T.facades = [
    makeFacade(21, [196, 190, 178], '#ffe3a8', 18, 6),
    makeFacade(22, [172, 160, 150], '#ffd27a', 14, 5),
    makeFacade(23, [120, 130, 140], '#bfe3ff', 22, 8),
    makeFacade(24, [214, 200, 176], '#ffcf8f', 12, 4),
  ];
  T.signs = {
    reyes: makeSignTexture('REYES MOTORS', '#132030', '#ffb347', { border: '#ffb347' }),
    police: makeSignTexture('POLICE', '#12244a', '#dfe9ff', { border: '#4d8dff' }),
    hospital: makeSignTexture('HOSPITAL', '#f4f4f4', '#d62839', { border: '#d62839' }),
    marina: makeSignTexture('MARINA', '#0f3b4a', '#ffe9b5', { border: '#ffe9b5' }),
    calypso: makeSignTexture('WELCOME TO CALYPSO CITY', '#0b3d2e', '#ffe9b5', { w: 1024, h: 128, size: 70 }),
    impound: makeSignTexture('POLICE IMPOUND', '#12244a', '#dfe9ff', { w: 512, h: 96, size: 54 }),
    kcal: makeSignTexture('KCAL 88.1', '#1b1030', '#ff3d8a', { border: '#ff3d8a' }),
    lucky: makeSignTexture("LUCKY'S LIQUOR", '#3a1a08', '#ffd166', { size: 70 }),
    diner: makeSignTexture('SUNSET DINER', '#ff8a3d', '#2a1400', { size: 68 }),
    docks: makeSignTexture('PORT CALYPSO', '#1c2a1c', '#ffd166', { w: 1024, h: 128, size: 80 }),
    gas: makeSignTexture('CALYPSO GAS', '#f4f4f4', '#d62839', { border: '#d62839', size: 72 }),
    tower: makeSignTexture('KCAL TRANSMITTER', '#1b1030', '#ff3d8a', { w: 1024, h: 128, size: 64 }),
    garageDoor: canvasTexture(512, 256, (ctx, w, h) => { noiseFill(ctx, w, h, [96, 98, 104], 10, 2, 17); ctx.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < 12; i++) ctx.fillRect(0, i * h / 12, w, 3); }, { aniso: 8 }),
  };
  // billboards
  T.billboards = [
    canvasTexture(1024, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ff8a3d'); g.addColorStop(1, '#ff3d8a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#1a0a1a'; ctx.font = "900 150px 'Barlow Condensed', Impact, sans-serif"; ctx.textAlign = 'center'; ctx.fillText('VOSS FOR MAYOR', w / 2, 220); ctx.font = "700 60px 'Barlow Condensed', Impact, sans-serif"; ctx.fillText('A SAFER CITY. A QUIETER CITY.', w / 2, 320); ctx.font = "600 36px 'Barlow Condensed', sans-serif"; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText('PAID FOR BY FRIENDS OF CALYPSO', w / 2, 420); }, { wrap: THREE.ClampToEdgeWrapping }),
    canvasTexture(1024, 512, (ctx, w, h) => { ctx.fillStyle = '#0d0a1f'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#ff3d8a'; ctx.font = "900 180px 'Bungee', Impact, sans-serif"; ctx.textAlign = 'center'; ctx.fillText('KCAL 88.1', w / 2, 230); ctx.fillStyle = '#ffe9b5'; ctx.font = "700 56px 'Barlow Condensed', sans-serif"; ctx.fillText('NIGHTDRIVE — EVERY NIGHT TILL DAWN', w / 2, 330); ctx.fillStyle = '#4d8dff'; for (let i = 0; i < 40; i++) { const bh = 20 + Math.abs(Math.sin(i * 1.7)) * 120; ctx.fillRect(120 + i * 20, 460 - bh, 10, bh); } }, { wrap: THREE.ClampToEdgeWrapping }),
    canvasTexture(1024, 512, (ctx, w, h) => { ctx.fillStyle = '#f4e9d0'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#132030'; ctx.font = "900 150px 'Barlow Condensed', Impact, sans-serif"; ctx.textAlign = 'center'; ctx.fillText('MARLIN GT', w / 2, 210); ctx.fillStyle = '#c7302c'; ctx.font = "700 54px 'Barlow Condensed', sans-serif"; ctx.fillText('FEEL THE ROAD. IGNORE THE LIMITS.', w / 2, 300); ctx.fillStyle = '#132030'; ctx.beginPath(); ctx.roundRect(280, 340, 464, 110, 40); ctx.fill(); ctx.fillStyle = '#c7302c'; ctx.beginPath(); ctx.arc(360, 450, 44, 0, TAU); ctx.arc(664, 450, 44, 0, TAU); ctx.fill(); }, { wrap: THREE.ClampToEdgeWrapping }),
  ];
  // broadcast override
  T.broadcast = canvasTexture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#05060c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff2d2d'; ctx.font = "900 170px 'Bungee', Impact, sans-serif"; ctx.textAlign = 'center'; ctx.fillText('VOSS', w / 2, 200);
    ctx.fillStyle = '#fff'; ctx.font = "700 48px 'Barlow Condensed', sans-serif"; ctx.fillText('RECORDING · 3 YEARS · 1,204 FILES', w / 2, 270);
    ctx.strokeStyle = '#ff2d2d'; ctx.lineWidth = 4; ctx.beginPath();
    for (let x = 0; x < w; x += 6) { const y = 380 + Math.sin(x * 0.11) * Math.sin(x * 0.031) * 70 * (0.5 + 0.5 * Math.sin(x * 0.5)); ctx.lineTo(x, y); }
    ctx.stroke(); ctx.fillStyle = '#ff2d2d'; ctx.font = "800 34px 'Barlow Condensed', sans-serif"; ctx.fillText('● LIVE — UNIT DUCHESS BROADCASTING', w / 2, 470);
  }, { wrap: THREE.ClampToEdgeWrapping });
  return T;
}

// Material helpers
const Mat = {
  std: (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: opts.roughness ?? 0.85, metalness: opts.metalness ?? 0.0, ...opts }),
};
