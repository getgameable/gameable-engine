---
'@gameable/gameable-character': minor
'@gameable/character': patch
---

`loadGameableCharacter` takes `lighting: true` to read each point's surface direction at load, and a shared cloud takes `setLighting(lights)` to light the characters in it with the scene's lights; lit with directions guessed from each point's shape, a face and a chest broke into blotches close up.
