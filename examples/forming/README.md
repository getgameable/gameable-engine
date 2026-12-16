# forming

A studio character forms the way it forms in the Gameable studio: a cloud of fine particles waits, flies onto the
character's points in their colours, and each point fades, grows and settles in at its own moment. The points move
through a point hook (`AnimatedGaussianSplat.setPointHook`), one shader for every character on the page.

```sh
npm run dev -w examples/forming     # http://127.0.0.1:5189
```

The characters come from `examples/wasm-hello/public/characters` (`?c=greeter`, the folder `npm run import:character -w examples/wasm-hello` fills). To show a game kit's own,
name its `characters` folder:

```sh
FORMING_CHARACTERS="path/to/hollow-reign/characters" npm run dev -w examples/forming
# then http://127.0.0.1:5189/?c=Ari_claude
```

## The recipe it follows

```ts
const engine = await createEngine({
  canvas,
  manifest,
  renderer: { backend: 'webgpu', antialias: false, splatBlend: 'studio' },
});
const bridge = createCharacterBridge({
  engine,
  renderer: engine.renderer,
  scene: engine.scene,
  extras: { pointShape: 'studio', pointHooks: true },
});
// once a character draws: its splat takes the hook (src/forming.ts)
bridge.entryOf(entity)?.splat?.setPointHook(formingHook(uniforms));
```

- `splatBlend: 'studio'`: the points add up as the studio adds them.
- `pointHooks: true`: each point's rest place and group are kept for the hook (16 bytes a point).
- `antialias: false`: edge smoothing off, as the studio draws.

## Address switches

| Switch                   | What it does                                                     |
| ------------------------ | ---------------------------------------------------------------- |
| `?c=greeter`             | Which character folder                                           |
| `?n=1..4`                | How many side by side (the same hook on each: one shader)        |
| `?t=0..1`                | Hold the forming at that progress, for pictures                  |
| `?cam=px,py,pz,tx,ty,tz` | The camera and where it looks, in the character file's own frame |
| `?fov=26`                | The lens, degrees high                                           |
| `?bg=7f7f7f`             | The plain background                                             |
| `?blend=linear`          | The engine's older blend, to compare                             |
| `?hook=0`                | The characters standing without the hook, to time what it costs  |
| `?theme=dark`            | The dark stage's cloud colours                                   |
| `?wait=1.6`              | Seconds the cloud waits before the forming                       |
| `?stand=1.4`             | Seconds the character stands after it                            |

From the console, `window.__FORMING__.setProgress(p)` holds the forming at `p` and `setWaiting()` holds the waiting
cloud.
