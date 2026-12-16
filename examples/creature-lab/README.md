# creature-lab

A creature package (`kind: "creature"`: its own skeleton, its skin, its own moves, no head) through the
character bridge, exactly as a game draws one: standing, playing one of its own moves by name, walking to
a spot (the game's velocity and `set-character-state`, which blend its own walk by speed), looking at a
point, and with `&physics=1` its ragdoll made from its own skeleton, hit and down. On WebGPU or the WebGL
fallback, with its frame time.

```sh
CREATURE_LAB_FILES=/path/to/packages npm run dev -w examples/creature-lab   # http://127.0.0.1:5584
node examples/creature-lab/tools/capture.mjs out/ "http://127.0.0.1:5584/?package=/@fs/path/to/packages/lion/character.json&walk=0,3.5&start=step" --frames 120
```

| Address                                                                | What runs                                                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `?package=<character.json url>`                                        | The creature through the bridge (any exported character loads too)                     |
| `&clip=walk&weight=1`                                                  | One of its moves by name                                                               |
| `&walk=0,3.5&speed=1.2`                                                | Walk to the spot, facing the way it goes (`&start=step`: from the first stepped frame) |
| `&look=3,1.2,2.5`                                                      | Look at the point                                                                      |
| `&backend=webgl`, `&deform=wgsl`                                       | The WebGL fallback; the WGSL compute skin                                              |
| `&physics=1`                                                           | A floor the physics knows and the creature's ragdoll (`__lab.hit('big')`)              |
| `&freeze=1`                                                            | Nothing moves until the first step: an exact frame, the same on every run              |
| `&yaw=60&elev=10&radius=7&tx=0&ty=0.85&tz=0.75&fov=30&size=768&w=1024` | The camera and the canvas                                                              |

`window.__lab` carries `ready`, `info` (its moves, its ragdoll's parts), `timing`, `error`, `step(n)` (the
engine's whole frame, n times at 1/60 s, then one picture), `hit`, `fall` and `sinkHash()` (the four point
buffers' fingerprints, the before-and-after check). `tools/capture.mjs` takes the pictures in a headless
browser with WebGPU.
