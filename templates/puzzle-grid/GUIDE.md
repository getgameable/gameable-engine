# Change the puzzle

- `src/rules.ts`: pure, deterministic puzzle rules and generation. `toggle`
  defines the cross; `act`, `undo`, `solved` and `nextLevel` define the loop.
  Change this module first for another grid rule and extend its tests.
- `src/game.ts`: premade MeshActor board, collision picking with
  `hitUnderCursor`, fixed `createTopDownCamera`, cursor, pooled visuals and HUD.
  All scene actors are allocated in init. Roots move while their components
  remain attached. The muted backing supplies each block's collider, and the
  mint slab shows an on light. Pink sphere marks the selected cell.
- `src/main.ts` and `src/instance.ts`: runHost configuration, lighting, Jolt, unlocked input and
  the standard Play/startGame contract. This is host code, not game rules.
- `src/assets.json`, `public/*.gltf`: blank's existing CC0 cubes and spheres.
  Assets are named by id in game code; add manifest entries for new art.
- `settings.json`: game name and engine capacity. `template.json`: routing.
- `scripts/build-guest.mjs`: standard CLI guest compiler. `vite.config.ts`:
  standard Gameable Vite plugin. `index.html`: token-styled page and Play.
- `tests/rules.test.ts`: adjacency, edges, reversibility, undo, progression,
  deterministic generation and independent GF(2) solvability checks.
- `tests/game.test.ts`: real guest/input lanes and scripted host ray hits.
  Covers start gating, click/tap, keyboard, gamepad, win, undo and Next.

Controls: click/tap a tile; arrows + Space; gamepad D-pad + A. U/B undoes;
N/Y advances a won board. Touch Undo/Next uses the pink/mint blocks below the
board. Each press counts once; held keys do not repeat moves. Selection clamps
at board edges. A board pauses after winning so undo remains useful.

For a larger maximum board, update MAX_SIZE and capacity, then adjust board
spacing, the tray and camera framing in game.ts. Update metadata and tests.
The camera deliberately keeps a fixed focus and distance for the authored
maximum layout, with a wider vertical field of view in portrait windows. Bounds prevent touch
drag pan; equal minimum/maximum camera distance prevents pinch zoom.

Visual checks: run the page, press Play, click the top-left block and verify a
three-tile cross changes. Undo must restore the board. Try touch and a gamepad,
resize to portrait, solve a board and advance. Verify every block remains
visible and pickable and the cursor stays unlocked. Headless tests use a
scripted raycast and do not replace this browser check.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
