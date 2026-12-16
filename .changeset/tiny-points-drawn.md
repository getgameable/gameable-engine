---
'@gameable/splat': patch
'gameable': patch
---

The studio point shape no longer skips character or place splats based on their size on screen. The old cutoff skipped splats whose larger half-extent was under one pixel, which could leave gaps in a finely built character's skin at normal viewing distances.
