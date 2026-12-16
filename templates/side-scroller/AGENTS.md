# Side-scroller template

A single-player 2.5D platformer, copied from third-person with a fixed side camera.
Run right, collect sparks, avoid or stomp two sentries, pull the lever and reach
the goal. Three lives; falls and touch damage respawn at the last checkpoint.
The checkpoint is the mint strip at X=23. Losing all lives ends the round.

## Files and changes

- `src/game.ts`: horizontal controller, double jump, camera bounds, checkpoint, goal and HUD.
- `src/level.json`: floor, gaps, premade JumpPad, MovingPlatform, SoftPlatform, pickups, lever and door.
- `src/prefabs.ts`: engine CharacterPawn with characterMovement locked to Z=0; keep `char.hero` for the person's cast.
- `src/enemy.ts`: sentry patrol ranges, harmful touch and stomp bounce.
- `src/rules.ts` and `src/state.ts`: life loss, respawn and round state, reset during init.
- `src/assets.json`: reuse the base character manifest; no new binaries required.
- `src/main.ts`: runHost configuration; `src/instance.ts` owns page choices; level actors own collision.
- `tests/game.test.ts`: headless input and rule tests.

## Controls

Keyboard: A/D or left/right arrows run; Space jumps, then jumps once more in air.
S or down arrow + Space drops through a soft platform. E pulls the lever.
Gamepad: left stick runs; A jumps; down+A drops; X interacts.
Touch: left stick runs; double tap jumps; down+double tap drops; tap interacts.
The camera follows automatically; pointer lock is unnecessary.

## Run and verify

`npm install`, `npm run dev`, `npm test`. `npm run build:guest` builds the same
rules into the wasm guest; `npm run build` also bundles the page.

## Agent rules

Use premade engine actors before writing behaviour. Edit layout and rules here;
never edit node_modules. Game code imports only `gameable`, uses manifest ids,
SDK facing helpers, deterministic state and preallocated per-frame scratch.
SoftPlatform is axis aligned and supports the SDK solver; ordinary host
character controllers pass through it. No wall jump or multiplayer is supplied.
Follow STYLE.md tokens for UI. Play uses the shared startGame/onStart contract;
the guest waits for ctx.started. Test capture does not request pointer lock.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
