# gameable/core

## What

The engine host. Owns the canvas, the `WebGPURenderer`, the fixed-step loop, the module registry, the three.js scene graph, the camera rigs, the asset registry and the debug overlay.

## When to use

You are bootstrapping an application shell (a template, an example, a custom host). Game code should import `gameable` instead and never touch this package.

Servers import **`gameable/core/headless`**: `createHeadlessEngine`, feature/module utilities and context types without three.js. The root loads three.js; tests enforce that the server entry does not.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { createEngine } from 'gameable/core';

const canvas = document.querySelector('canvas');
if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no <canvas> on the page');

const engine = await createEngine({
  canvas,
  manifest: 'assets/assets.json',
  modules: [],
  fixedHz: 60,
  renderer: { backend: 'auto' },
  debug: true,
});

engine.start();
console.log(engine.ctx.caps.webgpu); // true on WebGPU, false on the WebGL fallback
```

## API

**Engine**

- `createEngine(options): Promise<Engine>` — boot around a canvas. Options:
  `{ canvas, manifest?, modules?, fixedHz = 60, maxSubsteps = 5, renderer?: { backend: 'auto' | 'webgpu' | 'webgl', antialias?, pixelRatioCap? }, debug?, loaders?, dracoDecoderPath?, ktx2TranscoderPath? }`.
- `Engine` — `{ start(), stop(), dispose(): Promise<void>, get(id), resize(w, h), scene, camera, renderer, ctx, assets, graph, events, modules, overlay, loop, running, splatLayer }`.
- `renderer.splatBlend` — `'characters'` (default) takes flagged characters into the splat layer and leaves other splats in linear light; `'studio'` takes all sRGB splats (what stands in front of the nearest character still hides it), `'pass'` uses `attachSrgbPass`, and `'linear'` uses linear light throughout. `engine.splatLayer` exposes `setLensBlur`, or is null with `'pass'`/`'linear'`; `SPLAT_LAYER`, `UNDER_LAYER` and `SPLAT_LAYER_FLAG` identify its layers and flag.
- `attachSrgbPass(renderer, scene, { hook? })` — the sRGB pass on its own, for an app with its own three.js loop (also from `gameable/core/render`); `isSrgbPassMember`, `SRGB_PASS_LAYER`.
- `resolveEngineConfig(options): EngineConfig` — the defaults, without booting.
- `isWebGPUBackend(renderer): boolean` — which backend three actually gave you.
- `createHeadlessEngine({ manifest?, modules?, fixedHz = 60, maxSubsteps = 5 }): Promise<HeadlessEngine>` — exported from the root and from `gameable/core/headless`, which is where server code takes it. The same modules, loop, clock, events and assets with no renderer, scene or camera (a server tick). `HeadlessEngine` — `{ step(nowMs), start(), stop(), dispose(), get(id), ctx, assets, events, modules, loop, time, running }`; `start()` steps on a drift-free timer, `step` drives it by hand. Modules that need a renderer fail their `init` through `requireRenderContext`.

**Module context**

- `HostContext` — what every module's `init(ctx)` receives on either engine: `{ assets, events, time, config, caps, registerService(id, service), get(id) }`. No scene, camera or renderer.
- `EngineContext` — `HostContext` plus `scene`, `camera` and `renderer`; what `createEngine`'s modules actually get.
- `requireRenderContext(ctx, moduleId): EngineContext` — narrow a `HostContext` in a module that needs the scene or renderer; on a headless engine it throws a `ModuleError`.
- `isRenderEngine(engine): engine is Engine` — tell an `Engine` from a `HeadlessEngine`, for code (a feature's `bind`) that takes either.

**Modules**

- `EngineModule` — `{ id, order?, init(ctx), beginFrame?, fixedUpdate?(dt), update?(dt, alpha), endFrame?, dispose() }`.
- `createModuleRegistry(): ModuleRegistry`, `ModuleError`.
- `EngineServices` / `EngineEventMap` — empty interfaces other packages merge into; see [Engine modules](../../docs/concepts/modules.md).

**Features**

- `resolveFeatures(features, table): Promise<LoadedFeature[]>` — load the declared features from a name-to-loader table; an unknown name throws `FeatureError`.
- `bindFeatures(loaded, engine): Promise<Map<string, unknown>>` — run each feature's `bind` against the booted engine; results keyed by feature name.
- `FeatureTable`, `FeatureLoader`, `LoadedFeature`, `FeatureOptions`, `FeatureError`.

**Loop, time and events**

- `createFixedLoop({ fixedDt, maxSubsteps, fixedUpdate, update, render }): FixedLoop`, `loop.step(nowMs) -> FrameTiming`.
- `createTime(fixedDt): MutableTime` — `{ now, elapsed, fixedDt, frame, timeScale }`.
- `createEvents<M>(): Events<M>` — `on` / `once` / `off` / `emit`, no allocation on emit.

**Scene and cameras**

- `TransformStore` — prev/curr transforms in typed arrays; `set`, `commit()`, `writeInterpolated(id, object3d, alpha)`, `snap(id)`.
- `SceneGraph` — `spawn(id, object, parentId?)`, `despawn(id)`, `get(id)`, `setParent(id, parentId)`; `NO_ENTITY` is `0`.
- `createFirstPersonRig({ camera, eyeHeight?, maxPitch? })` — `setPose(position, yaw, pitch)`.
- `createThirdPersonRig({ camera, pivotHeight?, minDistance?, collisionPadding?, collisionProbe? })` — `setTarget`, `setOrbit(yaw, pitch, distance)`, spring arm shortened by the probe.

**WebGPU and debugging**

`installDiagnostics()` keeps 200 diagnostics. `window.__gameableReportUrl` enables fatal-card JSON POSTs: `build,phase,code,message,stack,recent,userAgent,url,description`; queries are stripped; failed POSTs retry once next load.
`installGameFailure()` installs a delayed Reconnecting… line for asset retries; call it before downloads.
`showGameFailure(error)` reuses `#error` (or creates it), gives players recovery instructions,
and keeps the raw cause chain under Details and in `window.__AOS_ERROR__`. Both are exported
from `gameable/core`. Retry status follows `GAMEABLE_ASSET_RETRYING`,
`GAMEABLE_ASSET_RETRIED` and `GAMEABLE_ASSET_NETWORK` diagnostics.

Compiled errors lazily use `guest/game.js.map` for TS positions.

- `initWebGPUPatches({ maxStorageBuffersPerShaderStage?, timestampQuery? })` — call before `renderer.init()`.
- `createDebugOverlay({ renderer, backendName })` — F3 panel; `createFrameStats(n)` is the window behind it.
- `createBadge({ corner?, container?, href? })` — the "Made with Gameable" badge (the mint mark on black, white words), the same on every page.
- `createCutscenePlayer()` — a clip drawn over the stage at a moment that matters, with a fade, a poster, a skip and hooks for the host.

`candleFlicker(seconds, fixtureSeed)` returns a deterministic, continuous intensity
gain in [0.58, 1.2]. The application owns point lights, positions and base intensity.
`createFpsCounter(engine, element)` counts rendered frames into a supplied text
element, resets on tab visibility changes, and returns a cleanup callback. It adds
no UI unless explicitly called; keep markup and Gameable styling in the application.

## Gotchas

- `initWebGPUPatches()` is an explicit call in bootstrap; `createEngine` makes it for you, but a custom host must make it itself, **before** any `GPUDevice` exists.
- The loop runs `fixedUpdate` at 60 Hz with at most 5 substeps, then one interpolated `update`. Do not allocate in either.
- Frames beyond the substep cap are **discarded**, not owed. `FrameTiming.clamped` tells you it happened.
- Server code must not import the package root: it loads three. Use `gameable/core/headless`; `packages/wasm-host/src/server/threeFree.test.ts` holds the server's import graph at zero three loads.
- GNM and decoder characters need WebGPU. On the WebGL fallback `caps.characters` is `false`; check it rather than letting `createCharacter` throw. Exported (`aosrig-splat`) characters draw there too, through the character bridge (the TSL path, or the vertex-stage skin as an option).
- The splat layer and the sRGB pass are not both on one scene: the engine hooks the pass only with `splatBlend: 'pass'`. A package with its own loop (`gameable/three`) attaches the pass itself.
- `engine.dispose()` returns a promise, because `renderer.dispose()` does. Await it before creating another engine on the same canvas.
