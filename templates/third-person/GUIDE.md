# The third-person template: the guide for the agent

Read `docs/kit/GUIDE.md` first (the default standards and the rules); this page says what this template is for and
what it carries. The README beside this file says how to run it and what each file is.

## When a brief routes here

A hero walking a world, seen over the shoulder, to explore, talk to people and pick things up; a door to open; no
fights as the game's point. The routing questions are in `templates/ROUTING.md` (question 4).

## What it carries ready-made

- The camera-arm camera the walls push in, the locomotion blend (idle / walk / run / jump / fall) on the physics
  walker, interactables and trigger volumes, two people to talk to with dialogue, chests, a key, a door.
- Touch from the core: both thumb sticks, a tap interacts, a double tap jumps.
- The badge; the sound unlock; with the studio's packages in the manifest: the own idle, the life, the light copy on
  phones, loading by order.

## What a game customises

- `src/game.ts` (the rules block: speeds, the camera's distance and height, ranges; the spawns) and `src/prefabs.ts`;
  `dialogue.json`; the arena in `assets.json`.
- The camera's numbers may come from the core's play camera rule (`playCameraFor`) when the hero is an exported
  character with measures.
- Moments (cutscenes): name them in the rules when the core's cutscene player lands (the door opening, the escape).

## In a headset and in a room

Over the shoulder first: you stand 1.6 m behind the hero's right shoulder, on the hero's floor; the left stick
walks it, the right stick turns the game's look in 30-degree steps (the hero turns with it), the trigger is the
click. The view follows the hero by the comfort rules (it holds still, then glides after the hero, narrowed while
it moves). The arena on a table second, and alone on a phone. Change the views in `src/xr.ts`, the
`xr({ views, follow })` lines; the look's sensitivity there mirrors the player block's (the kit's guide, rule 12).

## What is not here

- A selector of heroes, enemies that hit back, a boss: route to the action template.

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
