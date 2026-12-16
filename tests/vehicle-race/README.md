# Authoritative vehicle race fixture

This isolated scene composes SDK pieces with real Jolt physics. It leaves
`templates/race` unchanged. Round 2 fixes the three engine bugs found by this
authoritative integration slice and includes client standings acceptance.

`game.ts` loads `level.json`: a closed spline, four lap-mode gates, two PlayerStarts,
a road and BlockingVolume walls. Cars use WheeledVehicle, PlayerController with
bindVehicleInput, four AIControllers with offset followRacingLine requests, and one
unregistered police car using chaseVehicle. createCircuitRace owns all three-lap
progress and standings. The only new actors compose scene/spline and box/BlockAll
components; neither adds behavior. `weapons.ts` copies the vehicles reference recipe.

There is no fixture suspension, collision solver, gate crossing, lap accounting,
standings sorting, pursuit policy, or custom weapon effect. The test driver uses
SDK computeDrive and spline queries to generate player input outside the guest.
Test actions call normal reset/weapon APIs inside a guest system. They never inject
ray hits or award gates directly.

## Validation

Dependencies were installed in `/tmp/eng-vslice/repo`, a scratch copy of this checkout.

| Command                                | Result                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npx vitest run tests/vehicle-race`    | 2 files; 8 tests passed; no TODOs                                                                         |
| `npx vitest run packages/sdk`          | 201 files passed, 1 skipped; 1,225 tests passed, 1 skipped; both `save.test.ts` files included (11 tests) |
| `npx vitest run packages/physics-jolt` | 21 files; 223 tests passed                                                                                |
| `npx vitest run packages/net`          | 97 files; 724 tests passed                                                                                |
| `npx vitest run packages/wasm-host`    | 49 files; 455 tests passed                                                                                |
| `npm run typecheck`                    | Passed: workspace TypeScript build and all 27 example/template apps                                       |
| `npx tsc -p tests/vehicle-race`        | Passed; separately covers this fixture                                                                    |
| `npm run docs:llms`                    | Passed; all budgets met, including full corpus 358.7 KB / 360 KB                                          |
| `npm run docs:lint`                    | Passed: 221 markdown files, 29 package READMEs, 19 bundles                                                |

The package suites were run together, then the complete SDK and net suites were
rerun after the publication regressions were resolved. The arena collider in the
checkout is a Git LFS pointer; its real 2,888-byte asset was fetched into scratch
with read-only access and its SHA-256 verified before the green net run.

The additional unmodified-root `eslint tests/vehicle-race` check fails to parse
TypeScript: the root ESLint configuration assigns no TypeScript parser to root
`tests/**/*.ts`. The fixture passes its separate TypeScript check and is Prettier-formatted.
No commit or push was made.

## Evidence

Seed 7; fixed timestep 1/60 s; room rows 20 Hz; two headless clients at 60 Hz;
zero configured loopback delay or loss; vehicle prediction disabled. The authority
runs the real guest runtime in direct mode with production ServerAdapter, vehicle
bridge and ServerHost raycasts. Multiplayer uses EngineRoomGame, Room and the
existing LoopbackRoomServer/TestPage helpers, with replica-only client pages.

- Player plus all four rivals finish three laps after 4,164 solo ticks (69.4 simulated
  seconds, including 240 initial neutral player-input frames). Eleven standings
  orders occur; immutable finish places are distinct.
- Police close to 3.61 m from the player. This includes the neutral start; it is not
  evidence of catching an already moving player around every circuit bend.
- The recipe rocket hits through a real raycast and slows a rival from 15.74 to
  9.14 m/s on the following readback. The rocket is destroyed and does not repeat
  its impulse. The encounter is staged with resetVehicle/driveTowards so the shot
  has a clear lane.
- The oil recipe is dropped by a stationary donor ahead of an already moving car.
  On identical turn input, minimum grip changes from 1 to 0.15. Summed wheel slip
  over 69 observed turn frames increases from 17.96 to 43.13; these are sums of
  dimensionless tyre slip, not metres. The resulting trajectories diverge by
  approximately 5.13 m while still over the road.
- A human car earns a lap and gate, falls below LevelSettings.killHeight, and
  returns near its stored gate with both progress values intact. Circuit module
  reset clears the roster; snapshot restore restores its progress. This does not
  claim a full room/host restart test.
- An AI racer earns a lap and gate, falls below KillHeight, returns through the
  engine circuit respawn with that progress intact, then finishes all three laps.
- The SDK's real Jolt test drives on an elevated BlockingVolume floor, crosses a
  TriggerBox sensor and stops against a BlockingVolume wall. Explicit profile
  tests cover Vehicle masks on solid profiles and sensor flags on overlap profiles.
- Both clients receive identical typed standings, including an earned lap. A late
  join receives full standings while progress is held unchanged; its revision
  matches the first client's. Publication tests verify unchanged-state suppression,
  roster removal, restore and full state for a newly added consumer.
- Two clients send driving input and receive both chassis replicas, changing wheel
  quaternions and their own cameras. The 20 Hz chassis rows produce more than 90
  distinct interpolated poses during 180 client steps. This checks headless pose
  interpolation and camera delivery, not rendered camera smoothness.
- A real client completes a lap through a scripted gamepad, a second client joins
  and sees its car, then a held-seat reconnect preserves the entity and earned lap.

Both clients measure **2 frames from input to authority controls** and **11 frames
from input to visible movement**. The latter includes acceleration to a 5 cm
movement threshold and replica interpolation; it is not pure network transit time.
These measurements cover only the stated loopback schedule, not internet latency.

Performance numbers are printed as JSON by the tests. Guest cost times the direct
runtime tick. Solo host cost includes command application, Jolt stepping and body
readback. Room host cost is the room-step elapsed time minus measured guest time,
including forwarding and replication; it excludes client rendering and flush waits.
These are shared-machine wall-clock measurements, not QuickJS/Wasm benchmarks.

| Run                             | Guest mean / p95 (ms) | Host mean / p95 (ms) | Max total commands | Max car inputs |
| ------------------------------- | --------------------- | -------------------- | ------------------ | -------------- |
| Solo, 4,164 steps               | 1.983 / 5.763         | 1.391 / 4.212        | 133                | 6              |
| Two clients, 191 measured steps | 2.971 / 8.325         | 2.785 / 9.052        | 13                 | 7              |

The two-client test enforces an explicit **256 total commands per frame** fixture
ceiling and one input command per car (seven). The engine currently exposes no
configurable total guest-command cap. Multiplayer measurements exclude its startup
warm-up; the solo maximum includes startup. Both clients report zero bad frames.

## Engine fixes and remaining scope

1. **Standings replication is implemented.** createCircuitRace publishes full
   `circuits[id]` models with revision-on-change through the existing player HUD
   transport used by createMatchHudModule. This already supports replica delivery
   and full state for late joins, so no new network protocol is needed.
   `circuitStandings(adapter.hudModel, id)` is the typed client reader, documented
   in the module catalog and vehicles reference. A two-client/late-join test
   asserts it. Custom HUDs must compose their model in
   one publisher, as with the match HUD module; a separate `hud.set` replaces it.
2. **Premade solids block Vehicle.** The shared legacy default body mask now
   includes `user4`, fixing BlockingVolume, primitive walls/floors and door leaves
   consistently. The course mover module's explicit floor/obstacle masks also
   include Vehicle. BlockAll and other blocking profiles already lower Vehicle
   correctly and now have explicit regression coverage. Overlap/trigger bodies
   retain their sensor flags. The fixture keeps its existing BlockAll road;
   the engine regression separately verifies a BlockingVolume floor and wall.
3. **AI fall recovery is implemented.** KillHeight and KillVolume route registered
   vehicle pawns through race.respawn regardless of controller, preserving laps,
   last accepted gate and bounded occupancy retry while resetting vehicle state.
   Unregistered player vehicles keep the checkpoint/PlayerStart path; AI vehicles
   reset at their saved spawn pose. Ordinary non-vehicle kill behavior is retained.

All three reported engine gaps are fixed. Remaining validation scope follows.

No rendered browser capture, visual smoothness review, full host restart,
Wasm build of this fixture, or RTT/jitter/loss sweep was performed. Wheel poses
already travel as component transform rows; this fixture adds no telemetry stream
or client physics. Competitive vehicle prediction remains the separate milestone.
