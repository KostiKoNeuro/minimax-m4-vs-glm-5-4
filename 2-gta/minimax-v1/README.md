# PORT SABLE

A small GTA-style 3D crime sandbox that runs in the browser. One hand-built city, one hero, one mission — and a
wanted system where the police actually come for you.

**Play:** open `index.html` in a desktop browser (Chrome / Edge / Firefox). Nothing to install, no server needed,
no network access needed. If your browser refuses to load local files, run `node tools/serve.mjs 18080` and open
<http://localhost:18080/>.

## The game

You are **Juno**, a driver who owes the fixer **Vince** a boat. The demo is one job, *The Comet Job*, played across
one evening in the city of Port Sable: Downtown, Old Town, Southside, Maple Heights, the port and Ocean Drive, cut
in two by a canal with humpback bridges and one drawbridge.

1. Steal any car (there are 18 kinds in the traffic) and get to the police impound on 9th Street.
2. The orange **Comet GT** in the yard has a tracker in it. Take it — two stars, the whole precinct wakes up.
3. Get across the canal to **Bram's Body & Paint** for a respray.
4. The twist: the tracker was never Vince's. The buyer's hit squad (three black SUVs) wants the car, the buyer
   called the police on you, the ferry is on fire and the drawbridge is going up. A cargo barge at Sable Pier is
   the last boat out of town, and you have four and a half minutes to reach it.
5. The finale is a jump off the end of the pier onto the moving barge. After that the city stays open for free roam.

Things that are in the demo besides the mission:

- **Steal any car**, parked or moving, occupied or not. Cars have their own weight, grip, top speed and damage;
  they catch fire and explode, sink in water, and can be flipped.
- **Wanted level 0–5.** Crimes need a witness (a pedestrian, an officer, a patrol car or the helicopter) and are
  reported with a delay. Police cars path-find along the road network to you, ram and box you in, officers get out
  to arrest you (stand still next to them and the BUSTED meter fills) and shoot at two stars and up. Break line of
  sight and the stars blink and cool down one by one. Four stars bring the helicopter, five bring a tractor unit.
- **A living city.** Traffic obeys the lights, pedestrians walk and flee, street furniture breaks, three radio
  stations are generated live (synthwave, drum & bass, lo-fi), the day/night cycle runs, and there are stunt ramps.
- Stunt-jump bonuses, a minimap with GPS route, a full map, pause, three quality levels, gamepad support.

## Controls

| | |
|---|---|
| `W` `A` `S` `D` / arrows | walk / drive (throttle, brake and reverse, steer) |
| Mouse | look around (click the game to capture the mouse) |
| `F` or `Enter` | steal / enter / exit a car |
| `Space` | jump on foot · handbrake in a car |
| `Shift` | sprint |
| `H` · `R` · `C` | horn · next radio station · camera distance |
| `M` or `Tab` | city map |
| `P` or `Esc` | pause (restart mission, graphics quality, sound) |
| `T` | skip time (free roam) |
| `Enter` / `Space` / `F` | skip a cutscene |

Gamepad: left stick move · RT gas · LT brake · A handbrake · Y enter/exit.

URL options: `?q=0|1|2` fixes the graphics quality, `?noauto` disables the automatic quality drop.

## What is in this folder

```
index.html            the game (open this)
assets/game.js        the whole game code, bundled with three.js (built from src/)
assets/style.css      HUD and menus
assets/packs/*.js     3D models and textures as base64, so the game also works from file://
src/                  game source (ES modules): world, city, vehicles, traffic, pedestrians, police, mission, HUD, audio…
tools/                build, asset packing, download and test scripts
dev/                  browser test driver and playtest scenarios (not needed to play)
downloads/            the original CC0 asset packs, unmodified
```

Rebuild after changing anything in `src/`:

```
npm install
npm run build          # bundles src/ -> assets/game.js (add -- --dev for an unminified build with source maps)
npm run pack           # only if you change the asset list: re-packs downloads/ -> assets/packs/
```

## Sources and licences

All third-party 3D models and textures are from **Kenney** (www.kenney.nl) and are released under
**Creative Commons Zero (CC0 1.0 Universal)** — public domain, free for personal and commercial use, no attribution
required. Each pack was downloaded from its page with `tools/kenney-dl.mjs`; the untouched originals are in
`downloads/` together with the `License.txt` shipped in every pack.

| Used for | Pack | Version | Source |
|---|---|---|---|
| Cars, trucks, police cars, debris | Car Kit | 3.1 | https://kenney.nl/assets/car-kit |
| Hero, pedestrians, police officers, goons | Mini Characters | 2.0 | https://kenney.nl/assets/mini-characters-1 |
| Roads, traffic lights, street signs | City Kit Roads | 2.2 | https://kenney.nl/assets/city-kit-roads |
| Houses, fences, driveways | City Kit Suburban | 2.0 | https://kenney.nl/assets/city-kit-suburban |
| Office buildings, skyscrapers, shops | City Kit Commercial | 2.1 | https://kenney.nl/assets/city-kit-commercial |
| Warehouses, chimneys, containers, tanks | City Kit Industrial | 2.0 | https://kenney.nl/assets/city-kit-industrial |
| Trees, rocks, plants, cliffs | Nature Kit | 2.1 | https://kenney.nl/assets/nature-kit |
| Benches, bins, potted plants | Furniture Kit | 2.0 | https://kenney.nl/assets/furniture-kit |
| Ferry, cargo barge, tugs, buoys, pier ramp | Watercraft Kit | 2.1 | https://kenney.nl/assets/watercraft-kit |

The game only uses a subset of each pack (the exact list is in `tools/asset-manifest.mjs`). The models are
re-coloured and merged at load time: the building kits get a night-window shader, the car kit gets per-car paint.

Software:

| | |
|---|---|
| **three.js** 0.187 — MIT licence, © three.js authors — https://threejs.org | bundled into `assets/game.js` (no CDN at run time) |
| **esbuild** 0.28 — MIT licence | build tool only |
| **Playwright** 1.65 — Apache-2.0 | used only for the automated playtests in `dev/` |

Everything else is made for this project and generated at run time:

- **Sound**: no samples. Engine, tyres, sirens, gunfire, crashes, explosions, UI and the three radio stations are
  synthesised with the Web Audio API (`src/audio.js`).
- **Textures**: the ground, road and water textures are painted on canvases at start-up (`src/materials.js`); shop
  signs are drawn on canvases (`src/city.js`).
- **Sky**: a procedural gradient sky with sun, moon, stars and fog (`src/sky.js`).
- **City layout, physics, AI, mission script, HUD**: `src/`.
