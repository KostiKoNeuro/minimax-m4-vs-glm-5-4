# The Zoo of Everything

A 3D zoo in the browser. Five enclosures with Earth animals, five with alien species invented for this
project, and a crowd of visitors — humans and seven kinds of alien — who queue at the ticket booth to get in.

## How to run

Open `index.html` in a browser (double-click works; no server and no network needed).
A 60-second guided tour starts by itself and loops.

| Key | What it does |
| --- | --- |
| `C` | switch between the guided tour and free walk |
| `W` `A` `S` `D` / arrow keys | move (free walk) |
| `Shift` | run (free walk) |
| Mouse | drag to look around; click to lock the pointer (`Esc` releases it) |
| `F` | toss food into the enclosure you are standing at |
| `T` | restart the tour from the gate |
| `M` | sound on / off |

Sound starts with the first key press or click, because browsers do not allow audio before that.

Optional address-bar switches: `?walk=1` starts in free walk, `?t=20` starts the tour at second 20,
`?q=low` turns off shadows and high-resolution rendering.

## The tour

- **0 – 8.5 s** — down the avenue: the ticket queue, the booth, the gate, the hologram planet over the plaza.
- **8.5 – 57.5 s** — one lap of the ring path, looking into each of the ten enclosures in turn.
- **57.5 – 60 s** — turn back to the hologram, fade out, and start again.

## Who lives here

Every enclosure has a sign with the name, home planet, what the animals eat and why they are dangerous.
The card in the corner of the screen shows the same text while you pass.

**Earth**

| Enclosure | Animals |
| --- | --- |
| The Savanna | giraffe, zebra, gazelle |
| Elephants | two adults and a calf that follows its mother |
| Penguins | penguins on ice |
| Primates | gorilla, chimpanzee |
| The Swamp | crocodile, turtle, duck, flamingo |

**Aliens (invented)**

| Name | Home planet | Eats | Why it is dangerous | Habits |
| --- | --- | --- | --- | --- |
| Glimmerwing (*Luminaria velorensis*) | Velora-9, a moon with no ground | Light: starlight, lamp light, phone screens | Its glow is hypnotic | Floats in a slow carousel, drifts over to whoever is watching and pulses brighter near them |
| Cragchew (*Petrophagus bouldrensis*) | Bouldra-7, a planet made of rock | Rocks; concrete is a favourite | It eats foundations | Walks to a boulder, chews it down to nothing, and the boulder regrows later |
| Echomim (*Mimus speculum*) | Mirrora, the planet of mirrors | Impressions | It copies whoever stands in front of it | Stands opposite a visitor and slides sideways with them, takes their colour, flashes when photographed, echoes sounds back |
| Gulp (*Vorax infinitus*) | Hollowbelly, a planet that is mostly stomach | Everything | Its mouth is bigger on the inside | Begs at the fence with its mouth wide open, swallows anything thrown in (and the traffic cones), then burps |
| Peekaboo (*Nullus observatus*) | Null-4, a planet nobody has ever photographed | Footprints and lost socks | It only moves when you are not looking | Freezes and turns solid while the camera or a visitor looks at it, sneaks up behind visitors when they turn away, leaves glowing footprints |

The animals walk, graze, eat what is thrown to them, call, and react to their neighbours and to the
visitors: they come over to whoever is watching, answer waves and camera flashes, and get nervous or
curious depending on the species. Visitors queue for tickets, stroll the ring, stop at enclosures, wave,
take photos and throw food; when they have seen enough they walk out and queue again.

## Sources and licences

### 3D models

The eleven Earth animals are free models from [Poly Pizza](https://poly.pizza), all under
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/) (CC BY 3.0).
Changes made: each model was re-oriented, scaled, given a rough material and animated in the vertex shader.

| Animal | Model page | Author | Licence |
| --- | --- | --- | --- |
| Giraffe | https://poly.pizza/m/80w8kwQU0QH | Poly by Google | CC BY 3.0 |
| Zebra | https://poly.pizza/m/4HAP_9VDIl4 | Poly by Google | CC BY 3.0 |
| Gazelle | https://poly.pizza/m/bPYIQ_XQbrj | Poly by Google | CC BY 3.0 |
| Elephant | https://poly.pizza/m/cx0-TiCjDOx | Poly by Google | CC BY 3.0 |
| Penguin | https://poly.pizza/m/fBXvsC6pe_V | Poly by Google | CC BY 3.0 |
| Crocodile | https://poly.pizza/m/2an6E2WjW3z | Poly by Google | CC BY 3.0 |
| Turtle | https://poly.pizza/m/2LCcq8vhqJ3 | Poly by Google | CC BY 3.0 |
| Duck | https://poly.pizza/m/6HpauUCfIAb | Poly by Google | CC BY 3.0 |
| Flamingo | https://poly.pizza/m/5hUIvLVFqet | Хмара Сергей | CC BY 3.0 |
| Gorilla | https://poly.pizza/m/bmfQ1j9CeO2 | Poly by Google | CC BY 3.0 |
| Chimpanzee | https://poly.pizza/m/6m3diqGPysx | Poly by Google | CC BY 3.0 |

The original downloads are kept in `tools/models/*.glb`.

### Library

- [three.js](https://threejs.org) r170, MIT licence, © three.js authors. It is bundled into `assets/app.js`,
  so nothing is loaded from a CDN.

### Made for this project

- All textures (signs, posters, ground, sky) are drawn on canvases when the page loads.
- All sounds are synthesised with the Web Audio API.
- The aliens, the visitors, the buildings and the props are built from simple shapes in code.

## Files

```
index.html          the page
assets/app.js       the bundled program (three.js included)
assets/models/*.js  the eleven animal models, embedded so that file:// works
src/                readable source: main.js, tour.js, world.js, creatures.js, visitors.js, models.js, audio.js, config.js
tools/              build script and the original model files
```

## Rebuilding after a change in `src/`

Needs Node.js 18 or newer.

```
cd tools
npm install
node build.mjs
```

This repacks `tools/models/*.glb` into `assets/models/*.js` and bundles `src/main.js` into `assets/app.js`.
