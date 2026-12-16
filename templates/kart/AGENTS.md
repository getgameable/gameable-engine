# Kart kit

Edit `src/content.ts` for tuning, `src/level.json` for the route and boxes,
`src/game.ts` for system order. Guest code imports only `gameable`: no DOM,
fetch, wall clock or host physics. Reuse scratch records in systems; random
skill/lateral offsets are sampled only in init from the env-seeded `ctx.rng`.

The one rule: compose the engine's pieces before adding game policy. Never
replace vehicle integration, steering, lap validation or finish ranking.

## Engine pieces

| Piece                                | What it does here                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| WheeledVehicle + vehicleMovement     | Four-wheel chassis, suspension, drift handling and traction.                                                              |
| PlayerController + bindVehicleInput  | GameMode's seat 0 possesses the player kart; WASD, Space and Control.                                                     |
| GameMode / GameState / PlayerState   | Login, countdown, racing, results and restart lifecycle.                                                                  |
| AIController + followRacingLine      | Five seeded rivals follow sixteen TargetPoints with pace/offset variation and use items.                                  |
| createCircuitRace + CheckpointVolume | Three ordered forward laps, live positions, finish order and fall recovery.                                               |
| cameraArm                            | Vehicle's built-in heading-following chase camera.                                                                        |
| TriggerBox + createTriggers          | Authored boost pad and one boost per vehicle entry, including AI.                                                         |
| VehicleGripVolume                    | Infield traction loss and temporary dropped slicks.                                                                       |
| PickupActor                          | Base pickup sensor, spin component, props and state for vehicle item boxes.                                               |
| defineProjectile                     | Straight, swept effect-only bolt; impulse and timed grip loss on hit.                                                     |
| defineDataTable                      | Class stats, drift charge thresholds/durations and per-position item weights.                                             |
| prefab + character bridge            | Manifest cast drivers follow chassis transforms; procedural seating fits their skeleton to the seat, grips and footrests. |

New derived actors: `MintKartMode` supplies grid/seat hooks to GameMode;
`MintItemBox` extends PickupActor because base pickups only accept player
entities and consume a custom reward even when a slot is full. Its tick therefore
checks all vehicle slots before starting the respawn clock;
`MintBolt` supplies the projectile impact effect. There is no new movement actor.

The race base has no cast.json. This kit adds `src/cast.json` to label its six
manifest character ids; `assets.json` provides their sources. The inherited
picker/`?look=` overrides only the local driver's source. Never replace a user's
published character with a hard-coded hero. Passenger transforms copy the car
rotation and mark the transform dirty; the chassis owns turning.

## Starting play

The page uses the packaged host's direct/wasm loader and keeps the race base's
manifest, configs and guest build script. Its on-foot prediction, obstacles and
room menu are replaced by a solo vehicle HostLoop and custom HUD bridge.
Play calls `startGame({ reason: 'player' })`, registered with `onStart`;
the guest waits for `ctx.started`. Capture/playtest can call
`window.__gameable.startGame({ reason: 'capture' })`. Pointer lock and audio
permission are optional. R in results advances the GameMode phase to restart.

## Checks and limits

Use `npm test`, `npm run build:guest` and `npm run dev`. No saved progression,
engine snapshot restore, local multiplayer or online prediction is promised.
Use the cards for rules and feel; keep names, art and track layouts original.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
