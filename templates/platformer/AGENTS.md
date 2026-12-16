# AGENTS.md

## What this is

A complete single-player 3D platformer. Collect every star and reach the flag; falling
respawns at the midpoint checkpoint. The timer continues through falls. Retry resets
stars, the checkpoint and timer while preserving the best time for this session.

## The one rule

Edit `src/level.json` for layout and `src/game.ts` for movement rules. Controller
ability tuning and course flow are in `src/course.ts`; the HUD is `src/hud.ts`.
Use the SDK's `createThirdPersonController(undefined, options)` for double jump,
air dash, wall slide/jump, coyote time and buffering. Do not rebuild those abilities.

## Premade pieces

MovingPlatform carries riders, Ferry and LaunchPad add fitted meshes to MovingPlatform and JumpPad; Spinner composes rotatingMovement, JumpPad launches,
CheckpointVolume owns respawn points and TriggerBox owns kill/finish transitions.
Star derives from PickupActor and changes only its reward. Keep the player's
`char.hero` manifest id so the studio can cast a person's own character.

## Hard rules

Guest code imports only `gameable`; host plumbing uses public subpaths. No DOM,
Date.now or Math.random in guest code. Reset mutable module state in init. Hoist
scratch vectors; no allocation in frame loops. Assets use manifest ids. Use SDK
facing/camera helpers. Never edit node_modules or the engine to customize a game.

## Controls and start

Keyboard: WASD/arrows, mouse, Space twice or at a wall, Q air dash, Shift sprint,
R retry. Gamepad: sticks, A jump, B dash, Y retry. Touch: sticks and Jump/Dash/Retry.
HUD help must stay accurate when bindings change. The inherited host registers
onStart; Play calls startGame. Capture skips pointer lock. ctx.started gates play.

## Verify

Run npm test, npm run build:guest and npm run build:direct. Headless tests assert
input produces movement and cover pickups, checkpoint respawn, pads, platforms,
finish, retry, timer and best time. Best time is session-only, not persistent storage.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
