# Lantern Links

## What

An original nine-hole mini-golf template: you and three CPU golfers aim, charge
an oscillating power meter and putt across grass, sand and ice. Fewest strokes
wins. The base is `templates/third-person`, including its complete host page.

## When to use

Start here for arcade putting, mini-golf, original obstacle courses and scorecards.
Read GUIDE.md for the editing contract and AGENTS.md for the engine pieces.

## Install

From a normal installed engine checkout, run `npm run dev -w templates/golf`.
Use `npm run build -w templates/golf` for the wasm guest and host build, or
`npm run build:direct -w templates/golf` for a direct-mode host build.

## Minimal example

Click to start. A/D or mouse aims. Hold Space or the left mouse button to charge;
release to shoot. Wait for the ball to rest. Enter continues from a scorecard;
R restarts the course. Each golfer tees off once in slot order; then the farthest
unfinished ball goes next. Out of bounds adds one stroke and returns to the last
resting lie. A golfer reaching par + 3 picks up. Tied lowest totals share victory.

## API

| File                                       | Owns                                                              |
| ------------------------------------------ | ----------------------------------------------------------------- |
| index.html, src/main.ts                    | Host shell and packaged runHost call; choices in src/instance.ts. |
| src/game.ts                                | Gameplay assembly and controls.                                   |
| src/level.json                             | Engine obstacle placements.                                       |
| src/course.json                            | Nine hole names, pars, tees, cups, surfaces and waypoints.        |
| src/levels/index.ts                        | Validated level entry.                                            |
| src/actors.ts                              | GolfBall, golf bounds policy and rotating blocker.                |
| src/content.ts                             | Surface drag and CPU skill tables.                                |
| src/course.ts                              | Tee/cup/surface markers, floors, flags and safe resets.           |
| src/shots.ts                               | Meter, impulses, rest, penalties and distance ordering.           |
| src/mode.ts, src/state.ts                  | Four slots, nine rounds, phases, stroke totals and restart.       |
| src/hud.ts, src/camera.ts                  | HUD, scorecards, aim and ball views.                              |
| src/assets.json, src/hostAssets.ts         | The base's user-replaceable characters and asset resolution.      |
| gameable/host, scripts/                    | Direct/wasm plumbing.                                             |
| src/session.ts, src/online.ts, src/solo.ts | Retained host room plumbing; multiplayer is disabled.             |
| src/xr.ts                                  | Retained headset/tabletop views.                                  |
| tests/                                     | Command-driven real guest tests and routing validation.           |

Change hole content in course.json and tuning in content.ts. Keep asset references
as manifest IDs. Character selection uses char.hero and char.guide as in the base;
this base has no cast.json. No JSON settings patches are allowed by template.json.

## Gotchas

The course is turn-based and solo-first: three AIController slots stand in for
future room occupants. No speed-golf, spin, special shots, currency or persistent
progression is provided. Every visit begins fresh; the template never saves or
restores engine snapshots. CPU error uses the host seed. Fast balls cross cups;
slow balls within the cup trigger sink. Gameplay tests mirror host commands and gravity; an additional headless Jolt
test verifies actual moving-obstacle contact. Browser graphics still need playtesting.

No third-party art or trademarked layouts are included.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
