# Party arena: the guide for the agent

## What it is

Lantern Shuffle is a five-round party game for one player and five bots. It keeps
the third-person template's host, assets, camera, sandbox and XR plumbing.

## The one rule

Compose the engine's actors. Keep real seat flow in GameMode and bot competition
in the template roster. `seatFor` is the future room swap point; roles stay private.

## Files you will change

| Change                                              | File                                  |
| --------------------------------------------------- | ------------------------------------- |
| Rules and controls                                  | src/game.ts and src/rules.ts          |
| Round count and phase durations                     | src/mode.ts                           |
| Minigame text, difficulty, points and tile schedule | src/content.ts                        |
| Arena placement                                     | src/level.json and src/arena.ts       |
| Competitors and seat replacement                    | src/roster.ts                         |
| Bot goals                                           | src/bots.ts                           |
| HUD text and podium                                 | src/hud.ts                            |
| Your character assets                               | src/assets.json and src/hostAssets.ts |

## How to change it

Change the rotation table's next links when reordering minigames.
Give it the same lobby, timed round, results hooks. Award points once when leaving
the active round. Add behavior to the appropriate premade actor before introducing
a class. Keep content in tables and preallocate scratch for fixed-step work.

Change the original arena freely; never copy reference-game maps, characters or
branding. Replace the manifest's char.hero and char.guide with the user's cast;
the base has no cast.json. Keep the Play start latch and capture-safe pointer lock.

For a room adaptation, replace bot roster entries with real seats through
seatFor, then supply each real participant's input/body/private HUD. Do not expose
all roles in a shared match summary. The current roster is intentionally solo.

## Verify

Run `npm test`. Tests drive the same guest loop as the
wasm game, with a small fake host integrating requested character velocities.
They cover start, both minigames, round transitions, points, final standings and
restart. Browser rendering and Jolt remain host responsibilities.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
