# Top-down click adventure

One of your characters explores a small dungeon from above. Click the floor to
walk along a navigation path, hold to keep changing the destination, or click a
guardian to approach and attack. Defeat all four guardians, open the chest, then
click the mint exit tile. Reload after victory or defeat to start another run.

```sh
npm run dev
npm test
npm run build
```

Run these in this template directory after installing the engine workspace.
The host preserves the base's direct/wasm sandbox and sample character loading.
Pointer lock is disabled, including after Play. Play follows the engine's
`onStart` / `startGame` contract.

| Device       | Controls                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| Mouse        | Click ground to walk; hold to track the cursor; click enemy to approach and attack; click chest/exit to use        |
| Keyboard     | Q/E rotate, WASD/arrows pan, R resume hero follow, F use a nearby chest                                            |
| Mouse camera | Wheel zoom, middle-button drag pan                                                                                 |
| Touch        | Tap to order/use/attack, drag pan, pinch zoom                                                                      |
| Gamepad      | Left stick move relative to the camera, A approach/attack/use the nearest target within 3 metres, R3 resume follow |

Panning intentionally releases follow; R/R3 restores it. Touch drag and pinch
never issue walking orders. The HUD repeats the controls and displays health,
remaining guardians, treasure and hover target. Mint squares mark destinations;
a pink square highlights hovered guardians, the chest and the exit.

## Files

- `src/game.ts`: click selection, target approach, combat cadence, win/loss, camera and HUD.
- `src/actors/Dungeon.ts`: CharacterActor hero, sensing guardians and AIController brains, MeshActor chest with interaction hook.
- `src/level.json`: floor, low walls, centre divider, nav bounds and modifiers, four enemies and brains, chest and exit.
- `src/levels/index.ts`: names the main level for the inherited host shell.
- `src/assets.json`: `char.hero` remains the person's character slot; `char.enemy` uses the same reusable sample rig. Mesh ids refer to the existing starter cube assets copied into `public/`.
- `src/main.ts`, `instance.ts`, `hostAssets.ts`, `session.ts`, `physicsOptions.ts`: runHost configuration and page choices.
- `src/xr.ts`: inherited optional tabletop view; screen pointer/touch/gamepad controls are the supported gameplay controls.
- `src/testHooks.ts`: inherited browser test hooks.
- `tests/game.test.ts`: headless input tests using the actual guest and Jolt query bridge.
- `scripts/build-guest.mjs`: builds the QuickJS WebAssembly component.

## Change the game

Tune player and enemy melee cadence/damage in `game.ts`'s `rules`. Guardian hit
points live in `Dungeon.ts`; their senses and AI movement are premade components.
The hero uses `characterMovement` with a 4 m/s walk speed. Use SDK `faceToward`
for facing; keep the character animation intent in `presentation`.

Move actors in `level.json`. The flat NavigationBounds grid uses explicit
NavigationModifier footprints matching each blocking mesh plus character
clearance. Update both when changing walls or the chest. Every collider has a
visible mesh scaled to its dimensions. The centre divider demonstrates routing
around obstacles. The exit is a visible, low tile; click within reach after
clearing the guardians and taking treasure.

Replace `char.hero` in the manifest with the person's exported character; retain
its rig configuration. Game code refers only to asset ids. No new binary assets
are required. This starter has one hero and no equipment system, skill trees,
procedural levels, multiplayer or run persistence. Template routing metadata
lists these limits honestly.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
