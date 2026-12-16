---
'@gameable/splat': patch
'gameable': patch
---

A point file (PLY) that is one block of floats, which a trained splat and a character's points are, is read straight into its
geometry and the page is given back every 8 ms: 85,000 points in about 45 ms where three's reader took about 450 ms in one go.
The geometry is the same, byte for byte; any other PLY is still read by three.
