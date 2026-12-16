---
'@gameable/sdk': minor
'@gameable/physics-jolt': minor
'@gameable/wasm-host': minor
'gameable': minor
---

Add collision setup and character-movement collision. Body components and prefab bodies take
`collision: 'Pawn' | 'BlockAll' | 'Trigger' | ...` (channels, responses and default profiles, lowered onto
layer/mask/sensor); `fitBox`, `fitSphere`, `fitCapsule` and `fitKDop` fit simple collision to mesh vertices;
`spawnTileColliders` merges a tile grid into the fewest boxes. The `characterMovement` component handles character movement (capsule sweeps, sliding, step-up, floors, slopes, pawns that block pawns), driven by the
third-person controller or `addMovementInput`; `gridMovement` steps tile by tile for top-down and creature-RPG games.
The host's `shapeCast` now filters an excluded entity's body inside Jolt (a sweep starting inside its own body used to
miss), and `overlapShape` reports the deepest contact point and real depth instead of the body centre.
