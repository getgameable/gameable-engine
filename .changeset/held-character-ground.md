---
'@gameable/world': patch
'@gameable/physics-jolt': patch
'gameable': patch
---

A character a game holds out of the simulation gets its ground in a world whose collision comes by piece. Such a world builds ground only round what the physics lists as moving, and a body taken out with `physics.setEnabled(entity, false)` is not listed: a hero held at a PlayerStart a person placed far from the world's own spawn, until a ray down finds a floor, waited for ground nothing asked for and stayed in the fly camera. The physics now lists those characters (`readHeldCharacterRows`), and the world brings in the ground round them as it loads and on every step after, on the page and on a room's authority.
