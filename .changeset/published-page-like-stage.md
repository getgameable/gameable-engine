---
'@gameable/character': minor
'@gameable/conversation': minor
'@gameable/core': minor
'@gameable/splat': minor
'gameable': minor
---

A published character's page draws it as the studio's stage does: a drawn face (`face2d.json`) hung, talking and blinking; fur and hair ending softly on the place behind them (`renderer.splatBlend: 'studio'`, where what stands in front of a character now still hides it); and a shadow on the place's floor from the place's own light, as dark as the studio's (`createSplatShadows`' `strengthOf: 'file'`). A creature whose package has no body mesh casts a shadow from its own points. New: `GaussianSplat`'s `pointsBeyond` and `setDrawSpan`, `createDrawnFace`'s `load` and `between`, and a scheduled sentence's `frames`.
