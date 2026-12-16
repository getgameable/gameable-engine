# AGENTS.md

## What this is

An action game built on Gameable Engine: heroes chosen from a row on turntables,
a room with its physics, enemies that rise and strike, the blows through one
hook, a play camera from the hero's own measures. It already plays end to end.
You are here to make it a game of your own: your heroes, your rooms, your
enemies, your rules, your words. Read `GUIDE.md` beside this file and
`docs/kit/GUIDE.md` (the kit's guide: the default standards and the rules)
before writing a line.

## The one rule

**Edit `src/level.json` for layout and `src/game.ts` for movement rules.**
For game-specific behaviour, read `src/actors/Hero.ts` or `src/actors/Soldier.ts`
and add a small actor with `defineActor`. The cast lives in `src/cast.json`;
the page choices (`src/instance.ts`) send status lines through the engine host.
GameMode supplies the controller; choosing a cast member possesses its actor,
and `restartPlayer` uses the level's PlayerStart on selection and retry.

| File                     | What lives there                                                             |
| ------------------------ | ---------------------------------------------------------------------------- |
| `src/level.json`         | Layout, PlayerStart, encounter spawners, trigger volumes and goal.           |
| `src/actors/`            | Game-specific cast, selector and soldier actors.                             |
| `src/game.ts`            | The rules and the moments. Start here.                                       |
| `src/cast.json`          | The heroes and their packages. Change a folder here, nothing else.           |
| `src/systems/hits.ts`    | THE HIT HOOK: the damage, then the core's `character.hit`. Never a reaction. |
| `src/systems/enemies.ts` | The chase and strike; Spawner owns where soldiers rise.                      |
| `src/systems/hero.ts`    | The hero's walk, attack, fall and retry; the play camera.                    |
| `src/systems/select.ts`  | The selector. Rarely.                                                        |
| `src/room.ts`            | The room's meshes and static bodies. Replace for your own room.              |
| `src/main.ts`            | runHost configuration; choices in `src/instance.ts`.                         |
| `src/page.ts`, `hud.ts`  | What crosses between the page and the game. Add a line here.                 |

**Never edit anything under `packages/`.** If the game cannot be written without
an engine change, say so and stop.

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

1. **`src/game.ts` and `src/systems/*` run inside the wasm guest.** No DOM, no
   `fetch`, no clock, no `Math.random()`. The only way out is a command; the
   facades build them.
2. **No allocation per step.** Reuse the module-level scratch objects.
3. **Reset every module-level variable in `init`** (`resetState`, `resetHits`,
   `resetHud`): the wasm build freezes module state into the binary.
4. **A blow goes through `applyHit`**, nowhere else: the damage, then the core's
   `character.hit` on the character's physics body. No hurt clips, no position
   nudges, no sinking into the floor, no hand-keyed staggers.
5. **Walking is the core's locomotion group.** Never pick a clip from the shared
   library for walking or running; the clips are locomotion packs supplied later.
6. **Cutscenes are available on request, never by default.** The moments show a
   card; `cutscene.play` only when the person asks (`docs/cutscenes.md`).
7. **Never a character's numbers in code**: heights, head positions, joint names
   beyond the house clip names. The page reads them from the character and
   sends them (`frame:`, `play:`).
8. **Never a vendor or pipeline name on the page.**
9. **Ready only when seen in motion**: `node scripts/record.mjs` on the desk and
   as a phone, and a look at the strips, before anything is called done.
10. **Turning and aiming are the SDK's: never write rotation math.** `setYaw`, `faceToward`,
    `yawToward`, `yawRotation` (a spawn's rotation), `camera.set` then `camera.lookAt` (aim at a
    point), `quatFromYawPitch`. A hand-written quaternion or `atan2` gets a sign wrong silently;
    look the helper up first.

## Recipes

- **A second fight**: place another TriggerBox and Spawner pair in `src/level.json`;
  connect its named trigger to the encounter rule.
- **A stronger enemy**: an actor beside `src/actors/Soldier.ts` with more health
  and a bigger strike; the hit hook is the same.
- **A boss**: a package in the manifest (`src/hostAssets.ts`), an actor, and `'big'`
  blows from it; its death is a moment (`rules.momentBossFell`).
- **Another room after the doors**: build it in `src/room.ts` along the route
  (toward -Z) and move the exit TriggerBox and goal in `src/level.json`.

## Headset and room

The game opens in a headset and on a phone with the heroes, then the room, on
a table (`src/xr.ts`; the kit's guide, rule 12). To
change the view, change `views` there; to move the table's size, `numbers`.
Prove it with `tools/xr-emu` (`run-vr.mjs --press Enter`, `run-ar.mjs`) before
a device.

## Commands

| Command         | Does                                                    |
| --------------- | ------------------------------------------------------- |
| `npm run dev`   | Dev server on port 5183, the game run as TypeScript     |
| `npm test`      | The rules, headless                                     |
| `npm run build` | The game compiled to a wasm component + the page bundle |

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
