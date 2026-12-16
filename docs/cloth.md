# The cloth

A studio character's clothes can move. When its package carries cloth (`cloth/`, written by the
studio's packer from the garment pipeline's output), the engine simulates the garment meshes in the
character's rig frame with the cloth runtime's solver, places the refit points on the cloth with a pass
of its own, skins the fill under the clothes, and draws the character's own rows under the garment at
opacity 0. A package without `cloth/` draws exactly as before. The aim is the Full build's body, cloth
and hair together; the hair is [its own page](./hair.md).

## What a game does

Nothing. The cloth comes with the character on both doors:

```ts
// gameable/three
const character = await loadGameableCharacter(renderer, url); // cloth: true by default
character.cloth; // { pieces, vertices, triangles, points, fill, hidden, ms, frames, reset(), setParams() } or null

// the bridge
createCharacterBridge({ engine, renderer, scene, extras: { cloth: true } });
bridge.entryOf(entity)?.cloth; // the same state, once the character is attached
```

`cloth: false` (the loader) or `extras: { cloth: false }` (the bridge) loads the character with its clothes
as captured. `cloth.ms` is the solver's and body's time on the last frame; `cloth.reset()` puts the garments
back at their dressed rest (after a teleport); `cloth.setParams()` takes the solver's own settings.

## What the package carries

| File                              | What it is                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `cloth/cloth.json`                | The manifest: the body, the pieces, the fill, the hidden rows, 16 check rows.                                             |
| `cloth/<piece>.json`              | The snapped garment mesh, as the garment tools write it (vertices, triangles, rest edges, bend pairs, the openings).      |
| `cloth/<piece>.anchors.bin`       | The refit points: the cloth triangle each rides, barycentric, offset, rotation and scale in the triangle's frame, colour. |
| `cloth/<piece>.ply` + `.bind.bin` | The same points as engine rows at the garment's rest, bound to the root: their colour and harmonics come from here.       |
| `cloth/body_under.glb`            | The under-clothes body, the package's skeleton: what the cloth collides with.                                             |
| `cloth/fill.ply` + `.bind.bin`    | The body fill under the clothes as engine rows, skinned by the rig like any row.                                          |
| `cloth/hidden.rows.bin`           | The character's own rows the garment replaces, ascending.                                                                 |

The studio's packer writes the folder after the package is assembled, from the garment pipeline's outputs
beside the job (the snapped garment, the refit points and their harmonics, the body, the fill, the rows);
`character.json`'s `cloth` names the folder and the counts, and `package.files` lists every file with its
hash, so a host serves them with the rest. The character's own rows stay as they are: the engine hides them
while the cloth is on, so a game without the cloth still has the character's clothes.

## How the engine draws it

1. **The cloth runtime as is.** Its solver, garment, body and gaussian code (as Fight Lab's bound copy
   carries it) is under `packages/character/src/cloth/vendor/`, unchanged but for the import path of
   three and its comments.
2. **The body from the rig.** The under-clothes mesh is posed every frame from the rig's skin matrices by
   joint name (its bones' world matrices are the skin matrices times their bind matrices), in the
   character's rig frame, never the world; the skin proxy and grid are built on it as in the garment tools.
3. **The cloth runtime's dressing and binding.** Each garment is pinned at the waist band, dressed with
   the runtime's `dress()`, then bound the runtime's way: the body reference (each particle's rest carried
   by the skin it sits on, a leg tube by the leg) and the material's damping and stiffness relative to it
   (Fight Lab's `cloth.ts`). No leash, no map the cloth runtime does not have; the shape memory only from
   a file's own map.
4. **The solver each frame**, in its order: the particles pick their skin against last frame's, the body is
   re-posed, the pins written, the solver stepped (the frame capped at 1/20 s), on its own thread (the
   engine's motion-sets pattern; in place where a page has no thread), the cloth one step behind the draw.
5. **The points on the card.** The cloth runtime's placement (the frame of each cloth triangle: the first
   edge, the normal, their cross; the face size kept within 10 % of rest; a crumpled triangle keeps its
   last frame) runs as two compute passes (`cloth_points.wgsl`) writing the centres and covariances of the
   refit points into the character's own sink rows after the character's: one sorted object, the colour
   and harmonics from the package's rows. The fill is ordinary rows, skinned by the deformation. The hidden
   rows are the character's records at opacity 0.
6. **The files must be this splat's.** The manifest's row count, every hidden row inside it, 16 check
   rows' rest centres within 0.1 mm; otherwise the character loads without the cloth and the console says
   why.
7. **Never on WebGL2.** The pass is a raw WebGPU compute pass; `cloth` is null there.

## What is not in yet

- **Body collision for the hair** stays off until the clean body lands; the cloth collides against the
  `body_under.glb` as the garment tools do.
- **A high kick tears the cloth**: the solver steps at about 25 ms on its thread on a desk, so a leg at 2 m/s
  moves 5 cm a step, more than the cloth's collision and tethers absorb (the garment tools ran it on a walk
  and a run). The step rate is the next thing; the hem under a lifted thigh (the cloth runtime's attachment on
  the hem band, or the copied-skin fill) waits on it.
- **The Full build with the cloth** is 2.25 M rows (its 1.78 M, 218 k of them hidden but still sorted, and
  468 k of the cloth's), at the edge of a desk's card at 960 x 1080; a level or a Quick build is well under.

## The lab

`examples/hair-lab` draws one character on either door with the hair and the cloth on or off
(`&cloth=0|1`), playing a clip, and measures the frame time, the hair runtime's and the cloth solver's
time (`window.__lab`); its `record(seconds)` captures the canvas at 60 fps.
