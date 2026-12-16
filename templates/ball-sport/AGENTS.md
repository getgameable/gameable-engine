# AGENTS.md

## What this is

Lantern Court is an original solo 3v3 street football match: one human and two
AI teammates play three AI opponents. Pass into space, charge a shot, tackle,
and finish ahead after two halves. The third-person host, Jolt, characters,
start contract, direct/wasm sandbox and XR plumbing are retained.

## The one rule

**Edit `src/level.json` for placement and `src/game.ts` for match tuning.**
Keep possession transitions in `src/possession.ts`; change football decisions
in `src/rules.ts` and role content in `src/state.ts`. Never edit engine packages.

## Files

| File                | Change here                                                |
| ------------------- | ---------------------------------------------------------- |
| `src/game.ts`       | Half length, kickoff delay, tie break; initialization      |
| `src/level.json`    | Pitch, goals, boundary boxes, athletes, nav grid, camera   |
| `src/possession.ts` | Pick-up, spring dribble, directional pass, shot, tackle    |
| `src/rules.ts`      | GameMode extension, goals, kick-ins and resets             |
| `src/pitch.ts`      | Data-table goal frames and pitch line decoration           |
| `src/state.ts`      | Data-table formation roles and fixed roster lanes          |
| `src/tactics.ts`    | Role targets, marking, passing and shooting decisions      |
| `src/controls.ts`   | WASD aim, actions, possess switching and camera            |
| `src/hud.ts`        | Score bug, clock, possession, power and banners            |
| `src/actors.ts`     | Athlete and dynamic ball composition                       |
| `src/assets.json`   | Character and environment manifest ids                     |
| `src/main.ts`       | Packaged runHost call; choices in src/instance.ts          |
| `tests/`            | Real guest-loop tests with a command-integrating mock host |

## Engine pieces

| Piece                         | What it does here                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| GameMode (`StreetMatch`)      | Team names, phased kickoff/half1/half2, team scoring, sudden death and restart            |
| GameState / PlayerState       | Match clock and winners; human seat's team membership                                     |
| PlayerController / possess    | Seat 0 controls the selected athlete, switching releases its previous athlete to AI       |
| AIController / moveTo         | Five active bot controllers navigate; a sixth waits until the initial human switches away |
| BlockingVolume                | Solid court deck at y=4, above the placeholder obstacles                                  |
| NavigationBounds              | Flat court navigation grid                                                                |
| TriggerBox / onTrigger        | Goal mouths and four out-of-bounds volumes watch only the ball                            |
| CameraActor / camera.lookAt   | Broadcast camera tracks ball x; C selects a closer athlete view                           |
| defineDataTable               | Defender, support and striker formation/chase content                                     |
| characterBody                 | Cast athletes walk with Jolt character collision                                          |
| sphere / physics.applyImpulse | Dynamic, CCD-enabled ball and dribble/pass/shot impulses                                  |
| worldText / actorWidgets      | Team and athlete labels above the cast                                                    |
| MeshActor                     | Original pitch lines and goal frames                                                      |
| New `StreetAthlete` actor     | Minimal possessable cast walker, without adventure dialogue or pickup logic               |
| New `StreetBall` actor        | Dynamic sphere opts into trigger watches; no premade actor combines these needs           |

## How to change it

The ball uses a spring impulse to stay at the possessor's feet. All changes of
owner belong in the possession module. Aim a pass with the last movement
heading; the teammate with the best direction dot product receives the kick.
Hold Space up to one second, then release for a stronger shot. Q has a one-second
cooldown even on a miss. A loose low ball is claimed within 1.1 metres.

Teams are one-based engine ids. Bot roster lanes are a solo tactical roster,
not fake network seats. To add real seats, increase capacity and replace the
appropriate AI possession through GameMode login; the shipped manifest promises
one seat only. No persistence, currency or engine snapshots are needed.

## Hard rules

Guest code imports only `gameable`. Host code keeps the base's package wiring.
Assets cross the boundary as string ids. Mutable state resets in init; no
randomness is used. Preallocate vectors and roster lanes; only dirty HUD updates
format a new model. Turn with SDK helpers. Preserve optional audio and pointer
lock; capture starts via `window.__gameable.startGame({ reason: 'capture' })`.

The base has no `cast.json`: `char.hero` and `char.guide` in `assets.json` are
its character substitution points. All six athletes use those ids. Replace
their manifest entries with the user's exports; do not hard-code an identity.

## Verify

Run `npm test` for the headless tests and `npm run build` to compile the guest and the page.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
