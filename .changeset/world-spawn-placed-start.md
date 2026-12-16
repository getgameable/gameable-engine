---
'@gameable/sdk': patch
'gameable': patch
---

A PlayerStart a person placed wins over a made world's own spawn. In a game that spawns at its level's PlayerStart, when the level names its place (or `null`) and its start has a facing or stands anywhere but the origin on the floor, `things.world.spawn` reports that start (the ground under it and its facing) when the world loads, so a world system that stands players on the spawn keeps them where they were placed, with no change to the game's code.
