# TUBE RUSH

A 3D arcade game for the browser. You ride a snow tube down an endless mountain, faster and
faster, trying not to hit anything. When you do hit something, the hero turns into a ragdoll
and tumbles down the slope while the tube, the hat and whatever you hit fly off.

On screen: the distance in metres, your record, speed, and the crash card with a star rating.

## Run it

No build step and no network connection are needed.

- **Simplest:** double-click `index.html`. The game works straight from `file://`.
- **Or serve the folder** (any static server), for example:

  ```
  python -m http.server 18080 --bind 127.0.0.1
  ```

  and open <http://127.0.0.1:18080/>.

It needs a browser with WebGL 2 (current Chrome, Edge, Firefox or Safari).

## Controls

| Action | Keyboard | Mouse / touch | Gamepad |
| --- | --- | --- | --- |
| Steer | `←` `→` or `A` `D` | hold the left / right half of the screen | left stick or D-pad |
| Tuck (faster) | `↑` or `W` | — | stick up |
| Brake | `↓` or `S` | — | stick down |
| Start, ride again | `Space` or `Enter` | tap | A or Start |
| Restart at any time | `R` | — | — |
| Pause | `P` or `Esc` | pause button, top right | — |
| Mute | `M` | note button, top right | — |

After a crash, `Space` / `Enter` puts you back on the tube after half a second, so you can go
again right away. A tap waits for the result card, because a tap is also how you steer.

## How it plays

- The mountain gets faster the further you go. Tucking trades steering for speed; braking
  makes the tube skid.
- **Fir trees, rocks, snowmen and skiers** are in the way. Skiers carve across the slope and
  can be missed, bumped or bowled over.
- **Ramps** launch you. Stay in the air for a front flip; the landing gives a speed boost.
- **Close calls** (passing right next to something without touching it) give a small boost
  and are counted on the result card.
- A **RECORD gate** stands on the course at your best distance. Pass it for confetti.
- The result card shows distance, top speed, air time, close calls and 1–5 stars for the
  tumble. The record is kept in the browser (`localStorage`, key `tuberush.v1`).

URL options: `?seed=7` always builds the same mountain; `?bot=1` lets the autopilot ride
(handy as a demo).

## Files

```
index.html              page, HUD and screens
assets/three.min.js     three.js 0.187.0 (bundled, see licence next to it)
assets/three.LICENSE.txt
assets/fonts/           Lilita One and Bangers, embedded in fonts.css, with their licences
assets/js/core.js       shared helpers, input, materials, the "curved world" shader patch
assets/js/terrain.js    the height-field mountain and its streaming chunks
assets/js/physics.js    ragdoll (particle constraints) and rigid bodies for flying debris
assets/js/characters.js hero, tube, skiers, snowmen, trees and rocks, all built in code
assets/js/course.js     obstacle and ramp placement, skier movement, crash reactions
assets/js/scene.js      renderer, lights, sky
assets/js/fx.js         snow, speed lines, trail, comic popups, confetti
assets/js/audio.js      sound effects and music, synthesised with WebAudio
assets/js/game.js       game states, tube physics, camera, HUD
```

## Sources and licences

Third-party material is limited to one library and two fonts. Everything else — all 3D
models, textures, sounds and music — is generated in the game's own code.

| What | Author | Licence | Where it came from | In this folder |
| --- | --- | --- | --- | --- |
| three.js 0.187.0 | three.js authors | MIT | <https://github.com/mrdoob/three.js> (npm package `three@0.187.0`, bundled into one classic script) | `assets/three.min.js`, `assets/three.LICENSE.txt` |
| Lilita One, version 1.002 | Juan Montoreano | SIL Open Font License 1.1 | <https://github.com/google/fonts/tree/main/ofl/lilitaone> | `assets/fonts/LilitaOne-Regular.ttf`, `assets/fonts/OFL-LilitaOne.txt` |
| Bangers, version 2.100 | The Bangers Project Authors | SIL Open Font License 1.1 | <https://github.com/google/fonts/tree/main/ofl/bangers> | `assets/fonts/Bangers-Regular.ttf`, `assets/fonts/OFL-Bangers.txt` |

The font files are embedded as base64 in `assets/fonts/fonts.css` so the game also works
without a network connection.

## How it was tested

- Played in Chromium with GPU rendering at 1280×720: title, ride, ramps, crashes, result
  card, restart, pause, mute and record saving all checked by hand and by script.
- The autopilot rode 12 different mountains from 97 m to 1289 m with no script errors.
- Loaded both from `file://` and from a local web server, with no failed requests.
- Frame rate on the test machine: about 60 fps.
