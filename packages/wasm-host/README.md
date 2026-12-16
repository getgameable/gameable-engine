# gameable/host

## What

The host half of the wasm game-logic boundary. Loads the `jco transpile`d
component, supplies the `gameable:engine/*` host imports and a minimal WASI, encodes
`frame-input`, and applies `frame-output` to an `EngineAdapter`.

It also provides the `direct` sandbox, the same SDK guest runtime in the host's
own realm with no build step (what `npm run dev` uses); a parity test hashes
both modes.

## When to use

Boot a game page with `runHost` from `gameable/game-host`; extend its `GameInstance`
for page choices. This package supplies the sandbox and host bindings it uses.

You are embedding a compiled game module, or you want a sandbox in a test or a
dev server. Engine code implements `EngineAdapter`; tests use `NullEngineAdapter`.

Three subpath entry points sit beside the index, each kept apart so a page or a
process loads only what it needs:

- **`gameable/host/features`** — a page booting a game that declares
  `features` in `defineGame` (ADR 0017). Every template uses it.
- **`gameable/host/characters`** — the character bridge itself; the
  `characters` feature loads it for you, so import it by hand only outside the
  feature loader.
- **`gameable/host/server`** — running a game as the authority of a
  room, on a headless engine with no renderer (ADR 0018). It imports no three.js.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { readFile } from 'node:fs/promises';
import { createSandbox, applyOutput, NullEngineAdapter, createInputEncoder } from 'gameable/host';

const adapter = NullEngineAdapter();
const encoder = createInputEncoder(4096);

const sandbox = await createSandbox({
  mode: 'wasm',
  guestModuleUrl: new URL('./build/guest/game.js', import.meta.url).href,
  getCoreModule: (p) => readFile(new URL(p, guestDir)).then((b) => WebAssembly.compile(b)),
  getCoreBytes: (p) => readFile(new URL(p, guestDir)).then((b) => new Uint8Array(b)),
  host, // your HostApi: log, seed, nowMs, raycast, resolveId, describe, ...
});

sandbox.init({
  seed: 0x5eed1234n,
  fixedHz: 60,
  viewportWidth: 1920,
  viewportHeight: 1080,
  devMode: true,
});

for (let frame = 0; frame < 600; frame += 1) {
  const input = encoder.encode({
    frame,
    dt: 1 / 60,
    elapsed: frame / 60,
    inputState,
    bodies,
    bodyCount,
  });
  applyOutput(adapter, sandbox.tick(input));
  if (sandbox.dead) break; // a trap poisons the instance; rebuild it
}
```

The same code with `{ mode: 'direct', game, host }` runs the game's TypeScript
straight from source.

### A page whose game declares features

`clientFeatures(overrides?)` is the page's feature table: each entry is a
dynamic `import()`, so a feature the game did not declare is never downloaded.
Page-owned options ride in the overrides.

```ts
import { bindFeatures, createEngine, resolveFeatures } from 'gameable/core';
import { featuresOf } from 'gameable';
import type { CharacterBridge } from 'gameable/host/characters';
import { clientFeatures } from 'gameable/host/features';

const loaded = await resolveFeatures(
  featuresOf(definition),
  clientFeatures({ characters: { headOffset: [0, 0.78, 0] } }),
);
const engine = await createEngine({
  canvas,
  modules: [...modules, ...loaded.flatMap((f) => f.modules)],
});
const bound = await bindFeatures(loaded, engine);
const characters = bound.get('characters') as CharacterBridge | undefined;
```

### A room's authority on a server

The server entry gives a headless engine an adapter that keeps a world record
instead of a scene, the `HostApi` its sandbox imports, and the game module that
ticks it.

```ts
import { createHeadlessEngine } from 'gameable/core/headless';
import { physics } from 'gameable/physics';
import {
  createDirectSandbox,
  createGameSlot,
  createServerAdapter,
  createServerHost,
  createServerLoop,
} from 'gameable/host/server';

const slot = createGameSlot();
const engine = await createHeadlessEngine({ manifest, modules: [physics(), slot.module] });
const adapter = createServerAdapter(engine.get('physics'));
const host = createServerHost(engine.get('physics'), engine.assets, adapter, { seed: 7 });
const sandbox = createDirectSandbox({ mode: 'direct', game, host });
await slot.attach(createServerLoop(engine, sandbox, adapter, inputs, { seed: 7 }), engine.ctx);
engine.start();
```

## API

`wasmGuest(url?)` returns the compiled guest URL and core loaders for Play Solo.
`makeSandbox(host, definition, { mode?, guestUrl? }?)` selects the identical direct
or wasm guest contract. Asset URLs are host configuration, never guest asset ids.

- **`createSandbox(options)`** — `{ mode: 'direct', game, host }` or
  `{ mode: 'wasm', guestModuleUrl | instantiate, getCoreBytes, getCoreModule, host, wasi? }`.
  Returns a `Sandbox`: `init`, `tick`, `shutdown`, `snapshot`, `restore`,
  `dead`, `error`. `createDirectSandbox` is the synchronous direct-mode form.
- **`EngineAdapter`** — one method per command, plus `setCamera`, `setHud` and
  `applyTransforms(f32, count)`. `NullEngineAdapter()` records calls instead.
- **`createEngineAdapter(engine, { modules, characters? })`** — the real
  adapter over an `gameable/core` `Engine`: the entity-to-`Object3D` mapping,
  the transform pairs the renderer interpolates between, assets resolved to
  splats and glTF scenes, a placeholder mesh the shape of an entity's physics
  body until a model exists. Host modules are reached through
  `engine.get(...)`; leave one out and its commands are ignored with one
  warning. `adapter.update(dt, alpha)` is one rendered frame.
- **`createCharacterBridge(options)`**, from the separate entry point
  **`gameable/host/characters`** — turns the six `spawn-character`
  commands into a character per entity: a skinned glTF, a Gameable studio
  export (`aosrig-splat`), or a GNM splat head, each with an `Animator`. It is
  not exported from the index because it is the one file that imports
  `gameable/character`, `gameable/animation` and `gameable/splat` at
  runtime; the adapter names only the `CharacterBridge` type, so a game that
  never imports this module ships none of them. Options: `engine`, `renderer`,
  `scene`, `capacityPerCharacter`, `headOffset`, `headHeight`, `decoders`,
  `extras` (an export's optional parts and its look: `mouth`, `corrective`,
  `mouthMesh`, `mouthTextureSize`, `mouthLook`, `sharedClips`, `keepSharedFiles`,
  `pointShape`, `blend`, `kernel`, `pointHooks`), `deform` (how an export's
  points follow its bones: `'tsl'`, the default on both backends; `'wgsl'`, the
  WebGPU compute path; `'webgl-skin'`, the vertex-stage skin sorted in a
  worker), `fetch`, `loadGltf`, `shadows`, `speech`, `onLoadFailed`, `warn`,
  `log`, `loading`, `buildAhead`, `webglFallback`, `life`, `ownIdle`,
  `locomotion`, `ragdoll`. The bridge also has `upgrade(entity, src, { fadeMs })`
  (a fuller copy of an exported character swapped in), `shadows`, `loading`,
  `clipEnds`, `jointOf`, `attach`, `seat`, `hit`, `fall`, `recover` and
  `entryOf(entity)` (with `mouth`, `corrective`, `hiddenPoints`, `runtime`,
  `splat`, `measures`, `life`, `seated`, `animation` and `ragdoll` for an export). On the
  WebGL fallback exported characters still draw (the TSL passes as transform
  feedback by default, the fallback skin with `deform: 'webgl-skin'`; no mouth
  interior and no shadows there; `webglFallback: false` keeps the placeholder);
  GNM-rig and decoder characters degrade to placeholders with one warning,
  never a throw. `shadows` (default `'auto'`, a level, or `false`): characters
  cast onto places and places onto characters, from a key light read from the
  scene; `bridge.shadows` changes the level and says which source chose the
  light. `bridge.jointOf(entity, 'head' | 'root' | name)` is a joint's world
  position and turn as posed now; `bridge.attach(entity, joint, object,
offset?)` hangs a weapon or a hat on a joint; `bridge.seat(entity, { seat,
hands, feet, floor, refresh })` sits a character on objects in the scene (a
  vehicle's seat, grips and foot rests, in `createSeatedPose`'s pose) and
  `bridge.seat(entity, null)` stands it up again; its physics body is out
  while it sits; `bridge.clipEnds` are the clips
  that ended since the loop last drained them into `anim-event`s. `loading` (on
  by default): every package's files go through one ordered, counted fetch, the
  first character first (`order`, else the spawn order), a character's light
  copy (`rig.light`) before its full one (`fullCopies: false` on a phone stops
  there), the place after the first character (`bridge.loading.placeTurn()`);
  `onProgress` says bytes and files, per character and in all. `buildAhead` (on
  by default) builds a character's drawing before it is called ready, so its
  first sight never freezes. `ragdoll` (on by default with the physics module):
  every exported character's parts as bodies on the physics; `bridge.hit(entity,
{ at, direction, strength })`, `bridge.fall`, `bridge.recover`; the events
  `hit` / `fell` / `recovered` on the clip `ragdoll`. See
  `docs/character-physics.md`.
- **`clientFeatures(overrides?)`**, from **`gameable/host/features`** —
  the browser's `FeatureTable` for `resolveFeatures`. Today it has one entry,
  `characters`, which loads the bridge and binds it to the booted engine; on a
  headless engine its `bind` throws a `FeatureError`. `overrides.characters` is
  any bridge option except `engine`, `renderer` and `scene`.
- **`gameable/host/server`** — `createServerAdapter(physics, options?)`
  (an `EngineAdapter` over a `WorldRecord` and a `BodyTable`, no scene),
  `createServerHost(physics, assets, adapter, options?)` (the authority's
  `HostApi`), `createServerLoop(engine, sandbox, adapter, inputs, options?)`
  (the `game` module on a headless engine; `net.role` is always `authority`),
  plus `TransientCommands`, `WorldRecord` (with its `EntityTable` base), the
  snapshot types, and the root's
  three-free `createDirectSandbox`, `createSandbox`, `createGameSlot` and
  `applyOutput`, so a server imports nothing else from this package.
- **`createEngineHost(engine, adapter, options?)`** — the browser `HostApi`:
  `raycast`, `raycastBatch` and `overlapSphere` over the physics module, plus
  the manifest lookups. `filter.excludeEntity` is honoured by re-casting past
  the unwanted hit.
- **`createHostLoop(engine, sandbox, adapter, options?)`** — the `game`
  `EngineModule`, at order **-50**: after input, before physics, so the commands
  a tick emits are simulated by the step that follows. One fixed step is one
  guest tick: commit transforms, read input, contacts and the clips' ends,
  encode, `tick`, `applyOutput`. The post-step body rows arrive on the
  `physics:stepped` event and go straight onto the entities they drive
  (`adapter.applyBodyRows`). A dead sandbox stops the loop and raises an
  overlay.
- **The editor** — `createHostLoop` makes an `Editor` and publishes it as
  `window.__gameable.editor` (`editorOf()`; turn it off with
  `{ editor: false }`). `enter()` pauses the game (time scale 0), suspends
  the input module, and puts an orbit camera and a transform gizmo on the
  page; `actors()` lists the guest's actors from a snapshot's header
  (`peekSnapshotHeader`): class, name, props, tags, whether a level placed it
  (`editable`, its `source`) and where the page draws it; `pick(ndcX, ndcY)`
  raycasts the scene, `select(id)` attaches the gizmo, `setTransform` moves
  from numbers, `groundPoint` finds the surface under a point, `showColliders`
  draws the bodies, `levels()` and `loadLevel(name)` read and ask for the
  game's levels. Events: `selected`, `changed` (position, rotation, yaw and
  scale as the gizmo drags, and `what` names the parts the edit moved, so a
  turn is not written as a move), `contextmenu` (page pixels and the actor
  under the pointer), `missed` (a click on something that is no actor, with
  the guest entity it belongs to, 0 for the page's own), `levelRequested`.
  While editing, W A S D and the arrow keys fly the orbit camera along the
  view, Q and E (Page Down, Page Up) along the world's up, Shift faster. A move takes the actor whole, its root
  and its components, to the transform store and the bodies as a teleport,
  which holds because a paused loop runs no step;
  it is a preview, and `exit()` puts everything back. Whoever drives the
  editor keeps a layout by writing the level file (`applyLevelEdits`,
  `levelDocumentOf` in the SDK) and reloading the game.
- **Playtests** — `createHostLoop` makes a `PlaytestController` and
  publishes it as `window.__gameable.playtest` (`playtestOf()`; turn it off
  with `{ playtest: false }`). It follows the player's body, notices falls,
  respawns, stuck players and missed jumps, and keeps the game's `playtest`
  marks. What the agent sees is taken from the camera's heading: the body's
  velocity and footing, rays for walls, a height map of the ground around it
  (a 5 × 9 grid cast down from above its head, so gaps ahead and ledges above
  it both show), the goal's bearing, the next waypoint of a route to the goal,
  and the bearing of the way the run first faced and the distance back to its
  start (so a respawn facing the wrong way is not a mystery).
  The route: once a kept run has a footing and the game has said the goal,
  the level between them is scanned from above in one batch of rays
  (`LevelMap`, at most 128 × 128 cells), and `Route` plans walks and jumps
  over it, with jumps as long as the player has shown (3 m and 1.2 m up
  before any). A goal it cannot reach is a `no-route` finding that says where
  the gap is. It sees top surfaces only, and a moving platform where it was
  at the scan; the height map sees it move. `record()` keeps a person's run as a `Trace` (observations, actions,
  raw input); `train()` teaches a small policy from those runs in the page
  (behaviour cloning, no dependency); `play()` and `run({ episodes })` let it
  play, each life after the first starting again at the run's start or the
  last `playtest.checkpoint` the game marked (the player is teleported, a
  `restarted` event says so); `practice({ rounds })` lets it get better by
  playing: each round it plays with room to explore, scores every step (the
  game's rewards, wins and reaching the goal, deaths, metres gained along the route) and learns its
  own steps that went better than usual again (self-imitation), with the person's runs
  alongside; every round begins where the first did, a practised policy
  replaces the one it began with only when it scores clearly better, and
  none of practice's runs is kept;
  `pilot({ episodes })` lets the route pilot play: no recording and no
  policy, it walks the route to the goal, steps sideways toward each
  waypoint, runs (sprint held), lines up along the edge with a landing off to
  one side, and jumps at the edge where the route jumps (or onto something
  close ahead at its feet), waiting at an edge for a moving platform; its runs are kept as kind `pilot`, say where a
  player who follows the route falls short, and are what `train()` and
  `practice()` learn from when no person has recorded a run;
  `movement()` is how the player has been seen to move (walk and run speed,
  jump speed, gravity, measured from play) and `jumps()` judges every jump on
  the route against it: across and up, what a walking and a running jump
  carry there (`carry`, ballistic), what it needs, the reach left over, and
  the jump speed or gap that would leave a 30 % margin (`jumpSpeedFor`: the
  tune lab's rules run backwards to the setting a result wants); the route
  plans only jumps within 90 % of a jump's reach, rides a platform seen to
  move only when nothing else gets there, never steps or lands on a hazard
  the game said (`playtest.hazard`: spikes, enemies, followed by their body)
  and jumps a row of them it cannot go around, and scans a new level once the
  game has built it;
  `assess(runs)` reads summaries by who played them (`pilot`, `agent`,
  `human`) and says whether the game can be finished (a level is possible
  when someone reached its goal, impossible when the route has no way there),
  how hard each level is (attempts per clear) and what in its pacing tends to
  spoil the fun (a spike where most deaths happen, nothing to collect, too
  easy, punishing, stuck players, levels that get easier); a summary splits
  play by each goal the game says (`goals`, a level each) and says its `pace`;
  `replay(trace)` plays a run's input back; `summary()` sums up where
  players died and got stuck. `encodeTrace` / `decodeTrace` / `gzip` move
  traces, `Policy.toJSON` / `fromJSON` policies. Observation layout 3:
  traces and policies of layout 2 are refused; record again.
- **`createGameSlot(order?)`** — books the game module's place in the module
  order (`createEngine` wants its list before the engine exists);
  `slot.attach(loop, engine.ctx)` fills it in.
- **`createDomHud(options?)`** — the default HUD renderer: `{ text, bars,
crosshair, message }` into an overlay `div`, diffed.
- **`applyOutput(adapter, out)` / `applyCommand(adapter, command)`** — dispatch
  a `frame-output`; the command switch is exhaustive over the WIT variant.
- **`createInputEncoder(maxBodies)`** — builds `frame-input` from engine state
  with pooled objects (`frame` becomes a `BigInt` here).
- **`hostBindings(host)`** — `HostApi` to the jco import object, with the
  unversioned keys jco expects.
- **`minimalWasi(options)`** — the 18 `wasi:*` interfaces a componentize-qjs
  guest imports, with a real stderr stream so guest traps are visible.
- **`quantizeInput(input)`** — rounds the `f32` fields of a `frame-input`.
  Direct mode applies it automatically.

After its first frame a HostLoop dispatches `gameable:ready` on window, once.

## Gotchas

- **Import-object keys are unversioned.** The guest imports
  `'gameable:engine/env@0.2.0'`; the host supplies `imports['gameable:engine/env']`.
  There is no `--map`.
- **`u64` is a `bigint` on the host and a `number` in the guest.** `frame` and
  `seed` must be `BigInt`s on the way in; `env.seed()` must return a `bigint`.
- **A guest trap permanently poisons the component instance.** The sandbox
  latches `dead` and the host must build a new one rather than retry.
- **`direct` and `wasm` must produce identical hashes**; the parity test in
  `tests/boundary/` enforces it, which is why direct mode rounds its floats.
- **Host imports are synchronous only for `physics-query`.** Everything else is
  a command in `frame-output`.
- **`createEngineAdapter` needs the booted engine, and `createEngine` needs the
  module list.** Use `createGameSlot()` to break the cycle; registering a module
  after `initAll` is refused.
- **The character bridge is a subpath import, deliberately.**
  `gameable/host/characters` keeps `onnxruntime-web` out of a game with
  no characters; imported dynamically it lands in its own chunk.
- **Input edges are consumed per fixed step, not per rendered frame.** The host
  loop reads `pressed` / `released` after `gameable/input`'s own `fixedUpdate`
  (order `-100`) has published them; if the input service came from somewhere
  that is not a registered module, the loop calls `consume()` itself.
- **Placeholder meshes are lit.** They emit a quarter of their albedo so a
  scene with no lights still shows something, but add a light before deciding
  the colours are wrong.
- **The server entry is three-free; the package index is not.** The index
  re-exports `engineAdapter.ts`, which imports `three/webgpu`. A server takes
  `createDirectSandbox`, `createSandbox`, `createGameSlot` and `applyOutput`
  from `gameable/host/server`, which carries them, and never imports
  `gameable/host` itself. Take the engine from `gameable/core/headless`,
  never from the `gameable/core` root.
- **The world record only marks real changes.** A command that sets a field to
  the value it already holds (a `set-anim` sent every step) leaves `serial`
  where it was. Material parameters, expressions, look-at and clip weights are
  kept on the record's `visual` (so a late joiner's snapshot carries them), not
  in `adapter.transient`, which holds only lines, sounds, the listener and
  preloads. `world.spawned` and `world.despawned` list this tick's arrivals and
  departures and are emptied by `beginTick()`.
- **Characters need the bridge.** Without `createCharacterBridge`,
  `spawn-character` and the rest warn once each and do nothing. Capsules stand in.
- **The boundary tests are gated.** They build a real component, so the root
  `npm test` skips them. Run them with:

  ```sh
  GAMEABLE_BOUNDARY=1 npx vitest run -c tests/boundary/vitest.config.ts
  ```

Wasm sandboxes require `getCoreBytes` while a memory limit applies (512 MiB by default).
The host clamps each core before compilation and checks aggregate memory after every call.
Only trusted built-in guests may use compiled-only `getCoreModule` with
`memoryLimitBytes: null`; allocator failures still latch the sandbox dead.
