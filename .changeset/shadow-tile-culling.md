---
'@gameable/splat': patch
---

Shadow maps cost less to draw: each tile draws only the characters and plain-mesh casters its camera can see, and an empty shadow source tile is skipped. A hidden place takes no shadow source tiles and no longer asks for the key light's map. Skinned meshes given to `addCaster` still draw into every tile.
