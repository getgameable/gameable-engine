---
'@gameable/wasm-host': patch
'@gameable/character': patch
'gameable': patch
---

The loading order's place turn waits for the game's first step before it decides that no character is coming. A page asks
for it while it builds itself, before the game has spawned its character; "nothing is loading" was read as "nothing is
coming", so a published character's place (82 MB) went out beside everything it needed to stand. The engine adapter says
the first step once a fixed step has run, through the character bridge (`HostCharacters.stepped`,
`LoadOrder.firstStep`); a host that never does waits at most `beginWaitMs` (10 s).
