# gameable/character

## What

The gaussian splat character runtime: bundle loading, the rig → vertices → geometry/appearance
decoders → WGSL lift chain, and the body part driver.

Every branch of one avatar — head, eyes, teeth, hair, clothes — writes its gaussians into slot
ranges of **one** `AnimatedSplat`, so the whole character sorts as a unit. The rig stage is
pluggable behind `RigBackend`: `orl` (OpenRigLogic, evaluated by a vendored wasm module) and
`gnm` (a baked parametric head run by `gnm_blend.wgsl` from an `.aosrig` pack).

It also runs the characters the Gameable studio exports (`aosrig-splat`): the loader
(`loadAosrigSplatBundle`), the runtime (`createAosrigSplat`, two TSL compute passes on WebGPU
or WebGL2 by default; `deform: 'wgsl'` keeps the WGSL compute pipeline on WebGPU and
`deform: 'webgl-skin'` the vertex-stage skin for a phone without WebGPU) and
`buildAosrigCharacter`, which builds one with its sinks for a host. The
`gameable/character/aosrig` entry has only that part: no onnxruntime-web and no RigLogic
wasm, so an app that shows exported characters ships neither.

## When to use

Your game needs a photoreal avatar whose face you drive per frame. The decoder and rig-preview
paths require the WebGPU backend — check `engine.caps.characters` first.

For a static splat world, use `gameable/splat` instead; it does not need any of this.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install. `three` is a
peer dependency (any 0.186 patch). `onnxruntime-web` is an optional peer: only the decoder path
needs it.

## Minimal example

```ts
import { createAnimatedSplat } from 'gameable/splat';
import { createCharacter, loadCharacterBundle } from 'gameable/character';

const splat = await createAnimatedSplat(renderer, { capacity: 262144 });
scene.add(splat.object3D);

const bundle = await loadCharacterBundle('assets/characters/myra/');
const character = await createCharacter(bundle, { renderer, scene, sink: splat });

const weights = new Float32Array(character.expressionSpace.dim);

function frame(dt: number): void {
  character.setExpression(weights);
  character.update(dt, camera);
  splat.markGaussiansChanged();
}
```

## API

**Loading and lifetime**

- `loadCharacterBundle(url, { fetch?, signal?, resolver?, preferFp16? })` → `CharacterBundle`.
  Reads both bundle layouts (`multi_region` and `schema_version: 1`) into the same object.
  Knows nothing about URLs: a directory URL is just the default `resolver`.
- `createCharacter(bundle, { renderer, scene, sink, options? })` → `Character`. Rejects with
  `CharacterUnsupportedError` on the WebGL fallback.
- `character.dispose()` releases every GPU buffer, ORT session, wasm heap and slot range. It
  is idempotent.

**Driving**

- `setExpression(weights)` — the bundle's declared `expressionSpace`: ARKit-52, `head_ext`
  (387) or the reduced GNM view (68).
- `setRig(controls)` — the bundle's own raw control vector, bypassing the expression map.
- `setBodyPose(pose | null)` — per-joint rotations by the rig's joint names, plus a root
  translation in scene metres.
- `setLookAt(target | null)` — a world point, clamped to ±35° yaw and ±25° pitch per eye.
- `update(dt, camera)` — advance one frame. Cheap and allocation-free when nothing changed:
  every setter compares against what the rig is already holding, so an identical
  expression, look-at target or body pose costs nothing at all.
- `settled()` — resolves when every in-flight pass has drained. For tests and screenshots.
- `memoryReport()` — resident bundle bytes, approximate GPU bytes and slot counts, per branch.

**Device**

- `prepareLiftDevice(renderer)` → the renderer's own `GPUDevice`, with
  `maxStorageBuffersPerShaderStage >= 8` asserted.
- `attachOrtDevice(device)` → `OrtDeviceAttachment`. Reports whether it was in time to share
  the device with onnxruntime-web, rather than assuming.

**Rig**

- `OrlRigBackend`, `orlDriveMode(vertexCount)`, `ORL_HEAD_VERTS`.
- `GnmRigBackend`, `GNM_PACK_FILE`, `parseAosRig` / `packAosRig`, `unpackHeadExt`,
  `headExtNames`.
- `gnmForward` / `gnmPose` / `gazeToEyeRotations` — the CPU reference the GPU path is tested
  against.
- `arkitToRig`, `arkitToMh`, `gatherFromRigNames`, `ARKIT_NAMES`, `MH_RIG_NAMES`.

**Rig preview, for a rig whose decoders do not exist yet**

- `createRigPreview({ renderer, sink, backend, getBytes?, tint?, sigma? })` → `RigPreview`.
  Initialises the backend, allocates one slot per vertex, fits the vertices into view and
  sets the sink's bounds. `setControls` / `encode(encoder)` / `render()` / `dispose()`.
- `DebugVertexLift` — the WGSL pass itself: one isotropic gaussian per rig vertex into a slot
  range, through the same four sink buffers and the same covariance split as the real lift.
  `debugLiftDispatch`, `writeDebugLiftParams` and `fitVertsTransform` are its pure parts, so
  the slot arithmetic and the params layout are node-testable.
- `jointTint`, `uvTint`, `heightTint`, `flatTint`, `packRgba` — per-vertex debug colours,
  computed once on the CPU and uploaded as one `pack4x8unorm` word per vertex.

**Expression mapping**

- `ARKIT_TO_GNM_DEFAULT`, `createArkitToGnmMap(layout)`, `GAZE_FULL_SCALE` — a hand-authored
  ARKit-52 → `head_ext` table and a zero-allocation mapper for it: a **stopgap** for a head
  without a fitted table; see the module header.
- `createFittedArkitMap(table, layout)` — the fitted table an exported package carries
  (`face.arkit`, `arkit_to_gnm.bin`), which the exported runtime plays when it is there.

**Exported characters: the three deformation paths**

- `createAosrigSplat({ bundle, rig, renderer, sink, deform?, mouth?, pause?, restPoints? })` —
  `deform: 'tsl'` (the default) runs the head pass and the splat deformation as TSL compute
  nodes, on WebGPU and the WebGL2 fallback; `deform: 'wgsl'` runs `bound_splat.wgsl` and the
  mouth's WGSL passes on the renderer's own device (WebGPU only; `tools/test-aosrig-splat.mjs`
  checks it on a real card); `deform: 'webgl-skin'` takes a `splat` (`createWebglSkinnedSplat`)
  instead of a `sink` and is `createWebglAosrigSplat` below.
- `createWebglAosrigSplat({ bundle, rig, renderer, splat })` — an exported character moving
  without WebGPU: the same package, skinned in the vertex stage of `gameable/splat`'s
  `createWebglSkinnedSplat`, its draw order sorted in a worker when the pose moves past a
  gate (measured: the same frame as the compute pass within 0.01 mm, 52 to 54 dB). The same
  `AosrigSplatRuntime`, plus `stats`. No mouth interior and no shadows on this path.
- `SKIN_RULES`, `skinPoint`, `sortByDepth`, `poseMovedPastGate` — the skin rules written once
  (`aosrigSplat/skinRules.ts`); the worker runs them and the tests hold the compute shader to them.
- `WebglSkinOptions`, `setWebglSkinDefaults`, `runtime.setSkinOptions`, `SKIN_PRESETS`, `FILL_PRESETS` — how
  the fallback skin spends a headset chip's time (every field a live switch; the defaults today's way):
  `skin` (`'vertex'` today, `'pass'` once a point by transform feedback, `'stream'` the same in draw
  order), `lazyFetch`, `shBands`; the fill: `extentSigma`, `minContribution`, `drawScale` (a smaller buffer
  per eye, not with both eyes in one pass), `leanOrderUpload`, `sortMaxPerSecond`, `boneMask` (at load:
  `'arms and hands'`, `'upper body'`, a list; `setBoneMaskDefault`), `nearCutM`, `poseHz` (this character's
  posing rate; `setPoseBudgetPoints` the scene's points re-posed a frame), `streamLean`. The order's depth range is
  measured over the posed points in the eyes' view the sort uses, never a rest sphere (`stats.lastSortBins` 1 =
  one bin, a see-through jumble; `lastSortRange` `{ near, far }`; `inView` false = not posed, sorted or drawn),
  `drawShape` ('full' / 'disc' / 'auto' by `discBelowPx`), `maxPointPx`, `stats.counts` (runs, fetches,
  transform-feedback points, blended fragments; `sumDrawCounts`). `createSceneDetail` = the governor with the
  scene budget as its default (`dwellSeconds`, `settleSeconds`, the budget derived from the characters' levels).
  `maskMode: 'live'`: one runtime for the arms and the whole body, `boneMask` switched in place (no load);
  `stats.build` (where a new runtime's time went), `stats.lastMaskSwapMs`; `swapLevel(bundle)` takes another level
  into the same runtime (no new material: no compile; `swapBands: true` copies it in bands over frames),
  `stats.lastSwap`; `warmSkinVariants(modes, nextFrame)` draws each skin variant once behind a loading screen.
- `createAutoDetail`, `levelForScreenHeight`, `screenHeightPx` — automatic detail: which of a
  character's levels to show, by its height on screen and the frame budget, with no flicker. Pure logic: a
  page gives each character `{ levels, current, points, screenHeightPx, swap }` and calls `frame(fps, dt)`
  once a frame; `swap` spawns the new level first and removes the old one on attach. The rules: LEARNINGS 34.
- The mouth on every compute path: the window follows the lips a person sees (`mouth.window`,
  'drawn' by default, 'edges' the earlier window), its thresholds a page may tune
  (`mouth.thresholds`), the closed mouth's inside points and their band cap
  (`hiddenPoints.enabled`, `hiddenPoints.bandCap`), the pose corrections (`corrective.enabled`),
  and the package's frozen mouth (`mouth: { mode: 'plain' | 'textured', look, textureSize }`,
  what Tala Me This draws).

**Shadows**

- `bridge.shadows` (`CharacterShadows`): the exported characters' shadows, started with the
  first one. `setQuality`, `addPlace`, `removePlace`, `setKeyLight`, and `addCaster(object)` /
  `removeCaster(object)` for meshes that should cast too (a prop, a door). Places the splat
  service adds receive by themselves, with the shadow sources their `assets.json` entry names
  (`"shadowSources"`, written by the bake editor); see `gameable/splat`'s README.
- `bridge.lighting.set(light)`: a lit exported character takes its surrounding light from the
  light probe grid of the place it stands in (`"lightProbes"`), easing to `ambient` outside it;
  `probes: false` turns that off.

**Sink**

- `SplatSink`, `SplatSinkBuffers`, `SlotRange`, `SlotAllocator`. The sink interface is
  structurally the one `gameable/splat` implements; this package declares it so it can be
  faked in tests without a GPU.

## Gotchas

- **The decoder path is WebGPU only.** `createCharacter` rejects with `CharacterUnsupportedError`
  on the WebGL fallback; there is no CPU path. An exported character's runtime is TSL by default
  and also runs on WebGL2; the WGSL deformation (`deform: 'wgsl'`) and the vertex-stage skin
  (`deform: 'webgl-skin'`, `createWebglAosrigSplat`) stay as options.
- **The device order is load-bearing.** `initWebGPUPatches()` → `renderer.init()` →
  `prepareLiftDevice` → `attachOrtDevice` → _then_ the first ONNX session. ORT caches its
  device on the first WebGPU session create; set it afterwards and every buffer copy throws
  `Buffer is associated with [Device]`.
- **Never request your own adapter.** The renderer owns the device; everything here borrows
  `renderer.backend.device`.
- **Call `sink.markGaussiansChanged()` once per frame** after the compute pass. Without it the
  sort only re-runs when the camera turns about 1.81°, and a talking head seen from a still
  camera renders in a stale depth order.
- **Slots are fixed, never compacted.** A culled gaussian is written with alpha 0 and keeps its
  address, because the sort's index → splat mapping has to survive the next frame.
- **A character update is exactly two queue submissions, whatever the branch count.** Every
  branch's rig deform, vertex transform, jacobians and plücker rays go into one encoder,
  submitted before ORT is awaited because the appearance decoder reads the ray buffer; every
  branch's two lift passes go into a second, submitted at the end. Nothing else in the package
  may submit on the per-frame path.
- **Setters compare, they do not just assign.** `setExpression`, `setRig`, `setLookAt` and
  `setBodyPose` raise the rig dirty flag only on a real change, and `setBodyPose` believes the
  rig backend's own "did anything move" answer — an ORL rig has no addressable joints and says
  so, so head aim there must not force a decode.
- **Custom `StorageBufferAttribute`s must have `itemSize` 4 or 1.** three pads an `itemSize` of
  3 up to `vec4` and mutates the attribute in place.
- **`poseAnchors` is off by default.** The baked per-pose head anchors are a real ~4.6 mm
  correction, but the blend moves the head whenever the nearest trained poses change — and
  during speech that happens on a _blink_, stepping the head 5.10 mm in one frame.
- **A rig backend's `vertsAABB` describes `vertsBuffer`, not the model.** GNM keeps its
  neutral head-local but emits vertices in the body's **bind** space, because `bindTransform`
  is folded into the skin matrices — a metre of difference on the shipped head. Bounds taken
  from the model's own frame put the sort's depth bins a metre from the gaussians and render
  nothing at all.
- **The default ARKit → GNM table is hand-authored, not fitted.** It was selected by ranking
  coefficients by vertex displacement (`scripts/rank-gnm-coefficients.mjs`) on one identity.
  Expect a fitted table (an exported package's `face.arkit`) to disagree with every number in it.
- **WGSL ships as generated TypeScript.** `scripts/wgsl-to-ts.mjs` runs in `prebuild` and
  `pretest` and writes `src/generated/*.wgsl.ts`; there is no `?raw` import and no bundler
  plugin to configure.

## See also

- [Characters](../../docs/concepts/characters.md)
- [Load a character](../../docs/recipes/load-a-character.md)
- [Preview a rig without decoders](../../docs/recipes/preview-a-rig-without-decoders.md)
- `examples/character-showcase/README.md` — the rig preview as a running app
- `packages/splat/README.md` — gameable/splat

For an unfitted internal prototype, the exported `gameable/character/tools/gnm_neutral_pack.py` tool builds the same `.aosrig` format from a GNM mean-head model, with numpy as its only Python dependency. The adjacent `gnm_pack.py` is included. This preserves the existing BakedHead conversion contract: conversion is offline and the browser receives only the pack. The output retains source-model licensing and must not be placed in the CC0 placeholder package.
