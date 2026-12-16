---
'@gameable/assets': patch
'@gameable/world': patch
'@gameable/splat': patch
'@gameable/character': patch
'@gameable/audio': patch
'@gameable/core': patch
'@gameable/screens': patch
'gameable': patch
---

Resolve game file addresses against the game's own folder, including published sites nested under a CDN path. Add gameRoot, setGameRoot, gameUrl and the reserved SITE_ROOTS mounts, and apply them to manifest, world, splat, character, media and screen loaders. Explicit game: addresses opt into the game folder; service endpoints keep their site-root meaning.
