---
'@gameable/assets': patch
'gameable': patch
---

Retry game-file connection failures from page fetch wrappers and other JavaScript realms, so scene downloads keep the same three-attempt recovery and connection diagnostic as native fetch failures.
