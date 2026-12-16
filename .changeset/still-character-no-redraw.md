---
'@gameable/character': patch
'gameable': patch
---

A character whose pose, face and lights have not changed since the last frame no longer re-runs its deformation or forces its points to re-sort: a still studio character draws at the same frame rate as a static splat. The camera counts as a change only for a character whose points carry view-dependent colour.
