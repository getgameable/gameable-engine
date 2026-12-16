---
'@gameable/splat': minor
'@gameable/assets': minor
'@gameable/character': minor
---

Add shadow sources: spots, suns and points placed and aimed by hand, which add no light but let what stands in a place darken it as if blocking them. `addPlace(splat, { sources })` shades a place from them (fork edit 43: one depth atlas of up to 16 tiles, the place's gaussians reading every tile that reaches them); `addCaster(object)` lets any mesh cast. The bake editor places them and writes `<name>.shadows.json` (`readShadowSources`, `writeShadowSources`); a splat entry's `shadowSources` in `assets.json` names it, the splat module reads it (`shadowSourcesOf`), and the character bridge passes it to its shadows and gains `addCaster` / `removeCaster`.
