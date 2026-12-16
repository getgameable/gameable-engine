# gameable/world

## What

A world package (one folder with a `world.json`:
[the format](../../docs/concepts/worlds.md)) loaded and made playable.
`world()` is the `EngineModule` that puts one in the engine: the place as
points or as a mesh (or a plain white world for a thing made by itself), its
collision as one solid body, the sky from its panorama, its light, every loose thing
drawn where the package placed it, as its model or as its points, as a body
that can be pushed, the place's loop and each thing's own sound on a real
knock. It keeps the list of things
up to date as they move and answers what a page, a character or game code
asks: find by words, what is near, where to stand.

## When to use

Your game's world was made rather than modelled: a maker turned a picture or a
sentence into a package and the game should be playable in it at once. For a
bare capture with no things in it, [`gameable/splat`](../splat/README.md) and
a collider are enough.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { audio } from 'gameable/audio';
import { createEngine } from 'gameable/core';
import { physics } from 'gameable/physics';
import { splat } from 'gameable/splat';
import { world } from 'gameable/world';

const engine = await createEngine({
  canvas,
  manifest,
  modules: [physics(), audio(), splat(), world()],
});
engine.start();

const made = await engine.get('world').load('worlds/forgotten-attic/');
const trunk = engine.get('world').find('the trunk');
if (trunk) console.log(made.list.name, trunk.position, engine.get('world').standFor(trunk));
```

Game code asks the same with no call to the host, through the SDK's `things`
facade, once `createWorldBridge` is wired
([the recipe](../../docs/recipes/load-a-made-world.md) shows it).

## API

- `world(options?)` — the module; `id` is `'world'`, `order` 10 (after
  physics). `settle: true` lets things drop on load; `motion` tunes how a
  knock is told.
- Service, `engine.get('world')`: `load(address, { lite, thingCopies,
placeForm, thingsAs, maxTextureSize, roomVolume, onProgress })` resolves when
  the world is playable (`complete` when the sounds are in too),
  `drawThingsAs('mesh' | 'splat' | 'record')` and `thingsAs` (the loose things
  as their models, as their points, or each as the package says; a form's
  files come in the first time it is asked for), `unload()`, `current`,
  `things`, `find(words)`, `near(point, radius)`, `standFor(thing, from?)`,
  `limit(x, z, velocity)`, `push(thing, impulse)`, `move(thing, point)`,
  `reset(thing?)`, `labels` (each thing's name and box, a page's switch),
  `lightGain`, `onNotice(listener)`, `breakThing(thing, { parts, kick })` (a
  thing in pieces). For a thing with moving parts:
  `setJoint(thing, joint, value)` and `jointOf(thing, joint)` (degrees for a
  hinge, held to the joint's limits); for one that drives (a `motorbike` or a
  `monowheel`): `drive(thing, throttle, right, brake)`, `speedOf(thing)` and
  `rideSpeed` (its top speed);
  for one with rider spots: `rideOf(thing)` (its spots as objects, in the
  shape the character bridge's `seat` takes) and `present(alpha)` (the things' drawing put where
  it stands this frame, for a reader ahead of the module's own update).
- `jointMatrix(joint, value, out)`, `orderParts(parts)`, `axleRise` and
  `travelFor` — a joint's move as a matrix, the parts parent first, and a
  wheel's rise turned into its arm's angle and back. `spotFrame(spot)` and
  `jointsOver(parts, joints, part)` — a rider spot's own frame, and the joints
  that move a part.
- `current.light` — the place's suns and surrounding light in the shape the
  character bridge's `lighting.set` takes.
- `current.points` — how many loose things come as points, how many points
  that is, and `inPlace`: whether they are drawn inside the place's own points.
- `createWorldBridge({ world, events, characters? })` — the world to game code:
  `world-event`s (`loaded` with the list, `hit`, `moved`, `unloaded`, `joint`,
  `broken`, `mended`) in, `thing` commands (`push`, `move`, `reset`,
  `reset-all`, `joint`, `drive`, `ride`, `break`) out. With the character
  bridge as `characters`, `ride` sits the character the game names on the
  thing's rider spots (`things.getOn`) and
  takes it off (`things.getOff`).
- `readWorld(json)` — the record, checked, defaults filled; throws
  `WorldFormatError` in plain words. `worldListOf(record)` — the list.
  `worldAssets(record)` / `worldAssetId(world, thing, part)` — the files as
  asset ids (`forgotten-attic.steamer-trunk.mesh`).
- `placeTransformOf`, `applyFileTransform`, `heightsToMesh`,
  `createWorldLights`, `createWorldLabels`, `createMotionTracker`,
  `materialOf`, `plainWorldOf`, `createPlainWorld` (the plain world of a thing
  by itself: its floor, fog and shadow) — the parts, for a host that builds its
  own loader.
- `WORLD_BODY_BASE` — the place's body id; thing `i` is that plus `1 + i`.

Headless hosts (rooms, `bootHeadlessGame`) load a made world's static collision from `gameable/world/headless`, the same record and transforms as the page.

## Gotchas

- **A thing rests asleep where the package put it** until something touches
  it, so it is found as it was placed, even where the place's collision has no
  surface under it. Pass `world({ settle: true })` to let them drop.
- **A knock is read from a thing's own motion**, not from the physics
  contacts (the game's loop drains those): a sudden change of velocity sounds,
  a push along the floor does not. After a thing sounds, only a harder knock
  sounds again for a second or so, and the whole world keeps to four a second.
- **Things take the lighter copy by default** (`thing.lite.glb`); the place
  takes its lighter copy only with `lite: true` (a phone).
- **A thing by itself** (`kind: "object"`) is taken in full without `lite`.
  The module turns the renderer's shadow maps on for its floor; a texture
  larger than the graphics card takes is made that size on arrival and the
  console says so. `current.plain` and `current.copies` say what loaded.
- **A mesh is measured, not trusted**: its bounds after its nodes' transforms
  are fitted to the record's `size`, so a file in other units or with its
  origin elsewhere still stands where the record says.
- **A thing as points is drawn inside the place's own points**
  ([the format](../../docs/concepts/worlds.md#a-thing-as-points)) only with
  `forms.splat.points` in the record. In a place drawn as a mesh its points
  are an object of their own, drawn after the place: right there.
- **A thing's points carry their light** (`forms.splat.light: "place"`): the
  engine draws them as they are, so a thing knocked over keeps the light it
  stood in.
- **The module needs a renderer.** `readWorld`, `worldListOf` and the SDK's
  questions are pure and run in node.

## See also

- [Worlds](../../docs/concepts/worlds.md) — the package's format
- [Load a made world](../../docs/recipes/load-a-made-world.md)
- `examples/world-walk` — open a package, walk in it, push its things
