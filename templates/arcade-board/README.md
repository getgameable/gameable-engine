# Lantern Lanes — arcade board

## What

An original solo maze chase with a fixed overhead camera. Gather every light,
turn ahead of junctions, and outlast four watchers. A power light makes them
vulnerable for six seconds; eating one sends it home. Clear the board to start
a faster wave. Three lost lives end the run.

**The one rule:** change the grid, the data tables and one rules module. Keep
host work in the page and game rules in the guest.

## When to use

Small arcade boards: maze chase first; fixed shooters, brick breakers,
traffic crossings, falling blocks and bomb grids after replacing their rules.
The other families are adaptation starting points, not selectable demo modes.

## Install

From the repository root, run `npm install`, then
`npm run dev -w templates/arcade-board`. The Vite page supports direct mode;
`npm run build -w templates/arcade-board` builds the WebAssembly guest too.
The action host's character fallback lets it run without exported packages.

## Minimal example

Press any key or Play. Use arrows or WASD to turn. Press early: a blocked turn
stays buffered until the next junction where it is legal. The open side
passage wraps to its other edge. After GAME OVER, press any key or Again.

## API

| File                                            | What it owns                                             |
| ----------------------------------------------- | -------------------------------------------------------- |
| src/game.ts                                     | Guest composition, input, framework state, fixed camera  |
| src/level.json                                  | # walls, . lights, o power lights; home and tunnel cells |
| src/content.ts                                  | Reward, speed and timetable data tables                  |
| src/rules.ts                                    | Maze step, targeting, lives and wave clear               |
| src/grid.ts                                     | Parsing, neighbors and allocation-free route search      |
| src/cast.json                                   | Characters from the user's exports                       |
| src/main.ts, instance.ts, assets.ts, loading.ts | runHost choices, loading and character bridge            |
| src/room.ts                                     | Host board drawing; wall colliders belong to the guest   |
| src/hud.ts, ui.ts                               | HUD model and page controls                              |
| src/save.ts                                     | Versioned localStorage high score                        |
| tests/                                          | Headless real guest-loop and routing tests               |

To make a **fixed shooter**, keep the board view and score/lives shell; change
level data to lanes, tables to formations and fire cadence, and replace
`rules.ts` with formation motion plus the SDK Projectile/Spawner pieces.

For a **brick breaker**, change the level to brick cells, tables to brick
health/rewards, and `rules.ts` to paddle movement and swept ball rebounds.

For a **crossing game**, change the level to road/river lanes, tables to
traffic/log schedules, and `rules.ts` to discrete hops, carrier motion and
safe goal checks. Replace the walker motion wiring in `game.ts` when needed;
reuse the host, cast, fixed camera, framework mirrors and HUD.

## Gotchas

Only the high score survives a visit. The key contains `arcade-board` and
`saveVersion:1`; malformed or mismatched versions start fresh. Storage denial
still allows play. Active runs never resume. Wave 3 and later share one speed
tier. Watchers use cell-exact BFS rather than the nav controller, because
contact and wrapping require shared cells. See `AGENTS.md` for the engine
pieces and `GUIDE.md` for the adaptation workflow.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
