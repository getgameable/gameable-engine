---
'@gameable/sdk': minor
'@gameable/presentation': minor
'@gameable/splat': minor
'@gameable/cli': patch
---

A game made from a template can be lit too: `defineGame({ lighting })` takes the same block as `settings.json`, and `definitionSettings` and the describe-only guest carry it into the bundle's settings. A game that has both must say the same in both (`Host/guest settings mismatch: lighting`). The fps and third-person templates light from it, keeping their own sun and sky when a game has none. `installSceneLighting(engine, settings, things)` (`gameable/splat`) is the one call the play page and the templates make: the places relit, the lamps' flicker run, `near` lamps placed again when a world loads.
