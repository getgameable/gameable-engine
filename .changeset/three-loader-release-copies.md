---
'@gameable/gameable-character': patch
'@gameable/character': patch
---

`loadGameableCharacter` lets go of its copies of a character's head and deformation inputs once the card holds them, as the engine's own characters do; kept, two fighters of a million points between them held about 650 MB of page memory.
