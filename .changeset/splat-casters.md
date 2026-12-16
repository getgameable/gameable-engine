---
'@gameable/splat': minor
---

A splat prop can cast shadows: `addCaster(splat)` builds a mesh once from its opaque gaussians and draws that into the shadow maps. The splat stops receiving these shadows while it casts. Passing a splat used to draw one flat 4 m square per gaussian instead.
