---
'@gameable/character': minor
'@gameable/gameable-character': minor
'gameable': minor
---

`createCrowd` in `gameable/three`: hundreds of copies of a few characters on one stage. Each character is loaded once and every copy of it shares its records, head and clips; every copy is drawn in one cloud, sorted and drawn once; all the copies of a character are skinned in one pass per chunk, each with its own place, turn, pose and moment of its clip, and each plays its character's own idle with its life. Each copy is drawn as finely as its size on screen asks, from even detail levels worked out once per character (the points a copy keeps spread evenly over what is seen of it, grown and made opaque to cover the ones left out), so a far copy has no holes and no swollen outline. Copies out of view are left out, and a frame rate is held by thinning every copy a little more. Also: a depth of field per copy (`setFocus`), a copy's whole arrival as one even fade (`appear`), a copy that moves and looks as a character drawn on its own (`follow`, with face following available for characters without an active UV attachment), slots kept at the cloud's end for a page's own points sorted with every copy's (`extra`, `extraPoints`), and the sort's steps spent near the camera (`sortNear`). Measured on a desk RTX 4090: 600 copies of the ten public characters idling at 54 to 60 frames a second.
