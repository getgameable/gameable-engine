---
'@gameable/splat': minor
---

`installSceneLighting` takes the game's own lighting block as a fourth argument (`{ game: definition.lighting ?? null }`) and publishes it beside the block in force as `window.__gameable.lighting.gameSettings` (null when the game has none). A tool that takes a level's own block away, such as edit mode's "Use the game's lighting", can now preview what the level will be lit with before saving. The fps and third-person templates pass it.
