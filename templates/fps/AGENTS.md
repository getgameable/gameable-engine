# AGENTS.md

## What this is

A playable first-person shooter built on Gameable Engine. It already works: a splat
arena, six enemies that chase and hit you, a hitscan rifle, medkits, a HUD and
a win condition. You are here to change it, not to finish it.

## The one rule

**Edit `src/level.json` for layout and `src/game.ts` for movement rules.**
For game-specific behaviour, read `src/actors/ArenaEnemy.ts` or
`src/actors/Medkit.ts` and add an actor with `defineActor`. The weapon lives in
`src/systems/weapon.ts`, enemy AI in `src/systems/enemyAI.ts`, medkit collection
in `src/systems/pickups.ts`, and the HUD in `src/hud.ts`.

**Never edit anything under `node_modules/gameable/`.** If the game cannot be
written without an engine change, say so and stop — that is a missing feature,
not a workaround.

## Look the game up first

Asked for a specific game or genre? Run `npx gameable games find "<the request>"` first and build from the card it
names (`games/<id>.md`: rules, controls, HUD, look, `build_with`). This template is a start, not the spec. On
`weakMatch`, say what no card covers.

## Build with the engine's actors first

Before writing a system, check premade actors/components (`llms-actors.txt`, `gameable actors`):
PlayerStart, TargetPoint, Pickup, Interactable, Door, HingedDoor, SlidingDoor, DoubleDoor, AutomaticDoor,
Gate, TrapDoor, LevelDoor, Lever, PressurePlate, Spawner, triggers and volumes, MovingPlatform, Projectile,
GameMode/PlayerState/PlayerController, AIController with navigation and senses,
audioComponent, particleEffect, worldWidget/worldText.
Vehicles: WheeledVehicle + vehicleMovement presets; PlayerController + bindVehicleInput; AIController followRacingLine/chaseVehicle.
Races: createCircuitRace + CheckpointVolume mode 'lap'; VehicleGripVolume and defineProjectile effects for items.
Use the built-in cameraArm chase camera; see docs/recipes/racing-and-vehicles.md.
Doors: place a kit door from the level file; do not build a door system. Locks: `lockedBy` + an inventory item;
levers/plates: `opensWhen` + `toggledBy: 'signal'`. React with onOpened/onPassed/onTravel; check with isDoor().
Place in `src/level.json` (level file); code only what's new. Derive via `defineGameMode` / `defineAIController` / `definePlayerController` / `defineActor`; don't re-implement.
Score, lives, match flow: GameMode + PlayerState; HUD: `matchSummary()`; input: PlayerController `playerTick(self, input)`.

## Hard rules

1. **`src/game.ts` and the gameplay files it imports run inside the wasm guest.**
   `main.ts`, `instance.ts`, `hostAssets.ts`, `testHooks.ts` and `xr.ts` stay in the browser. No
   DOM, no `fetch`, no `Date.now()`, no `Math.random()` (use `ctx.rng`). The
   only way out is a command, and the facades on `ctx` build those for you.
2. **No allocation in a system.** Systems run sixty times a second. Hoist your
   vectors and your query term arrays to module scope and mutate them. A `{ x,
y, z }` literal inside a loop is a frame spike later.
3. **Assets are string ids.** `'sfx.shot'`, never a path and never a URL. A new
   asset is an entry in `src/assets.json`, nothing else.
4. **Import `three/webgpu`, never bare `three`** — and game code should not
   import three at all.
5. **Seed randomness from `ctx.rng`.** Module-level state is frozen into the
   wasm component at build time, so anything mutable must be reset in
   `defineGame({ init })`. Every system here has a `resetX` for that reason.
6. **`hud.set` compares one level deep.** A nested object mutated in place
   looks unchanged and is never sent. `src/hud.ts` shows the pattern: keep a
   flat mirror, rebuild the model only when it actually changed.
7. **Arena actors carry the `arena` tag.** Place actors in `src/level.json`;
   destroy them and their components through `destroyActor`. Player spawning
   uses `PlayerStart`; `GameMode` possesses the player through `PlayerController`
   and disables respawn to preserve the single-life arena.
8. **Turning and aiming are the SDK's: never write rotation math.** `setYaw`, `faceToward`,
   `yawToward`, `yawRotation` (a spawn's rotation), `camera.set` then `camera.lookAt` (aim at a
   point), `quatFromYawPitch`. A hand-written quaternion or `atan2` gets a sign wrong silently;
   look the helper up first.

## Headset and room

The game opens in a headset through the eyes and on a phone with the arena on a
table (`src/xr.ts`; the kit's guide, rule 12). To
change the view, change `views` there; to move the table's size, `numbers`.
Prove it with `tools/xr-emu` (`run-vr.mjs`, `run-ar.mjs`) before a device.

## Commands

| Command                | Does                                                       |
| ---------------------- | ---------------------------------------------------------- |
| `npm run dev`          | Vite dev server, direct sandbox: your TypeScript, no build |
| `npm test`             | Headless gameplay tests through `gameable/test`            |
| `npm run build`        | Guest component + production bundle                        |
| `npm run preview`      | Serve the production build                                 |
| `npm run build:direct` | Production bundle with the direct sandbox, for debugging   |

`npm run dev` and `npm run build` run the same game. If they behave
differently, that is an engine bug — report it rather than working around it.

## Where to look next

- `README.md` — what the template contains and how to change it.
- The recipes in the engine docs: add a weapon, add an enemy, change the level,
  add a HUD element. Each one is at most two files.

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

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
