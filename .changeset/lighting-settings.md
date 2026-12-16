---
'@gameable/splat': minor
'@gameable/sdk': minor
'@gameable/presentation': minor
'@gameable/cli': patch
---

A game can be lit from its `settings.json`: a `lighting` block names a style (`captured`, `daylight`, `golden-hour`, `overcast`, `night`, `studio`, `noir`, `neon`), a quality (`high`, `auto`, `low`), and optionally a sun, a sky, lamps (placed at a point or `near` a named thing, with their own shadows) and shadow casters. `createSceneLighting` (`gameable/splat`) makes one set of lights that relights the place, the exported characters and the meshes alike. `quality: 'auto'` makes savings that `lighting.auto` can take away one by one (`high` makes none, `low` all). The first, `bakePlace`, bakes the place's light into its gaussians once (`bakeSplatLighting`, drawn with one multiply a gaussian) rather than working it out for every gaussian every frame, and again when the lights change (`bakeDelayMs` waits for a run of changes to stop); a place lit by a flickering lamp stays live. Given the `renderer`, a replaced bake's graphics memory is freed: `setBakedLighting` now returns the buffer it replaced. `splatAssetOf(object)` gives the asset a splat object was made from. The SDK types the block (`LightingSettings`), the settings validator checks it and names the field that is wrong, and the play page lights a published game from it. The `PointLight` and `DirectionalLight` actors now say they create no light and point to `settings.json` instead. The docs gain a lighting concept page and two recipes, in their own bundle, `llms-lighting.txt`, which `gameable docs` lists.
