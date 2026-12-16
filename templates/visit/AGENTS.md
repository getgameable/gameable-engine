# AGENTS.md

## What this is

A character's page built on Gameable Engine: the character stands in its place,
greets whoever visits, and talks. It already works for any character the
studio exports. You are here to give it jobs — a quest, a shop counter, a quiz,
a dance on request — not to finish it.

## The one rule

**Edit `src/game.ts`** (placements: `src/level.json`, its first actor stays the
visited character, entity 1). It holds the rules (`rules`: views, distances, the show
routine, the life clips) and everything the character does and when. The page
tells it what happens as short status lines on the character's conversation
channel (the table at the top of the file) and it answers with the camera,
clips, gaze, facing, `character.say` and `conversation.command`.

| File                  | What lives there                                                          |
| --------------------- | ------------------------------------------------------------------------- |
| `src/game.ts`         | The rules and the behaviour. Start here.                                  |
| `src/visit.ts`        | The input contract: the exporter's parameters. Add a field here.          |
| `src/main.ts`         | Engine host configuration; choices and status lines in `src/instance.ts`. |
| `src/stage.ts`        | The place or the white world. Rarely.                                     |
| `src/thingFraming.ts` | Pure object framing; the thing page uses `src/instance.ts`.               |
| `src/talk.ts`         | The conversation relay, microphone and lip-sync. Rarely.                  |
| `src/controls.ts`     | A tap on the floor (hangout); every other touch is the engine's.          |
| `src/page.ts`         | The controls: the one-press talk button, typing, dock, waveform.          |
| `src/ui.ts`           | The controls as the rest of the page sees them.                           |

**Never edit anything under `packages/`.** If the page cannot be written
without an engine change, say so and stop.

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
Place in `src/level.json` (level file); code only what's new. Derive via `defineGameMode` / `defineAIController` / `definePlayerController` / `defineActor`; don't re-implement.
Score, lives, match flow: GameMode + PlayerState; HUD: `matchSummary()`; input: PlayerController `playerTick(self, input)`.

## Hard rules

1. **`src/game.ts` runs inside the wasm guest.** No DOM, no `fetch`, no clock,
   no `Math.random()`. The only way out is a command; the facades build them.
2. **No allocation per step.** Parse status lines only when they arrive; reuse
   the module-level vectors.
3. **Reset every module-level variable in `init`.** The wasm build freezes
   module state into the binary.
4. **A new thing the page must tell the game is a new status line.** Send it
   with `talk.tell('<key>:<value>')` in `src/instance.ts` and read it in
   `status()` in `src/game.ts`. Document it in the table at the top.
5. **A new input from the studio is a new field in `src/visit.ts`**, with a
   query parameter and a JSON field, same-origin addresses only, and a test in
   `tests/visit.test.ts`.
6. **Never show a vendor or pipeline name on the page.**
7. **A cutscene only when the person asks for one, never by default.**
   `cutscene.play` in the SDK (`docs/cutscenes.md`).
8. **Turning and aiming are the SDK's: never write rotation math.** `setYaw`, `faceToward`,
   `yawToward`, `yawRotation` (a spawn's rotation), `camera.set` then `camera.lookAt` (aim at a
   point), `quatFromYawPitch`. A hand-written quaternion or `atan2` gets a sign wrong silently;
   look the helper up first.

## Recipes

- **A reaction to a word** (dance when someone says "dance"): in `update`, on
  an `input` event whose text matches, `play('ual_dance', 6)`. Only clips the
  rig carries play; the rest are skipped.
- **Another start view**: add an entry to `rules.views` (shares of the head
  height) and its name to `VIEW_ALIASES` in `src/visit.ts`.
- **A routine for the show**: edit `rules.show`, `[clip, seconds]` in order.
- **Talking only in one spot**: in `attend`, set `near` from the visitor's
  distance to that spot instead of to the character.

## Headset and room

Life-size in a headset, on the visitor's floor on a phone, talking carried on
(`src/xr.ts`; GUIDE rule 13). Prove a change with `tools/xr-emu` first.

## Commands

| Command         | Does                                                    |
| --------------- | ------------------------------------------------------- |
| `npm run dev`   | Dev server on port 5188, the game run as TypeScript     |
| `npm test`      | The contract and the rules, headless                    |
| `npm run build` | The game compiled to a wasm component + the page bundle |

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
