# The first-person template: the guide for the agent

Read `docs/kit/GUIDE.md` first (the default standards and the rules); this page says what this template is for and
what it carries. The README beside this file says how to run it and what each file is.

## When a brief routes here

The world seen through the player's own eyes, a weapon or a tool in hand, enemies, pickups, a win. The routing
questions are in `templates/ROUTING.md` (question 5).

## What it carries ready-made

- A splat arena with its collider, the physics walker, hitscan, enemies with idle / chase / attack, health and ammo
  on the HUD, pickups, a win condition.
- Touch from the core: the left thumb walks, the right thumb looks, a hold fires, a double tap reloads (the input
  package's sticks).
- The badge; the sound unlock; the loading order when exported characters are used (the enemies here are the sample
  rig; swap the manifest entries for the studio's packages and the own idle, the life and the light copy come with
  them).

## What a game customises

- `src/level.json` for actor placements, `src/game.ts` for rules and systems, and `src/actors/` for new behaviour;
  player physics in `src/prefabs.ts`, the arena in `assets.json`.
- Moments (cutscenes): name them in the rules when the core's cutscene player lands (the last enemy down, the win).

## In a headset and in a room

Through the eyes first: you stand where the player stands, on the arena's floor, looking wherever you turn your
head; the left stick walks, the right stick turns the game's look in 30-degree steps (the hero turns with it), the
trigger fires. The view follows the player by the comfort rules (it holds still, then glides after the player,
narrowed while it moves). The arena on a table second, and alone on a phone. Change the views in `src/xr.ts`, the
`xr({ views, follow })` lines; the look's sensitivity there mirrors the player block's (the kit's guide, rule 12).

## What is not here

- A hero seen from outside, a selector, a boss with a fall: route to the action template.

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices in `src/instance.ts` (a `GameInstance` subclass), and keep asset configuration
in `src/hostAssets.ts` and `src/main.ts`. A game must not re-implement boot or error handling.
