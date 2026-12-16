# Arcade board template

Read the repository AGENTS.md and `GUIDE.md` before editing.

## The one rule

Keep exact grid rules in `src/rules.ts`, content in `src/content.ts`, and the
maze in `src/level.json`. Guest code imports only `gameable`; the host owns
DOM, assets and storage. Use cast ids, never a particular character.

## Engine pieces

| Piece                            | What it does here                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| GameMode / LanternMode           | Owns the solo seat, match lifecycle and saved run state; wave and run phase mirror onto mode state. |
| GameState                        | Publishes framework waiting, playing and ended state.                                               |
| PlayerState                      | Seat score; lives and record in its saved state.                                                    |
| PlayerController / possess       | Routes seat 0 to the cast hero, so later room work has a seat boundary.                             |
| CameraActor / setViewTarget      | Fixed overhead board view, with no follow camera.                                                   |
| BlockingVolume                   | Static wall colliders matching every # cell.                                                        |
| abilities / defineEffect         | Refreshable six-second vulnerability with maze.vulnerable tag.                                      |
| defineDataTable                  | Wave speeds, scatter/chase durations and pickup/eating rewards.                                     |
| characterBody / character bridge | Draws cast packages with the action host's sample fallback.                                         |
| LanternWalker (new actor)        | Combines a nonblocking character presentation and ability effects for a logical grid walker.        |
| Light grid store                 | One pellet flag per cell, collected exactly once; avoids one actor per dot.                         |

`AIController.moveTo` follows physics-sampled nav paths with an acceptance
radius, rather than exact cell ticks or wrapped edges. The built-in
`gridMovement` reserves occupied/destination tiles and uses tap-to-turn
movement; watchers must share player cells and cross the same edge to make
contact. The tiny grid-step rules use a preallocated breadth-first search
including tunnels instead. No new movement engine or actor registry is added.

## Files and edits

| File                                         | Change it for                                            |
| -------------------------------------------- | -------------------------------------------------------- |
| src/game.ts                                  | Composition, inputs, fixed view, framework mirrors       |
| src/rules.ts                                 | Buffered turns, targeting, contact and wave rules        |
| src/grid.ts                                  | Grid validation, adjacency, preallocated navigation      |
| src/content.ts                               | Timetable, speed tiers, rewards, power duration          |
| src/level.json                               | Original layout, spawns, home cells, tunnel rows         |
| src/cast.json                                | User character packages and display names                |
| src/main.ts, instance.ts, assets.ts, room.ts | runHost choices, asset resolution and board presentation |
| src/hud.ts, ui.ts, save.ts                   | Guest model, host controls, versioned record             |

Keep changes inside this template. No per-frame object/array construction;
initialise scratch once. Do not add currencies without inventoryComponent.
New reference variants need their own rules and tests; the maze demo does not
claim to implement the whole family. Keep all branding and layouts original.

## Verify

Run `npm test` for the headless tests and `npm run build` to compile the guest and the page.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
