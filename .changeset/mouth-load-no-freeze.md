---
'@gameable/character': patch
'gameable': patch
---

A character with a mouth sheet no longer holds the page still while it loads. The mouth's load-time passes find each point's nearest head vertices by cells instead of scanning every vertex, and give the page its turn between slices. On a 641,000-point character the longest still frame after the last byte went from 10 seconds to 0.35 seconds on a desk.
