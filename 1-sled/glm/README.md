# TUBE RUSH — snow tube downhill

A 3D arcade browser game: slide down a snowy mountain on a snow tube, dodge firs, rocks,
snowmen and skiers, hit the kickers for big air. Hit something and the hero tumbles like a
ragdoll — then one key press and you're back at the top.

## Play

Open `index.html` in a modern browser (Chrome, Edge, Firefox, Safari). Double-clicking the file
works — no server needed. **Internet is required once** to load three.js from a CDN; the fonts
are bundled in `assets/`.

| Key | Action |
| --- | --- |
| `A` / `D` or `←` / `→` | steer |
| `S` or `↓` | brake |
| `Space` / `Enter` | start · hop while riding · go again after a crash |
| `R` | restart the run |
| `M` | mute |

On touch devices: left / right halves of the screen steer, plus JUMP and BRAKE buttons.

## What's in the game

- 2.2 km of slope with a groomed run, corduroy, drifts and a low winter sun with long shadows.
- Firs (2 000+, instanced), rocks, snowmen that burst into rolling snowballs, skiers carving
  across the run that you can knock over, slalom gates that score combos, 26 kickers.
- Kickers launch the tube off the lip; landings are kept clear.
- A jointed Verlet ragdoll on every crash: limbs flail, the body bounces and tumbles downhill,
  the tube flies off separately, firs dump their snow.
- HUD: metres travelled, best distance (saved in `localStorage`), speed in km/h, combos.
- Slow-motion first beat on a crash, a side camera that picks the clearer side of the slope,
  a "WIPED OUT!" card with the cause and distance, instant restart.
- All sound is synthesized with Web Audio (wind, snow hiss, whoosh, thumps, a cartoon scream on
  big air, a chime for records). No audio files.

## Project layout

```
index.html            the game (built, single file; open this)
assets/               fonts (woff2)
src/                  source modules (ES modules)
  index.template.html HTML + CSS shell
  main.js             renderer, camera, input, UI, game loop
  terrain.js          analytic ground height shared by mesh and physics, terrain + mountains
  obstacles.js        trees, rocks, snowmen, kickers, skiers, gates; world generation
  physics.js          tube physics, collisions, Verlet ragdoll
  rider.js            the hero on the tube and the ragdoll meshes
  effects.js          snow spray, impact bursts, speed lines, shake
  audio.js            Web Audio synthesis
```

`src/` is the readable source; `index.html` is produced from it by inlining the modules.
The only external imports are `three` and `BufferGeometryUtils` from the CDN (see below).

## Sources and licenses

| Resource | Used for | License | Source |
| --- | --- | --- | --- |
| [three.js](https://threejs.org/) r170 | rendering | MIT | <https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js> |
| three.js `examples/jsm/utils/BufferGeometryUtils.js` r170 | merging geometries | MIT | <https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/utils/BufferGeometryUtils.js> |
| [Titan One](https://fonts.google.com/specimen/Titan+One) (Rodrigo Fuenzalida) | headings, UI | SIL Open Font License 1.1 | <https://fonts.google.com/specimen/Titan+One>, bundled in `assets/TitanOne-Regular.woff2` |
| [Bungee](https://fonts.google.com/specimen/Bungee) (David Jonathan Ross) | numbers | SIL Open Font License 1.1 | <https://fonts.google.com/specimen/Bungee>, bundled in `assets/Bungee-Regular.woff2` |

All 3D models (trees, rocks, snowmen, kickers, skiers, the hero and his tube, terrain, mountains,
sky) are procedural geometry built in code with plain materials — no downloaded models or
textures. All sounds are synthesized at runtime with Web Audio — no audio files were downloaded.
