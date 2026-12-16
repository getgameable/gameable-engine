---
'@gameable/sdk': minor
'@gameable/presentation': minor
'@gameable/splat': minor
---

A level file can carry its own `lighting` block, beside its `place`: `validateLevel` takes it, `applyLevelEdits` sets it with `{ op: 'lighting' }` (edit mode's way to save it), and `definitionSettings` checks every level's block as settings.json's is checked, naming the level. `lightingOf(game, level?)` gives the block a run lights from (its start level's, else the game's); the fps and third-person templates and the bundle's settings take it. The page's lighting is published as `window.__gameable.lighting` (`pageLighting()`): the block in force, every number it comes to, the style and colour names, and a live `preview` nothing saves.
