# Gameable Engine action template

An action game, out of the box: **a hero chosen from a row on turntables, a room
with its physics, enemies that rise and strike, blows through the core's hit
hook, a play camera from the hero's own measures, touch, a loading screen fed by
the core's loading order, the heroes' arrival as particles, the badge.** It ships
with Hollow Reign's first room (the Drowned Gate) rebuilt on it as the proof: the
game that took 40,497 lines in its own repository runs here in about 2,500, with
the studio's four heroes copied in, or with the engine's sample character
standing in for every hero when they are not.

```sh
npm install
npm run dev          # http://localhost:5183
```

Arrows (or a swipe) to look at each hero, Enter (or a tap) to choose; W A S D or
the left thumb stick to walk, Shift to run, a click, J or a tap to attack, Space
or a double tap to jump. Cross the court, cut down the risen soldiers, go through
the broken doors.

## The heroes

`src/cast.json` is THE ONE PLACE the heroes are named: each with its studio
package folder under `public/characters/` (the export as it came, the full copy
and the phone copy under `phone/`, the shared clip pack one level above). The
folder is gitignored: copy the packages in, never commit them, never edit a file
inside one (the engine checks every file's fingerprint). A hero whose folder is
missing plays the sample character, so the template runs with nothing copied.

## What is here

```
index.html            the page
src/
  game.ts             THE FILE YOU EDIT — the rules: the route, the fight, the speeds, the words, the moments
  cast.json           the heroes: name, line, weapon, package folders
  state.ts            the game's state, reset in init
  page.ts             the status lines the page sends (framings, the play camera, the rig's clips)
  hud.ts              what the game tells the page
  systems/
    select.ts         the selector: the turntables (the core's curve), the focus, the framing glide
    hero.ts           the hero in play: the standard locomotion set, the attack, the play camera, dying, retry
    enemies.ts        the soldiers: rising at the fight's line, the chase, the strike
    hits.ts           THE HIT HOOK: every blow: the damage, then the core's `character.hit`
  main.ts             runHost configuration; the engine owns boot
  instance.ts         the character bridge, room and lines to the game
  hostAssets.ts       the manifest from the cast
  room.ts             the Drowned Gate: the meshes and their static bodies
  loading.ts          the loading screen (real bytes from the core)
  arrival.ts          the forming hook (the studio's forming, from examples/forming)
  weapons.ts          a weapon hung on the hand by the core's attach
  ui.ts, style.css    the page's words and controls
scripts/
  build-guest.mjs     TypeScript -> WebAssembly component
  record.mjs          see it in motion: a headless run on the desk or a phone, an MP4, a strip, the measures
tests/game.test.ts    the rules, headless
```

Everything under `src/` except `main.ts`, `instance.ts`, `hostAssets.ts`, `room.ts`, `loading.ts`, `arrival.ts`,
`weapons.ts`, `ui.ts` and `style.css` is compiled into the wasm guest. The host
files stay in the browser.

## What the core does, so this template does not

- The heroes' own idle and life on their turntables (`ownIdle`, `life`: on by default).
- Touch: the first finger the pointer, a tap a click, the left thumb a stick (`input({ touch })`).
- Loading by order with progress: the hero in focus first, its phone copy then its full one, the loading
  screen's bar from real bytes (`loading`, `rig.light`); the drawing built before the first sight (`buildAhead`).
- The fades between clips and the clip-ended event; the standard locomotion set by speed (`setState`).
- Each hero's framing and the play camera from its own measures (`framingFor`, `playCameraFor`, `entry.measures`).
- The weapon hung on the hand (`attach`), the head found by name (`jointOf`).
- The badge (`createBadge`), the sound on the first touch (the audio module).
- The physics: the walkers, the room's static bodies, the hit command when the ragdoll lands.

## Change something

Place the route's PlayerStart, fight and exit triggers, soldier spawners, selector and goal in
`src/level.json`. Tune speeds, reach, damage, words and moments in `src/game.ts`'s `rules` block.
Game-specific actors live in `src/actors/`; check the engine's premade actors before adding one. Beyond that:

- **Your own heroes**: a line each in `src/cast.json` and the packages in `public/characters/`.
- **Your own room**: replace `src/room.ts` (meshes and static bodies), or load a studio place with its collider
  the way the visit template's `stage.ts` does.
- **Your own enemies**: point `char.soldier` in `src/hostAssets.ts` at a package or a skinned model; the chase and the
  strike are in `src/systems/enemies.ts`.
- **A cutscene at a moment** (on request, never by default): a `video` entry in the manifest and `cutscene.play`
  from the moment instead of its card (`docs/cutscenes.md`).

## In a headset

On a headset the page shows **Enter VR**: the heroes, then the room, on a table ahead; on a phone **View in your
room** does the same on your table (the kit's guide, rule 12; `tools/xr-emu` proves it on the desk).

## See it in motion

```sh
node scripts/record.mjs D:/out/desk desk     # a desk run with keys: MP4, phone copy, strip, measures.json
node scripts/record.mjs D:/out/phone phone   # a phone's size with real touch events
```

## Gotchas

- **Every blow is the core's.** `src/systems/hits.ts` takes the damage and calls `character.hit` on the character's
  physics body; never add a reaction of your own there. A character without a body (the engine's sample character,
  which the placeholder soldiers wear) is laid down by its turn.
- **The walkers are on their own layers** (`player`, `enemy`), never the default one: a character's physics parts
  stand inside its capsule and collide with the default layer.
- **The row fits when the screen is wide.** On a desk every hero is on screen at full size; on a phone upright
  the hero in focus keeps its size and the others wait at the sides (a swipe brings them).
- **A headset or a phone's room is the engine's** (`gameable/xr`, GUIDE rule 12): on a browser that can,
  "Enter VR" or "View in your room" appears; the whole room stands on a table ahead at 3 % of its size (the
  tabletop view first), life-size second; the view follows the phase (the heroes' row, then the room). Inside the
  headset the size switch and Leave float on the panel. `?readout=1` shows frames a second and points for a test.
- **Touch is the engine's.** A tap and a click are both the gesture `Tap`; the first finger is never a mouse
  button.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices in `src/instance.ts` (a `GameInstance` subclass), and keep asset configuration
in `src/hostAssets.ts` and `src/main.ts`. A game must not re-implement boot or error handling.
