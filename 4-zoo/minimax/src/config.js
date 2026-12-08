// Shared constants, helpers and all the zoo's text content.
import * as THREE from 'three';

export const DEG = Math.PI / 180;
export const R = { cam: 11.2, pathIn: 10.4, pathOut: 15.7, fence: 16.6, back: 29.2 };
export const TOUR_SECONDS = 60;

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const norm360 = (a) => ((a % 360) + 360) % 360;
export function angDiff(a, b) { let d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }
export function damp(cur, target, lambda, dt) { return cur + (target - cur) * (1 - Math.exp(-lambda * dt)); }
export function angDamp(cur, target, lambda, dt) { return cur + angDiff(target, cur) * (1 - Math.exp(-lambda * dt)); }
export function polar(r, aDeg, y = 0) { const a = aDeg * DEG; return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)); }
export const angleOf = (p) => norm360(Math.atan2(p.z, p.x) / DEG);
export const radiusOf = (p) => Math.hypot(p.x, p.z);

export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

export function wrapText(g, text, x, y, maxW, lh, maxLines = 3) {
  const words = String(text).split(' ');
  const lines = []; let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/[.,;:\s]+$/, '') + '…'; }
  lines.forEach((l, i) => g.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}

export function noiseTex(base, vary, size = 128, repeat = 1, speck = 900) {
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < speck; i++) {
      const v = rnd(-1, 1);
      g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) * vary})`;
      const s = rnd(1, 4); g.fillRect(rnd(w), rnd(h), s, s);
    }
  }, repeat);
}

// ---------------------------------------------------------------- enclosures
// Angles in degrees, position = (r cos a, r sin a). The gate is at 90 deg.
export const ENCLOSURES = [
  { id: 'savanna', kind: 'earth', a0: 100, a1: 124, fence: 'wood',
    name: 'THE SAVANNA', sub: 'Giraffe · Zebra · Gazelle', home: 'Earth — the plains of Africa',
    eats: 'Grass, leaves and the acacia’s entire salad bar',
    danger: 'Almost none. A zebra’s kick can break a lion’s jaw. Do not feed them your sandwich.', level: 1, food: 'hay' },
  { id: 'glim', kind: 'alien', a0: 128, a1: 160, fence: 'glass',
    name: 'GLIMMERWING', sub: 'Luminaria velorensis', home: 'Velora-9, a moon with no ground',
    eats: 'Light: starlight, lamp light, phone screens',
    danger: 'Its glow is hypnotic. Stare for three minutes and you will buy a souvenir.', level: 2, food: 'spark' },
  { id: 'elephants', kind: 'earth', a0: 164, a1: 196, fence: 'wood',
    name: 'ELEPHANTS', sub: 'Loxodonta africana', home: 'Earth — Africa and Asia',
    eats: '150 kg of plants a day. They never stop chewing',
    danger: 'They never forget. A grudge can last sixty years. Keep away from the matriarch’s calf.', level: 3, food: 'fruit' },
  { id: 'crag', kind: 'alien', a0: 200, a1: 232, fence: 'glass',
    name: 'CRAGCHEW', sub: 'Petrophagus bouldrensis', home: 'Bouldra-7, a planet made of rock',
    eats: 'Rocks. Granite is a delicacy; concrete is a favourite',
    danger: 'It eats foundations. This wall is re-poured every Monday. Do not wear stone-washed jeans.', level: 3, food: 'rock' },
  { id: 'penguins', kind: 'earth', a0: 236, a1: 268, fence: 'wood',
    name: 'PENGUINS', sub: 'Spheniscus antarcticus', home: 'Earth — Antarctica',
    eats: 'Fish, squid and krill',
    danger: 'Looks like a waiter. Will steal your ice cream. Never accept a fish from a penguin.', level: 1, food: 'fish' },
  { id: 'mim', kind: 'alien', a0: 272, a1: 304, fence: 'glass',
    name: 'ECHOMIM', sub: 'Mimus speculum', home: 'Mirrora, the planet of mirrors',
    eats: 'Impressions. It has eaten a pond’s reflection and three credit cards',
    danger: 'It copies whoever stands in front of it. It learns fast. Yesterday it learned to open the gate.', level: 4, food: 'photo' },
  { id: 'primates', kind: 'earth', a0: 308, a1: 340, fence: 'wood',
    name: 'PRIMATES', sub: 'Gorilla · Chimpanzee', home: 'Earth — the African rainforest',
    eats: 'Fruit, leaves, termites and any banana within reach',
    danger: 'The gorilla can bend iron bars. The chimpanzee can pick your pocket.', level: 3, food: 'banana' },
  { id: 'gulp', kind: 'alien', a0: 344, a1: 376, fence: 'glass',
    name: 'GULP', sub: 'Vorax infinitus', home: 'Hollowbelly, a planet that is mostly stomach',
    eats: 'Everything. It once swallowed the zoo tractor. The driver was burped out',
    danger: 'Its mouth is bigger on the inside. It has eaten a jeep, two signs and a visitor’s hat. Keep hats on.', level: 5, food: 'tyre' },
  { id: 'swamp', kind: 'earth', a0: 20, a1: 52, fence: 'wood',
    name: 'THE SWAMP', sub: 'Crocodile · Turtle · Duck · Flamingo', home: 'Earth — rivers and wetlands',
    eats: 'Fish, water plants and anything that stands still for five seconds',
    danger: 'The crocodile’s bite is 16,000 newtons. The duck’s quack at 6 a.m. is worse.', level: 4, food: 'fish' },
  { id: 'peek', kind: 'alien', a0: 56, a1: 80, fence: 'glass',
    name: 'PEEKABOO', sub: 'Nullus observatus', home: 'Null-4, a planet nobody has ever photographed',
    eats: 'Footprints and lost socks',
    danger: 'It only moves when you are not looking. It has learned where you live. If it follows you home, feed it a sock.', level: 3, food: 'sock' },
];

// ---------------------------------------------------------------- Earth species
// Fractions are relative to the normalised model (H = height, L = body length).
export const SPECIES = {
  giraffe:  { h: 4.3, gait: 'quad', legTop: 0.50, legs: [0.10, 0.80], neckF: 0.10, neckLen: 0.14, neckY: 0.58, graze: 1.15, tailF: 0.45, tailLen: 0.06, walk: 1.2, run: 3.4, curious: 0.9, turn: 1.3, call: 'hum', r: 1.3 },
  zebra:    { h: 1.45, gait: 'quad', legTop: 0.56, legs: [0.12, 0.88], neckF: 0.24, neckLen: 0.10, neckY: 0.72, graze: 1.05, tailF: 0.44, tailLen: 0.08, walk: 1.1, run: 4.2, curious: 0.55, turn: 2.2, call: 'neigh', r: 0.8 },
  gazelle:  { h: 1.0, gait: 'quad', legTop: 0.60, legs: [0.12, 0.88], neckF: 0.27, neckLen: 0.10, neckY: 0.74, graze: 1.05, tailF: 0.47, tailLen: 0.04, walk: 1.2, run: 5.0, curious: 0.3, turn: 3.0, call: 'bleat', r: 0.55, hop: 0.5 },
  elephant: { h: 3.0, gait: 'quad', legTop: 0.50, legs: [0.10, 0.82], neckF: 0.26, neckLen: 0.10, neckY: 0.72, graze: 0.42, tailF: 0.46, tailLen: 0.04, walk: 0.9, run: 2.6, curious: 1.0, turn: 1.0, call: 'trumpet', r: 1.5 },
  penguin:  { h: 0.78, gait: 'bird', legTop: 0.14, legs: [0, 1], neckF: 2, neckLen: 0.1, neckY: 0.9, graze: 0.0, tailF: 2, tailLen: 0.1, walk: 0.55, run: 1.5, curious: 1.0, turn: 4.0, call: 'honk', r: 0.32, waddle: 0.17 },
  crocodile:{ h: 0.55, gait: 'quad', legTop: 0.55, legs: [0.30, 0.74], neckF: 0.2, neckLen: 0.1, neckY: 0.7, graze: 0.12, tailF: 0.18, tailLen: 0.34, tailAmp: 0.55, walk: 0.4, run: 3.2, curious: 0.25, turn: 1.2, call: 'hiss', r: 1.2 },
  turtle:   { h: 0.34, gait: 'quad', legTop: 0.62, legs: [0.08, 0.92], neckF: 0.3, neckLen: 0.1, neckY: 0.5, graze: 0.2, tailF: 2, tailLen: 0.1, walk: 0.14, run: 0.35, curious: 0.5, turn: 1.2, call: null, r: 0.4 },
  duck:     { h: 0.46, gait: 'bird', legTop: 0.32, legs: [0, 1], neckF: 2, neckLen: 0.1, neckY: 0.9, graze: 0.0, tailF: 2, tailLen: 0.1, walk: 0.45, run: 1.3, curious: 0.8, turn: 4.0, call: 'quack', r: 0.28, waddle: 0.1 },
  flamingo: { h: 1.35, gait: 'bird', legTop: 0.52, legs: [0, 1], neckF: 2, neckLen: 0.1, neckY: 0.9, graze: 0.0, tailF: 2, tailLen: 0.1, walk: 0.45, run: 1.1, curious: 0.5, turn: 2.5, call: 'honk', r: 0.4 },
  gorilla:  { h: 1.75, gait: 'quad', legTop: 0.36, legs: [0.15, 0.85], neckF: 2, neckLen: 0.1, neckY: 0.9, graze: 0.0, tailF: 2, tailLen: 0.1, walk: 0.75, run: 2.3, curious: 0.8, turn: 2.0, call: 'chest', r: 0.9 },
  chimp:    { h: 1.05, gait: 'bird', legTop: 0.36, legs: [0, 1], neckF: 2, neckLen: 0.1, neckY: 0.9, graze: 0.0, tailF: 2, tailLen: 0.1, walk: 0.8, run: 2.4, curious: 1.0, turn: 3.5, call: 'hoot', r: 0.5, hop: 0.35 },
};

export const MODEL_NAMES = ['giraffe', 'zebra', 'gazelle', 'elephant', 'penguin', 'crocodile', 'turtle', 'duck', 'flamingo', 'gorilla', 'chimp'];
// Manual overrides after visual inspection of each model (axis of the body, and which end holds the head).
// Manual overrides after visual inspection of each model (side view): which horizontal axis holds the body,
// and which end of that axis holds the head (+1 = positive end, -1 = negative end). The loader turns every
// model so that the head points along +z.
export const MODEL_OVERRIDES = {
  giraffe: { axis: 'z', face: 1 }, zebra: { axis: 'z', face: 1 }, gazelle: { axis: 'z', face: 1 }, elephant: { axis: 'z', face: 1 },
  penguin: { axis: 'z', face: 1 }, crocodile: { axis: 'z', face: 1 }, turtle: { axis: 'z', face: 1 }, duck: { axis: 'z', face: -1 },
  flamingo: { axis: 'x', face: 1 }, gorilla: { axis: 'z', face: 1 }, chimp: { axis: 'z', face: 1 },
};
