# Editing the top-down click starter

This is a working single-player click-to-move dungeon. Read `README.md` for the
file map and controls, then `GUIDE.md` for extension points. Preserve the genre's
controller while adding content.

- `src/game.ts` wires `defineGame`, initialization and system order.
- `src/state.ts` owns shared run state and the pursuit order timer.
- `src/pointer.ts` handles hover, click/hold orders, target selection, markers and gamepad movement.
- `src/combat.ts` handles pursuit, attack range/cooldowns, kills, enemy hits and win rules.
- `src/hudModel.ts` presents character animation and dirty HUD snapshots.
- `src/camera.ts` creates and updates the SDK top-down rig.
- Edit `src/level.json` for layout and `src/actors/Dungeon.ts` for game actors.
- Leave `src/testHooks.ts` as the host's existing test bridge.
- Use `hitUnderCursor`, `simpleMoveTo` / `stepMoves`, `createTopDownCamera`, `CharacterActor`, `characterMovement`, `AIController` and `senses`. Never implement picking or path following here.
- **Do not declare `player.camera`.** The top-down rig owns the frame camera; a player camera would override it.
- **Never request pointer lock.** Keep `pointerLock: false` and touch `sticks: 'none'` in the page.
- Preserve `char.hero` as the person's character slot. Assets in guest code are manifest ids.
- Every solid floor/wall/prop and every goal has a visible mesh id. Flat navigation uses modifiers matching blockers plus 0.4 m clearance.
- Tap orders on release. Touch drag/pinch only manipulate the camera. Pan breaks follow; R/R3 restores it. Gamepad A acts on the nearest target within 3 m.
- Camera controls: Q/E rotate, wheel zoom, WASD/arrows or middle drag pan. Left click moves or attacks, hold updates destination. Left gamepad stick moves directly.
- Guest code imports only `gameable`, and has no DOM or network access. Browser setup imports public `gameable/*` subpaths.
- Reset mutable module state in init. Allocate scratch during init, reuse it in systems, and rebuild nested HUD records only when values change.
- UI follows root `STYLE.md`. Reuse the inherited tokens and existing asset palette.
- Never edit node_modules. Add reusable engine capabilities to the SDK with tests when explicitly authorized by the engine task; ordinary game edits stay here.

Run the template tests on the final files, app typecheck and guest build. Keep
mouse, touch and gamepad cases when changing input. Tests use real Jolt queries
through the engine's test helper; no renderer is needed.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
