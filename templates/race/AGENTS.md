# Race kit

Edit `src/course.ts` for layout and tuning, `src/game.ts` for system order.
Round flow, placing, respawn, obstacles, walking and HUD use the SDK modules
composed in `src/modules.ts`. Guest code has no DOM, fetch or wall clock. Reset seat lanes in init;
reuse scratch storage in systems. Keep authority and predicted walking aligned.

Players use `char.p0` through `char.p11`, rotating Haruto, Abel and Noa (published characters on the production studio).
Keep `player.character(seat)`, `playerLook.ts`, `lookFromLink` and `lookSource`.
The page locks a remembered published look before joining a room. In the lobby,
Change explicitly leaves the room before returning to character selection.

Run `npm run build:guest`, then `npm run dev` (port 5199). A room page joins
`?room=CODE&rooms=http://localhost:8790`; without a room it runs Play Solo.
`npm test` drives the authority headlessly. Do not edit engine packages to
work around missing game features.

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

## Starting play

A title or start screen registers its Play with `onStart` from `gameable/host` in
page code. Play calls `startGame({ reason: 'player' })`; gameplay starts only
through that contract. Guest latches accept the `start` event in `ctx.events`
or use the persistent `ctx.started`. The sandbox and playtest agent call
`window.__gameable.startGame({ reason: 'capture' })` or `{ reason: 'playtest' }`.
An `onStart(({ reason }) => ...)` callback must skip pointer lock for capture
and keep audio permission optional. See the engine recipe `start-a-game.md`.

## Engine pieces

- `createMatchModule`: ready lobby, loading, countdown, race deadlines, results and new rounds.
- `createCheckpointModule`: course checkpoints, fall recovery and start resets.
- `createPlacingModule`: finish bounds, seat-order ties and frozen finishers.
- `createMatchHudModule`: private sound history, roster and race HUD publication.
- `createMoverModule`: course colliders, deterministic obstacles, platform carry and knockback.
- `createWalkJumpModule`: third-person walking, jumping and predicted player bodies.

The template uses these SDK modules with capsule and course prefabs; it currently
uses no premade actors. The page keeps character selection, rooms, scenery and HUD rendering.
Extend these; do not write your own checkpoints, places or round flow.

## Packaged host

`src/main.ts` calls `runSessions` from `gameable/game-host`. Keep room choices,
scene and HUD wiring in `src/instance.ts`; keep guest rules in `src/game.ts`.
Use `GameInstance.use()` for session resources and `leave()` to return to the
menu. The host awaits cleanup before rejoining, replaces the disposed canvas
and owns failure cards and recovery. Do not copy host boot or sandbox code.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
