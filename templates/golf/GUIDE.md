# The golf template: the guide for the agent

Read `docs/kit/GUIDE.md` first for the shared standards. The README beside this
file says how to run it and which files carry the rules.

## When a brief routes here

Mini-golf or arcade putting: aim, choose power, shoot, let the ball roll and sink
it in few strokes. One human plays nine original holes against three CPU golfers.

## The one rule

Fewest total strokes wins. A ball outside the course returns to its last resting
lie with one penalty stroke. At par + 3 it is picked up. Every golfer takes a tee
shot, then the farthest unfinished ball plays next; ties use slot order.

## What it carries ready-made

- Dynamic Jolt balls, a hold/release oscillating power meter, rest detection and cups.
- Nine holes, surface regions for grass/sand/ice, a moving crossing, rotating
  blocker, JumpPad launch and PressurePlate-controlled Gate.
- GameMode rounds and phases, scorecards versus par, seeded CPU shot error,
  ball orbit/follow and a short flyover at each hole's start.
- The third-person host's start contract, manifest-selected user characters,
  direct/wasm sandbox, badge, audio unlock and XR plumbing.

## What a game customises

| File                      | Change                                                               |
| ------------------------- | -------------------------------------------------------------------- |
| src/level.json            | Engine obstacle placements.                                          |
| src/course.json           | Original hole layouts, par, surfaces, cup and AI waypoint positions. |
| src/content.ts            | Surface drag and CPU accuracy/power.                                 |
| src/game.ts               | Controls and system assembly.                                        |
| src/shots.ts              | Stroke cap, rest threshold, penalty, shot speed and meter timing.    |
| src/mode.ts               | Match slots, phases and scores.                                      |
| src/course.ts             | Floor and sensor construction.                                       |
| src/hud.ts, src/camera.ts | Scorecard, power and camera.                                         |
| src/assets.json           | Replace hero/rival manifest assets with the user's characters.       |

The sample floor builder uses ten-metre-wide, twenty-metre-long elevated lanes.
Keep tees at the lane's near end and cups inside its footprint, or change the
builder and safe bounds together. `waypoint` is used by CPU golfers on obstacle
holes while they are behind the midline. Add new surface IDs to the data table
before referencing them in course.json.

## In a headset and in a room

The base's over-shoulder and tabletop views remain in `src/xr.ts`. Keyboard/mouse
is the advertised input; tailored touch/motion swing input needs adaptation.

## What is not here

Online simultaneous shots, full club flight/spin, running stamina, battle rules,
18 holes, shops and persistence. Do not imply those exist because a golf card
mentions them. All character art and hole layouts must be original or user-owned.

## Starting play

The host registers `onStart` and calls `startGame({ reason: 'player' })` from its
Play click. Captures use `window.__gameable.startGame({ reason: 'capture' })`.
Gameplay uses `ctx.started`; capture skips pointer lock and audio is optional.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
