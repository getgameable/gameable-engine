# gameable/splat

## What

Gaussian splat rendering, on three.js r186's native `GaussianSplat` and a `WebGPURenderer`.

The static path wraps three's SPZ / PLY / SPLAT / KSPLAT / glTF loaders; a linear, unlit splat
without shadows is three's own `GaussianSplat`, anything else (an sRGB splat, the default; one
that is lit or receives shadows) is the fork below. The dynamic path is a maintained, insertion-only fork of
`GaussianSplat.js` that allocates a fixed capacity of gaussians with **no CPU copy**, exposes
the four storage buffers as real `GPUBuffer`s, and can force a re-sort — so a compute shader
owns the gaussians and nothing crosses the bus per frame.

This package also owns every line of private three internals in the repository, in
`src/backendBuffers.ts` (`AGENTS.md` hard rule 8).

## When to use

You are rendering a splat world, or you are writing a producer — a character lift — that
writes gaussians directly into GPU memory. Game code usually does neither: it declares a
`splat` asset in `assets.json` and lets the `splat()` module do the rest.

## Install

```sh
npm install gameable
```

Inside this repository it is a workspace member and needs no install. `three` is a peer
dependency, pinned exactly at `0.186.0` by the root `overrides` — the fork is a copy of one
file from that exact version and the build refuses to drift from it.

## Minimal example

```ts
import { createEngine } from 'gameable/core';
import { splat } from 'gameable/splat';

const engine = await createEngine({
  canvas,
  manifest: { version: 1, assets: [{ id: 'arena', type: 'splat', src: '/arena.spz' }] },
  modules: [splat()],
});

await engine.assets.load('arena');
engine.get('splat').add('arena');
engine.start();
```

Without the engine, for a producer:

```ts
import { createAnimatedSplat, getGPUDevice } from 'gameable/splat';

const sink = await createAnimatedSplat(renderer, {
  capacity: 250_000,
  boundingSphere: { center: [0, 1, 0], radius: 1.4 },
});
scene.add(sink.object3D);

const head = sink.allocate(120_000); // { offset: 0, count: 120000 }
// ... a compute pass on getGPUDevice(renderer) writes sink.buffers.* over that range ...
sink.markGaussiansChanged(); // once per frame, after the pass
```

## API

**Static.** `loadSplat(url, { format?, signal?, maxShDegree? })` → `SplatAsset { geometry, count, shDegree,
boundingSphere, format, url }`. `parseSplat(buffer, url, format?, options?)` for bytes you already have,
`sniffSplatFormat(url, bytes)` for the decision on its own. SOG (`.sog`, or a folder's `meta.json`)
included. `createSplatObject(asset,
{ autoSort?, colorSpace?, environmentLighting?, receiveShadows? })` → a splat object with bounds computed and
`renderOrder` set.
`registerGltfSplatExtension(gltfLoader)` teaches a `GLTFLoader` `KHR_gaussian_splatting`.

**Places.** `loadSplatPlace(renderer, lodMetaUrl, { budget? })` → `SplatPlace`: a tiled bundle with
levels of detail, streamed by camera within a budget (6 M desktop, 1.5 M phone); add `object3D`.

**Dynamic.** `createAnimatedSplat(renderer, { capacity, boundingSphere?, colorSpace?, kernel?, pointShape?,
shDegree?, renderOrder? })` → `AnimatedSplat`,
which implements `SplatSink`: `capacity`, `allocate(count) → SlotRange`, `free(range)`,
`buffers`, `nodes`, `storageCapacity`, `markGaussiansChanged()`, `setBoundingSphere(center, radius)`,
`object3D`, `restPoints()`. Plus `clearSlots(range?)`, `largestFree`, `shBuffers`, `releaseCpuCopies()` and
`dispose()`. `createSlotAllocator(capacity)` is the allocator on its own. `createWebglSkinnedSplat(renderer,
{ capacity, colorSpace?, pointShape? })` is the WebGL fallback's dynamic splat fed by a gaussian source and the
owner's order (fork edits 28 and 29), the option beside the TSL path.

**Colour space.** `colorSpace: 'srgb'` is the default for both: nearly every splat is trained
blending its stored sRGB colours, and three blends in linear light. Where an sRGB splat's points add up
is the fork's `setBlendSpace('pass' | 'file' | 'linear')` (edits 20 and 22): `'pass'` (the default)
draws it only in the sRGB pass, `attachSrgbPass(renderer, scene)` from `gameable/core` (or
`gameable/core/render`), which blends it on sRGB values inside your own render (without a pass it
draws nothing and warns once); `'file'` is for the engine's splat layer (`createEngine`'s
`renderer.splatBlend`, `'characters'` by default: the layer takes the characters the bridge flags, and
every sRGB splat with `'studio'`; `'pass'` hooks the sRGB pass instead; `'linear'` blends in linear
light); `'linear'` adds the decoded colours up in linear light wherever the splat is drawn.
`colorSpace: 'linear'` is for a splat trained in linear light; it draws in your render directly.

**Point shape.** `pointShape` (fork edits 18, 21, 26, 27): `'engine'` (three's point, the default),
`'studio'` (the Gameable studio's kernel, `kernel: 'studio'` names the same), `'full-opacity'`,
`'size-aware'` (every character's default look: the engine's point while small on screen,
the studio's once large, `setSizeAwareBand(lo, hi)`), `'trained'` (the align lab's measuring switch
only). `setPointShape`, `setPointHook` (a per-point hook for a game's effects), `ensureRestPoints`,
`copyDrawingFrom` are on the fork object (`sink.splat`).

**Backend.** `getGPUDevice(renderer)`, `isWebGPUBackend(renderer)`,
`acquireSplatGPUBuffers(renderer, splat)`. The layout the buffers use is documented in full at
the top of `src/backendBuffers.ts`.

**Module.** `splat()` → an `EngineModule` that registers the `splat` asset type and publishes a
`splat` service with `add(id)` (it receives shadows), `addBuilt(id, options?, place?)` (the same,
its drawing built off the frame before it shows, so a place's first sight never freezes) and
`added`.

**Shadows.** `createSplatShadows(renderer, scene, { quality?, characterBias?, placeBias?, strengthOf? })`:
`addCharacter`, `addPlace(splat, { collider?, panorama?, lightProbes? })`, `setQuality(level)`, `setKeyLight`,
`update(dt)`, `info`, `dispose`. The depth maps are drawn again only when something in them
moved (`info.rendered`); characters standing apart get a light camera each, up to four tiles of
one map (`info.tiles`, `clusterShadowCasters`). The biases are metres: 0.12 on a character (its
gaussians sit a little inside the rig mesh that casts), 0.03 on the place. `strengthOf: 'file'`
darkens the files' sRGB colours, as the studio does, not linear light (the bridge asks it with
`splatBlend: 'studio'`). The character bridge
runs one for you. The key light's estimators
(`estimateKeyLightFrom{SH,Panorama,Surfels}`, `panoramaFromGaussians`) are exported too.
`addCaster(object)` / `removeCaster(object)` let any mesh cast (a prop, a door, a mesh
character), skinned or not, as it moves; instanced meshes are skipped. A splat prop casts too:
`addCaster(splat)` builds a mesh once from its opaque gaussians (5 cm cubes,
`casterGeometryFromGaussians`) and draws that, and the splat stops receiving these shadows, as
the cubes would shade it. A whole place would make too large a mesh: it warns and does not cast.

**Shadow sources.** Spots, suns and points placed and aimed by hand (the bake editor's
**Shadow sources**), in the splat's own space. They add no light: what stands in the place
(characters' rig meshes, meshes given to `addCaster`) darkens it as if blocking each one.
`addPlace(splat, { sources })` shades that place from its sources instead of the key light
read from the scene; contact shadows under the feet stay, and the characters' own shadow
follows the first sun or spot (`info.route` is `'shadow source'`). A spot is a cone
(`angle`, `range`), a point is six faces (`range`), a sun frames everything that casts; each
has a `strength` (how dark) and a `softness` (how wide the edge). They share one depth atlas
of at most 16 tiles (a spot or sun 1, a point 6; `MAX_SHADOW_TILES`, at most 8 sources),
drawn again only when something moved; `info.shadowSources` and `info.sourceTiles` say what
is live. The file is `<name>.shadows.json` (`readShadowSources`, `writeShadowSources`); name
it in the splat's `assets.json` entry as `"shadowSources"`, and the splat module reads it and
the character bridge passes it on by itself (`shadowSourcesOf(object)` for your own system).
The place's gaussians read every tile that reaches them, so overlapping sources cost more
(more than two live tiles read the smaller filter). Fork edit 43. The shade is read once a
gaussian (or at each corner of its square with `placeSpread`), so on a capture whose floor is
made of gaussians as large as a figure's shadow the shadow comes out partial and soft: on the
basement test capture a sun at strength 0.75 kept 13 % of the light at the shadow's core but 82 %
on average over it. Raise `strength` for a clearer one.

**Light probes.** A grid of points over a place, each holding the light that reaches it from the
place's own gaussians (nine RGB SH coefficients). `bakeLightProbeGrid(cloud, layout, options)`
bakes one: at each probe the nearest surface in every direction (`panoramaFromGaussians`, so a
wall hides what is behind it), projected with `shFromPanorama`. The bake editor's **Light
probes** writes `<name>.probes.json` (`readLightProbeGrid`, `writeLightProbeGrid`; the
proof-of-concept app's files read too); name it in the splat's `assets.json` entry as
`"lightProbes"` and the splat module reads it (`lightProbesOf(object)`). The character bridge
then lights each exported character from the grid it stands in, every frame, with no rebuild:
`AnimatedGaussianSplat.setEnvironmentProbe(radianceSH)` (fork edit 44).
`createPlaceLightProbes(grid).at(placeMatrixWorld, x, y, z, out)` reads one where the place
stands, the light turned with it (`rotateLightProbeSH`). On the basement test capture (1.6M
gaussians) 380 probes at 1 m baked in 7.9 s on the page's main thread.

**Meshes in a light probe grid.** The same grid lights the scene's triangle meshes (props,
weapons, level meshes, skinned characters): every lit node material (standard, physical, Lambert,
Phong) reads it per pixel, on WebGPU and on the WebGL fallback. The splat module does it for
each place it adds whose entry names `lightProbes`; `splat({ meshLightProbes: false })` turns it
off. Inside a grid its light stands in for the scene's sky and fill (`HemisphereLight`,
`AmbientLight`, three's `LightProbe`); suns, lamps and `scene.environment` are unchanged. At a
grid's edge it fades out over one spacing across, and from 1 m to 2 m above the top layer or
below the bottom one. At most `MAX_MESH_PROBE_GRIDS` (4) places light meshes at once. Without the
module: `createMeshLightProbes(renderer, scene).addPlace(place, grid)` (it adds one
`GridProbeLight` to the scene, which every lit material then takes).

**Bench.** `gameable/splat/bench` exports `benchStatic`, `benchDynamic` and the synthetic
`ANIMATE_WGSL` producer. Drive them from `examples/splat-viewer/?bench=1`.

Enable relighting through the standard service after loading the asset:

```ts
const world = engine.get('splat').add('arena', {
  environmentLighting: { radianceSH: probe.radianceSH, emissionWeight: 0.25 },
});
```

`createSplatObject(asset, { environmentLighting })` supports the same opt-in.
Omitting the option draws the splat unlit. The caller owns the returned
object: remove it from the scene and dispose it before disposing the engine.
`createEnvironmentProbe(scene, renderer, panorama, options)` filters a caller-owned
HDR panorama for mesh IBL and scales matching world-space SH for Gaussian lighting.
Its cleanup restores the previous scene environment and frees the filtered texture;
the caller disposes the original panorama. `yaw` rotates the panorama only: rotate
SH into world space during probe preparation.

## Gotchas

- **A thing made of points that moves inside a place made of points** is a part of the
  place's object, not an object of its own: `createSplatParts(placeAsset, [count, ...])`,
  then `parts.fill`, `parts.show`, `parts.move(part, matrix)` and `parts.flush(renderer)`
  once a frame. WebGPU only; `engine.get('splat').add` takes the grown asset itself.

- **Splats draw after opaque geometry with depth test on and depth write off.** The sRGB
  splats reach the frame as one transparent layer at the nearest splat. Transparent
  meshes must not intersect splat volumes, and two overlapping splat objects will interleave
  incorrectly — nothing sorts across objects. One character is one `AnimatedSplat`, with every
  branch in a slot range, for exactly this reason.
- **`markGaussiansChanged()` every frame you write gaussians.** Three only re-sorts when the
  view direction moves more than ~1.81°, so a moving avatar in front of a still camera renders
  in a stale order. It looks almost right, which is the problem.
- **The bounding sphere is a promise, not a measurement.** The sort's depth range comes from
  it and frustum culling is off because of it. Keep it current.
- **Capacity is fixed.** Growing would mean reallocating four GPU buffers and every bind group
  pointing at them. Size for the worst case; unallocated slots are zero, and zero is invisible.
- **On the WebGL fallback, write with TSL.** `sink.buffers` throws there; a TSL compute node
  over `sink.nodes`, dispatched once per frame over all of `sink.storageCapacity`, writes the
  splat on both backends. The fallback sorts on the CPU from a fenced readback of the centres,
  read at most every 50 ms. The other way, an owner that skins in the vertex stage and sorts
  itself, is `createWebglSkinnedSplat`: its owner builds each gaussian in the vertex stage
  (fork edit 28, `setGaussianSource`) or writes the four buffers itself by transform feedback
  (`attributes()`, `order()`) and hands in the order it sorted (edit 29,
  `setSortOrder(order, camera, textureOnly?)`). Headset switches: `setExtentShare` (edit 39),
  `setMinimumContribution` (edit 40), `setFootprintCapPx` and `setDrawShape` (edit 41),
  `lowResDraw()` (a splat drawn small, scaled up: `attachLowResDraw`). Static splats sort on the
  CPU there too, about 1.7 ms per 150 k gaussians.
- **The fork is byte-checked against upstream.** `npm test -w packages/splat` runs
  `scripts/diff-upstream.mjs` first; every change to `src/three-fork/` must be inside an
  `GAMEABLE EDIT` block or the check fails. See `src/three-fork/UPSTREAM.md`.
- **Shadows come from rig meshes.** The silhouette is the body's (no big hair); a floor's shadow
  edge follows its gaussians (one value each). The light is read once, never per frame.
- **`npx playwright test -c tests/e2e/playwright.config.ts`** runs the end-to-end suite
  (`npx playwright install chromium` once first). A root `test:e2e` script still needs to be
  added, and `src/three-fork/**` still needs a `.prettierignore` entry — the fork is byte-for-
  byte upstream and Prettier would reformat it into permanent drift.

**Lighting a game.** A game is lit from its `settings.json` `lighting` block: a style, a
quality, a sun, a sky and lamps (`docs/concepts/lighting.md`). `createSceneLighting({ scene,
renderer, settings })` does it in a page of your own: `lightPlace(splat)`, `lightCharacters`,
`set`, `update` (flicker), `modeOf`; `resolveLighting` and `lightingQualityPlan` give the
numbers. Below it, `setEnvironmentLighting(options)` relights one splat from SH, suns, lamps,
spots and skies, `setLightingWeights` changes the mix live, and the concept page documents
both. `splatAssetOf(object)` gives the asset a splat object was made from.

**Baked lighting.** A place that does not move, under lights that do not move, can
have its re- or de-lighting worked out once and drawn with one multiply a gaussian
(fork edit 42). Light it in the bake editor (`examples/splat-bake`), write
`arena.light.bin` beside `arena.spz`, and name it in the entry; the splat module
fetches it with the splat and `add` draws it, with no code:

```json
{ "id": "arena", "type": "splat", "src": "arena.spz", "bakedLighting": "arena.light.bin" }
```

The file is 3 bytes a gaussian (a log2 byte a channel), gzipped, and 4 bytes a
gaussian on the card. It holds the splat's fingerprint (`splatFingerprint`: the
count and every centre): a bake for another version of the splat (re-exported,
retrained, reordered) is not drawn, and the console says why. In code:
`bakeSplatLighting(asset, recipe)` gives the multipliers, `encodeBakedLighting`
and `writeBakedLighting` make the file, `readBakedLighting` reads it,
`createSplatObject(asset, { bakedLighting })` draws it, and
`recipeToEnvironmentLighting(recipe)` lights the splat live from the same recipe.
No splat shadows are baked, and a streaming place (`useProjectedDraw`) cannot draw
a bake.
