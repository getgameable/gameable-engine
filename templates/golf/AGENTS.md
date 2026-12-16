# Golf template

Read the repository AGENTS.md and GUIDE.md beside this file. Keep gameplay in this
folder. Use public `gameable` imports in game code; the host retains the base's
workspace dependencies. Do not replace host start, physics, page/HUD, XR or wasm plumbing.

## The one rule

Aim, hold and release power, then wait for the ball to rest. Fewest strokes over
nine original holes wins. Out of bounds adds one; par + 3 picks up the ball.

## Engine pieces

| Piece                          | What it does here                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| GameMode / defineGameMode      | Owns four golfer slots, nine rounds and flyover/play/scorecard phases; start latch and results.        |
| GameState                      | Mirrors round, phase and final winning slots.                                                          |
| PlayerController / PlayerState | Human login, possession and negative stroke totals.                                                    |
| AIController / PlayerState     | Three mode-owned CPU slots possess manifest-selected golfers; golf shot choice is custom.              |
| TargetPoint                    | Each hole's tee marker, created from course.json.                                                      |
| TriggerSphere / onTrigger      | Cup candidate entry, with slow-speed capture in the shot system.                                       |
| TriggerBox                     | Authored surface region; its geometry selects the data-table rolling drag.                             |
| KillVolume                     | GolfBounds derives its box geometry and replaces destruction with last-rest reset and penalty.         |
| MovingPlatform                 | Kinematic crossing blocker.                                                                            |
| JumpPad                        | Ramp-like ball launch using the ball's Velocity component.                                             |
| PressurePlate + Gate           | A ball holds the plate to raise the gate for five seconds.                                             |
| MeshActor                      | Original course floors, flags and aim line.                                                            |
| camera.follow                  | Ball orbit, moving-ball follow and hole flyover.                                                       |
| defineDataTable                | Grass/sand/ice friction and three CPU skill rows.                                                      |
| GolfBall (new actor)           | Reusable dynamic Jolt sphere with Velocity and overlap eligibility; Projectile has the wrong lifetime. |
| GolfWindmill (new actor)       | Rotating kinematic blocker; no premade continuous rotator exists.                                      |

The human is slot 0; CPU slots are 1–3, owned by GolfMode. `onPostLogin` is the
replacement seam for room occupants, but this template advertises only one human
seat. CPU slots are mode-owned actors rather than fabricated network connections.
No running navigation is needed: golfers play from their balls, with custom shot
selection and seeded skill error.

## Edit map

| File                      | Change here                                                               |
| ------------------------- | ------------------------------------------------------------------------- |
| src/game.ts               | Game assembly, start gating and controls.                                 |
| src/level.json            | Engine obstacle placements.                                               |
| src/course.json           | Nine hole names, pars, tees, cups, waypoints and surface names.           |
| src/content.ts            | Surface deceleration and CPU skill.                                       |
| src/shots.ts              | Power meter, shots, rest, penalties and turn ordering.                    |
| src/mode.ts               | Four golfer slots, phases, scoring and restart.                           |
| src/course.ts             | Premade marker, sensor and floor construction.                            |
| src/camera.ts, src/hud.ts | Views and presentation.                                                   |
| src/assets.json           | User's hero and rival characters, inherited from the base (no cast.json). |
| tests/                    | Real guest loop with a command-driven mock host.                          |

Seed randomness in init from the SDK generator already seeded by env.seed(). Preserve fixed-step
behavior and preallocate scratch objects. Data tables hold content; avoid putting
content lists in the loop. Tests do not claim to replace browser/Jolt validation.
There is no currency or persistent progression, and no snapshot save/restore.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
