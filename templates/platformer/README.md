# Gameable platformer template

A third-person floating obstacle course: collect four stars and reach the mint flag.
Double jump, air dash, slide down walls and jump away. A ferry, rotating platform,
jump pad and midpoint checkpoint are ready to change. Falling respawns at the latest
checkpoint; the clock keeps running. Retry resets the course and keeps your session best.

```sh
npm install
npm run dev
npm test
npm run build
```

Keyboard: WASD/arrows move, mouse orbits, Shift sprints, Space jumps (press again for
the second jump or beside a wall), Q dashes in the air, R retries. Gamepad: left stick
moves, right stick orbits, A jumps, B dashes, Y retries. Touch: both sticks plus the
Jump, Dash and Retry buttons. Press Play before moving. Coyote time is 0.12 seconds;
jump buffering is 0.14 seconds. Dash lasts 0.16 seconds with a one-second cooldown.

| File                   | Purpose                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `src/game.ts`          | Speeds, jump height, camera and input actions                 |
| `src/level.json`       | Floating platforms, stars, checkpoint, pad, flag and kill box |
| `src/course.ts`        | Timer, finish, retry and reusable controller tuning           |
| `src/actors/course.ts` | Pickup reward and rotating platform composition               |
| `src/hud.ts`           | Stars, clock, session best, dash cooldown and controls        |
| `src/prefabs.ts`       | Player's character capsule                                    |
| `src/assets.json`      | `char.hero` casting and packaged arena scenery                |
| `src/main.ts`          | runHost configuration; custom hooks in src/instance.ts        |
| `tests/game.test.ts`   | Headless input and course rule tests                          |

Change the route in `src/level.json`. Add `Star` entries to increase the required count;
the goal automatically counts them. The checkpoint's position is the character's
centre at respawn, above the supporting platform. Keep the kill box above the scenery
floor and wide enough to catch falls. Use premade MovingPlatform, JumpPad,
CheckpointVolume and TriggerBox; Ferry and LaunchPad add fitted meshes to MovingPlatform and JumpPad; Spinner composes rotatingMovement with a kinematic box.

Tune movement in `src/game.ts` and the platforming options in `src/course.ts`.
Abilities belong to `createThirdPersonController` in the engine, not the course script.
Keep `char.hero` as the asset id when casting a person's character. No NPCs, quests,
combat or multiplayer are included. Best time lasts until the page reloads.

Direct development and the compiled guest use the same rules. `npm run build:guest`
builds the wasm component; `npm run build:direct` is available for host debugging.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
