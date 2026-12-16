---
'@gameable/sdk': minor
'@gameable/presentation': minor
'@gameable/splat': minor
---

A second saving under `quality: 'auto'`, `lampSlots` (`lighting.auto.lampSlots: false` takes it away; `high` makes none, `low` all): the lighting keeps a fixed set of lamps in the scene, four bulbs and two spots from the start and more in steps, the unused ones dark, and hands the characters every bulb slot. A lamp added or taken away then changes no light count, so three rebuilds no mesh's or character's drawing; on the fps page a lamp added took a 283 to 467 ms frame without slots and none longer than 17 ms with them.
