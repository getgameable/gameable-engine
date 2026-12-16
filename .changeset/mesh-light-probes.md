---
'@gameable/splat': minor
---

Triangle meshes take their light from a place's light probe grid: every lit material reads the grid per pixel where the place's `assets.json` entry names `lightProbes`, in place of the scene's sky and fill inside the grid. On by default; `splat({ meshLightProbes: false })` turns it off. `createMeshLightProbes` does the same without the module.
