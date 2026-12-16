---
'@gameable/animation': minor
'@gameable/character': patch
'gameable': minor
---

The fight pack is no longer in the packages. `FIGHT_MOTION_URL` is its address on the engine's site, and the character bridge fetches it when the first fighter asks; a game that must work offline passes a pack of its own (`fight: { set }`).
