# Off-road time trial

## Goal

Tune the solo `templates/off-road` starter.

## Files you will edit

- `src/level.json`
- `trial.json`

## Steps

1. Tune wheel travel, springHz, dampingRatio and low-speed acceleration.
2. Move meshes with colliders; preserve gate order and safe recovery offsets.
3. Tune gripScale, countdownSeconds and limitSeconds.

## Verify

Run `npx vitest run templates/off-road` and build its guest. In the common player,
check slopes, jumps, camera collision, gate order, R/B/Reset recovery and best time.

## See also

- [Racing and vehicles](./racing-and-vehicles.md)
- [Start a game](./start-a-game.md)
