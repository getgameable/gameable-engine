# splat-bake

The bake editor: light a splat, check the bake against the live lighting, and write the bake
(`<name>.light.bin`) for a game.

```sh
npm run dev -w examples/splat-bake      # http://localhost:5440
```

1. Drop a `.spz`, `.ply`, `.splat`, `.ksplat` or `.sog` on the page (or open
   `?src=/path/to/arena.spz`; `?up=-y` turns over a splat whose up is −y).
2. Add lights (Sun, Spot, Lamp, Sky, Fill), pick one to move it with the gizmo, set its
   colour and intensity. **Captured** is how much of the splat's own light stays (0 de-lights it
   fully), **Lights** how much the new lights add, **Wrap** how far light reaches past an edge.
   Get around with the mouse (orbit, pan, zoom) or fly: **W A S D** move, **Q** / **E** down
   and up, **Shift** four times as fast, and **Speed** (or **[** / **]**) sets how fast.
   **F** focuses the selected light: a sun, spot or lamp is framed close up, ready for the
   gizmo; a sky is looked toward from the splat's middle; a fill frames the whole splat.
3. Switch **Live** / **Baked** / **Original**. Live and Baked should look the same: Baked is the
   file's bytes drawn as the game draws them.
4. **Write bake** downloads `<name>.light.bin`.
5. **Shadow sources** (WebGPU): where the shadows of what stands in the place fall from. They
   add no light; the capture already holds it. **+ Spot** (a cone), **+ Sun** (parallel, over
   everything that casts) and **+ Point** (every way; it takes six of the sixteen tiles). Each
   has **Strength** (how dark) and **Softness** (how wide the edge); a spot and a point have
   **Range**, a spot an **Angle**. Pick one and move it with the gizmo: **G** moves, **R**
   turns a spot or a sun (its arrow and cone point the way). Tick **Test caster** for a figure
   to drag about and see the shadows as a game draws them; **F** focuses it, or the selected
   source. **Write shadows** downloads `<name>.shadows.json`; **Open shadows** (or dropping
   it) brings the sources back.
6. **Light probes**: the light at each place in the room, baked from the splat's own colours;
   an exported character standing there is lit by it in a game (by a window brighter than in a
   corner). **Spacing** is the metres between probes, **Height** the first layer's height over
   the floor, **Layers** how many (up to 5), **Layer gap** the metres
   between them. **Bake** works a probe at a time, with
   **Cancel**. Tick **Test ball**, move it with the gizmo and it is shaded from the grid where it
   is. **Write probes** downloads `<name>.probes.json`; **Open probes** (or dropping it) brings
   it back.

In the game, put the files beside the splat and name them in the entry; nothing else changes:

```json
{
  "id": "arena",
  "type": "splat",
  "src": "arena.spz",
  "bakedLighting": "arena.light.bin",
  "shadowSources": "arena.shadows.json",
  "lightProbes": "arena.probes.json"
}
```

With shadow sources, the avatars' shadows on the place fall from them (and from any mesh a game
gives to `bridge.shadows.addCaster`) instead of from the light the engine reads from the capture.
With light probes, a lit exported character (`bridge.lighting.set`) takes its surrounding light
from the grid where it stands, and the light's own `ambient` outside it.

A bake belongs to one version of one splat. If the splat is exported again, the game warns
(`"arena" is drawn unbaked: …`) and draws it unbaked: open the new splat, then the old bake
(**Open bake**, or drop it), which brings back its lights, and write it again.

The bake is worked out on the page's main thread, about a second per few million gaussians;
splat shadows are not baked.
