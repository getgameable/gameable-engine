# Off-road time trial

## What

A solo 4x4 time trial over an open field with a hill, ramp, bumps and shallow
ditch. Cross hill, ridge and ditch gates in order, then return through START
in its forward direction. Mint posts mark each gate. Beat the 180-second limit
and your best completed attempt in the current session.

## When to use

Start here for off-road driving, checkpoint circuits and timed vehicle challenges.
The base is `examples/race-modular`; walking, obstacle movers and room flow have
been replaced with SDK vehicle and circuit pieces. `templates/race` is unchanged.

## Install

```sh
npm create gameable my-trial -- --template off-road
cd my-trial
npm install
npm run build
```

Open the resulting immutable bundle in the common Gameable player (see
`examples/play/README.md` in the engine checkout). This script-only template has
no custom page or `src/main.ts`; the common player owns Play, input, rendering,
character selection and the default HUD. For just the component, run
`npm run build:guest`.

## Minimal example

Press Play. After three seconds the clock and driving unlock. W/S or up/down
accelerates, reverses and brakes; A/D or left/right steers. Space handbrakes and
Control brakes. R recovers at the last accepted gate; the timer keeps running.
On a gamepad use the left stick to drive, reverse and brake; B recovers.
On touch use the left stick and the Reset button. After finishing or timing out,
R / B / Reset starts another attempt and countdown. Best time survives retries.

## API

- `settings.json`: input/help and common-player configuration.
- `trial.json`: countdown and time limit.
- `src/level.json`: four ordered gates, the 4x4 tuning, terrain boxes and loose soil.
- `src/game.ts`: level class registration, possession and `bindVehicleInput`.
- `src/trial.ts`: countdown, clock, recovery, retry and default HUD model.
- `tests/off-road.test.ts`: input, ordered crossings, recovery, finish and timeout.

The player owns `char.p0` through the common player's cast pipeline. The marshal
at the start uses that character id. Replace characters through cast/manifest
configuration, never asset URLs inside the guest.

## Gotchas

Solo only: multiplayer, vehicle prediction, ghost replay and rivals are not
included. Best time is session-local. Vehicle acceleration models low gear pull
without a gearbox simulation. Loose soil uses existing timed `VehicleGripVolume`
areas with a long lifetime. Recovery parks the chassis and snaps its chase arm.
Headless packed-body tests verify commands and rules, not terrain traversal in Jolt.
