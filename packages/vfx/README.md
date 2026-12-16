# gameable/vfx

## What

Host-side GPU particles and post-processing for the optional `vfx` feature.
Game code uses `ctx.vfx` or imports `vfx` from `gameable`; the page imports
`gameable/vfx` and `gameable/vfx/features`.

Particles use two fixed rings of instanced billboards (additive and alpha).
Birth records are uploaded once; shaders evaluate motion from age. The post
stack processes the finished linear frame after the splat layer composites
characters, then converts the output to sRGB once. With neutral settings it is
off: no target or full-screen pass is created.

## When to use

Use `vfxFeature` in a host's feature table so a game's `features.vfx` declaration
loads particles and its base look. Use `createVfx` directly for a custom host
or viewer. Use `createParticles` or `createPostStack` separately when you own
the frame pipeline yourself.

## Install

```sh
npm install gameable
```

The package ships as part of `gameable`, alongside the engine and SDK.

## Minimal example

```ts
import { bindFeatures, createEngine, resolveFeatures } from 'gameable/core';
import { featuresOf, type GameDefinition } from 'gameable';
import { createEngineAdapter } from 'gameable/host';
import { vfxFeature, type Vfx } from 'gameable/vfx/features';

// In a real host, import the game's default definition instead.
const definition: GameDefinition = { features: { vfx: { post: { bloom: 0.5 } } } };
const loaded = await resolveFeatures(featuresOf(definition), { vfx: vfxFeature() });
const engine = await createEngine({
  canvas: document.createElement('canvas'),
  modules: loaded.flatMap((feature) => feature.modules),
});
const bound = await bindFeatures(loaded, engine);
const vfx = bound.get('vfx') as Vfx;
const adapter = createEngineAdapter(engine, { vfx });
// Pass adapter to the host loop as usual. The feature module calls vfx.update(dt).
engine.start();
```

For a direct host, `createVfx(engine, { post: { bloom: 0.5, vignette: 0.2 } })`
returns the same adapter sink. Call `vfx.update(dt)` once per rendered frame,
and call `vfx.dispose()` during teardown. Do not also install `vfxFeature`.

## API

- **`vfxFeature({ capacity?, seed? })`**, from `gameable/vfx/features` —
  feature loader; reads the game's declared `post`, owns update and disposal,
  and binds a `Vfx` sink for `createEngineAdapter(engine, { vfx })`.
- **`createVfx(engine, { capacity?, seed?, post? })`** — installs the post
  stack with `engine.setPost`; exposes `effect(command)`, `setPost(command)`,
  `update(dt)`, `particles`, `post`, and `dispose()`.
- **`createParticles(scene, { capacity?, seed?, resolveEntity? })`** —
  `handle(effectCommand)`, `update(nowSeconds, dt)`, `objects`, `stats`, and
  `dispose()`. Capacity defaults to 4096 per pool; the oldest birth is
  overwritten when full. `resolveEntity(entity, out)` writes world position
  into caller-owned storage and returns whether the entity exists.
- **`EffectCommand`** — `action: 'play' | 'move' | 'stop'`, numeric `effect`,
  `preset`, `position`, `direction`, `scale`, `intensity`, optional `entity`
  and `tint`. Id 0 is a one-shot; nonzero ids identify persistent emitters.
- **`particles.stats`** — cumulative `births`, active `emitters`, and `alive`.
  Reading `alive` scans both pools; sample it for a report, not every frame.
- **`createPostStack(renderer, scene)`** — a `FramePost` installed through
  `engine.setPost(post)`. `set(command)` partially updates settings;
  `settings` is the resolved immutable look and `active` reports whether a
  post pass is needed. Host commands require `reset: false` (merge) or
  `reset: true` (neutral first). Detach with `engine.setPost(null)` before
  calling `post.dispose()` when managing it separately.
- **`PRESETS`**, **`NEUTRAL_POST`**, **`resolvePost`**, **`needsPass`** —
  preset parameters and post defaults/helpers. The [effects recipe](../../docs/recipes/add-effects.md)
  lists all seven presets and every post field with its neutral value.

## Gotchas

- Effects are presentation only; their private RNG never feeds the guest simulation.
- Particles draw after splat worlds (`PARTICLE_RENDER_ORDER`, one after the splats'): splats write no depth, so a
  particle behind a splat wall shows through it. Characters on the splat layer still hide particles behind them.
- Neutral settings preserve the captured splat look; non-`none` tone mapping changes it.
- At the default bloom threshold of 1, splats do not bloom; HDR particles do.
- Exponential fog affects meshes and particles, not splats; fog alone needs no post pass.
- The engine renders the composited splat frame into the post target before presenting it.
- Reuse commands and vectors in frame callbacks; services copy pooled guest payloads immediately.
- `burst` cannot be stopped; bursting a looping preset emits for one second.
- The feature needs a render engine and refuses headless binding.
