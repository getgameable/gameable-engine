# ADR 0021: 2D mode runs on Jolt locked to the XY plane, not on a second physics engine

- **Status**: Accepted
- **Date**: 2026-10-22
- **Plan**: `specs/2026-10-22-2d-mode.md`

## Context

Roadmap block 2 asks for a 2D mode: sprites, tilemaps with collision, 2D physics, an
orthographic follow camera and pixel-art rendering, usable by an agent and checkable
headless. The physics choice decides the most, because physics is wired through every
layer: the `physics-query` host import, the character controller (`move-character`),
contacts, the room server that runs physics in Node (ADR 0018) and the generic player.

Two candidates:

1. **Box2D v3 as wasm**, a second physics module for 2D games.
2. **Jolt, already in the engine, with bodies constrained to a plane.**

Evidence gathered on 2026-10-22:

- `jolt-physics@1.1.0` (the pinned version) exposes `EAllowedDOFs_Plane2D` and the single
  translation and rotation bits in its typings (`node_modules/jolt-physics/dist/types.d.ts`;
  observed). `packages/physics-jolt/src/world.ts` already sets `mAllowedDOFs` for
  `flags.lockRotation`, so the plane is one more case of an existing path (observed).
- The Jolt runtime is already downloaded by every game: `jolt-physics.wasm.wasm` is
  2,021,569 bytes plus a 964,712-byte loader (observed, file sizes in `node_modules`).
  `box2d3-wasm@5.2.0` is 1,336,016 bytes unpacked on npm (observed with `npm view`;
  unpacked size, which includes every build it ships, not the bytes a page would fetch).
  As long as Jolt stays loaded, Box2D is added on top of it, not instead of it.
- The room server builds Jolt worlds in Node workers and its capacity is bounded by
  Jolt's per-world memory (ADR 0018, `specs/measurements/2026-10-02-headless-rooms-per-core.md`).
  A second engine means a second server path, a second memory profile and a second
  replication story.
- Determinism: clients never simulate physics in a room (ADR 0018), so cross-machine
  bit-exactness is not required by the netcode. A single player game is deterministic
  per machine for both engines under the fixed step (ADR 0016). Box2D v3 documents
  cross-platform determinism as a design goal (inferred from its public docs, not
  measured here); that matters only for lockstep or rollback, which the engine does not do.

## Decision

2D physics is Jolt with every dynamic and kinematic body created with
`EAllowedDOFs_Plane2D` (rotation locked too when `flags.lockRotation`), switched on by
`physics.plane: "xy"` in the game's `settings.json`. Character bodies (Jolt's
`CharacterVirtual`, which has no DOF mask) get their z velocity zeroed and their z
position held on the plane by the host. Tile collision is fixed box bodies built from
greedy-merged solid tiles, through the existing `add-body` command.

The rest of 2D follows the same principle, so the WIT contract does not change:
sprites and tilemaps are new manifest asset types the host draws; sprite clips play
through `set-anim`, frames and tint through `set-material-param`; the orthographic camera
is the existing `camera-state.projection` field, now honoured by the host.

## Consequences

- A 2D game costs no new bytes for physics, runs in the room server unchanged, and every
  physics query, contact and character command works as in 3D.
- Jolt is a 3D engine: 2D-specific features Box2D has out of the box (one-way platforms
  through pre-solve, chain shapes, 2D joints) must be built on Jolt's contact callbacks
  when a game needs them. They are deferred from the first slice.
- A 2D game still downloads Jolt's ~2 MB wasm. Revisit with a `physics: "box2d"` feature
  module (ADR 0017) if 2D-only bundles must shrink for phones, or if a 2D genre needs
  joints or one-way platforms at a scale the Jolt workarounds do not hold. That would need
  a measured page-weight and room-memory comparison first.
- Collision depth: tile boxes are 1 unit deep on z, so nothing in the plane can slip past
  them in z even if a body drifts.
