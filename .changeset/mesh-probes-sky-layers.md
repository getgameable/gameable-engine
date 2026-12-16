---
'@gameable/splat': patch
---

Meshes in a light probe grid: a sky or fill light on a layer the render's camera does not see is no longer taken away, so those meshes no longer come out darker than the grid. The grid's light now updates before each render, with that render's camera.
