---
'@gameable/conversation': patch
---

A reply that is already playing is no longer dropped when the conversation service reports an error in the middle of it: it plays to its end, and a reply that never completes still times out.
