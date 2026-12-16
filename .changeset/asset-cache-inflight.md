---
'@gameable/core': patch
'gameable': patch
---

The page's asset cache downloads a file named by its hash once when it is asked for again while the first download is still on its way (two of the same character loading at once): the second ask waits for the copy, and fetches it itself only when that download did not get into the cache.
