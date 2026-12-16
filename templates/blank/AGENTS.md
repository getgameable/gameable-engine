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

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
