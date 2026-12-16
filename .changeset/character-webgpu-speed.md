---
'@gameable/splat': minor
'@gameable/character': patch
'gameable': patch
---

Characters draw and load faster on WebGPU. A point hook may now return `screenVariance` and `screenDimPower`: a blur added to each point's projected footprint in the vertex stage, so a lens's depth of field needs no passes over the gaussians. A character's deformation reads smaller records for the parts its UV attachment covers, and is re-sorted only when its pose or face has moved enough for the order to change (camera moves still re-sort at once). `clearSlots` clears on the GPU. Loading decodes packed splats in one pass per row, prepares the UV attachment's tables without per-row allocations, and packs a character's chunks in parallel workers; the results are the same bytes as before.
