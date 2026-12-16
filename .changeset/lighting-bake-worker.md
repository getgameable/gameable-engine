---
'@gameable/splat': minor
---

The lighting bake runs in a worker of its own (`createSplatBaker`, the same blob-worker pattern as the SOG decoder, its loop shared with the page's `bakeSplatLighting` so both give the same bytes): a change of the lights no longer stops the frame; the place draws as it was until the bake lands (`modeOf` says `baking`), and only the latest bake a place wants is drawn. `createSceneLighting` takes a `baker` to share one, and `forgetPlace(place)` stops lighting a place. `installSceneLighting` lights places added to the scene later and forgets those removed, from three's `childadded` and `childremoved`, with nothing checked per frame.
