# AGENTS.md

## What this is

A playable third-person adventure built on Gameable Engine. It already works: a splat
arena, a hero on a collision-aware follow camera, two people to talk to, two
chests, a locked door, a key, and a win condition. You are here to change it,
not to finish it.

## The one rule

**Edit `src/level.json` for layout and `src/game.ts` for movement rules.**
For game-specific behaviour,
read `src/actors/Chest.ts` or `src/actors/Npc.ts` and add an actor with an
`onInteract` hook. Dialogue lives in `src/dialogue.json`; player views live in
`src/systems/players.ts`; the HUD and quest notices live in `src/hud.ts` and
`src/systems/quest.ts`.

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

## Engine pieces used here

`createTimers` from `gameable` owns one quest-notice slot per seat in
`src/systems/quest.ts`. Each seat steps its clock only while it has a hero;
changing heroes cancels the old notice. Notice durations retain their rounded
frame count, and a nonpositive count leaves the notice visible.

## Hard rules

1. **`game.ts` and everything it imports run inside the wasm guest.** No
   DOM, no `fetch`, no `Date.now()`, no `Math.random()` (use `ctx.rng`). The
   only way out is a command, and the facades on `ctx` build those for you.
   `main.ts` and the host files it imports (`hostAssets.ts`, `instance.ts`,
   `session.ts`, `online.ts`, `solo.ts`, `testHooks.ts`) stay in the browser.
2. **No allocation in a system.** Systems run sixty times a second. Hoist your
   vectors and your query term arrays to module scope and mutate them. A `{ x,
y, z }` literal inside a loop is a frame spike later.
3. **Assets are string ids.** `'sfx.key'`, never a path and never a URL. A new
   asset is an entry in `src/assets.json`, nothing else.
4. **Import `three/webgpu`, never bare `three`** — and game code should not
   import three at all.
5. **Seed randomness from `ctx.rng`.** Module-level state is frozen into the
   wasm component at build time, so anything mutable must be reset in
   `defineGame({ init })`. Every system here has a `resetX` for that reason.
6. **`hud.set` compares one level deep.** A nested object mutated in place
   looks unchanged and is never sent. `src/hud.ts` shows the pattern: keep a
   flat mirror, rebuild the model only when it actually changed.
7. **Arena actors carry the `arena` tag.** A made-world load destroys those
   placements and their components through `destroyActor`. Player inventory
   uses seat ids; actor hooks run on the authority.
8. **Turning and aiming are the SDK's: never write rotation math.** `setYaw`, `faceToward`,
   `yawToward`, `yawRotation` (a spawn's rotation), `camera.set` then `camera.lookAt` (aim at a
   point), `quatFromYawPitch`. A hand-written quaternion or `atan2` gets a sign wrong silently;
   look the helper up first.

## What draws, and what does not

The hero and both NPCs are drawn by `gameable/assets/aosrig_v0.glb`: one skinned
114-joint GLB with `idle`, `walk`, `run` and `wave` in it, declared in
`src/assets.json` with `rig: { backend: 'skinned' }` and named by the
`character` field of a prefab. Four commands drive it:

- `spawn-character` — names a manifest id; the host loads the GLB, clones it and
  drops the placeholder capsule.
- `set-character-state` — `src/systems/locomotion.ts` sends the hero's state and
  velocity every frame, and the host blends idle/walk/run from the velocity.
- `set-expression` — `src/systems/dialogue.ts` sends an ARKit-52 vector per
  line. The skinned rig has no blendshapes, so this is recorded and warned about
  once; `?gnm=1` gives the guide a face that uses it.
- `look-at` — a gaze target per line. The neck and head turn towards it.

Facing is not a command: `src/systems/locomotion.ts` writes `Transform.q*` for
the hero, and `src/level.json` places NPCs at their authored
yaw. **Yaw 0 faces `+Z`.**

They are all asserted in `tests/game.test.ts`, and the host keeps the last
animation intent per entity on `adapter.animationOf(entity)`.

## Headset and room

The game opens in a headset over the hero's shoulder and on a phone with the
arena on a table (`src/xr.ts`, the `xr({...})` block; the kit's guide, rule
12). To change the view, change `views` there; to move the table's size,
`numbers`. Prove it with `tools/xr-emu` (`run-vr.mjs`, `run-ar.mjs`) before a
device.

## Commands

| Command                | Does                                                        |
| ---------------------- | ----------------------------------------------------------- |
| `npm run dev`          | Vite dev server, direct sandbox: your TypeScript, no build¹ |
| `npm test`             | Headless gameplay tests through `gameable/test`             |
| `npm run build`        | Guest component + production bundle                         |
| `npm run preview`      | Serve the production build                                  |
| `npm run build:direct` | Production bundle with the direct sandbox, for debugging    |

¹ With `features.multiplayer` on, Play Solo's authority runs the **built** guest
even under `npm run dev`: run `npm run build:guest` first and after every rule
change. The page warns when `build/guest/` is older than `src/`.

`npm run dev` and `npm run build` run the same game. If they behave
differently, that is an engine bug — report it rather than working around it.

## Where to look next

- `README.md` — what the template contains and how to change it.
- The recipes in the engine docs: add an interactable, add NPC dialogue, tune
  the follow camera, add a locomotion state. Each one is at most two files.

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

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
