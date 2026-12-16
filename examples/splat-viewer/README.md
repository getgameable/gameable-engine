# splat-viewer

The reference app for `gameable/splat`: static splats, dynamic splats, the WebGL fallback
and the S1/S2 benchmarks, all from one page.

```sh
npm run dev -w examples/splat-viewer     # http://localhost:5178
npm run build -w examples/splat-viewer
npm run preview -w examples/splat-viewer # http://localhost:4178
```

`predev` and `prebuild` generate `public/models/synthetic_150k.spz` (1.9 MB, deterministic) if
it is missing, so a bare clone runs with no binary in the repository and no Git LFS.

## Modes

| Query                    | What it does                                                                     |
| ------------------------ | -------------------------------------------------------------------------------- |
| _(none)_                 | A 150 k-gaussian synthetic SPZ, loaded through the engine's asset registry       |
| `?model=<url>`           | Any `.spz`, `.ply`, `.splat`, `.ksplat`, `.sog` or a SOG folder's `meta.json`    |
| `?up=-y`                 | The file's up is -y (scans, SuperSplat scenes): turned 180° about z, as theirs   |
| `?cam=x,y,z&look=x,y,z`  | Where the camera stands and looks (world space); `?fov=<deg>` its field of view  |
| `?motion=pan`            | Stand at `?cam` and sway ±30° about the vertical, `?deg` a frame                 |
| `?hud=0`                 | No numbers over the picture                                                      |
| `?place=<url>`           | A streaming place: a bundle's `lod-meta.json` (or a `.ssog`); see `src/place.ts` |
| `?budget=<n>&sh=<0-3>`   | The place's budget in points, and its spherical-harmonics bands                  |
| `?walk=delft`            | The Delft street's published 80 s camera walk; `?walkAt=<s>` stands at a second  |
| `?mode=dynamic&n=250000` | The fork plus a WGSL producer rewriting every gaussian every frame               |
| `?backend=webgl`         | Forces the WebGL fallback. Static only — dynamic refuses, loudly                 |
| `?light=<preset>`        | A live relighting panel: `captured`, `day`, `sunset`, `spot`, `lamp`, `candle`   |
| `?bench=1`               | Runs the benchmark into `window.__AOS_BENCH__` and `<pre id="bench">`            |
| `?orbit=0`               | Stops the automatic 2°/frame orbit and lets you drag                             |
| `?deg=<n>`               | Degrees the camera turns per **frame**. Above ~1.81 forces a re-sort every frame |
| `?frames=<n>`            | Benchmark frames to measure, after 30 warm-up frames                             |

For an effects comparison, run `?bench=1&frames=120&vfx=0` and
`?bench=1&frames=120&vfx=1`. Both use the engine frame pipeline, discard 30
warm-up frames, and report wall-clock frame times with `timing: 'engine-wall-clock'`
and `vfxAlive` (0 with effects off). The effects case runs fire, magic and a
hit-sparks burst every 100 ms three metres ahead of the camera, with bloom 0.5
and vignette 0.2. GPU timestamp fields belong to the original benchmark only;
compare the two engine runs to measure the cost of effects without timestamp
readback stalls.

Interactive viewing and `?bench=1&vfx=0|1` boot through `createEngine` with the `splat()` module, which is
the path a game takes. The timestamp benchmark builds its own renderer because it needs
`trackTimestamp: true`.

## Tests

```sh
npx playwright install chromium                        # once
npx playwright test -c tests/e2e/playwright.config.ts  # from the repository root
```
