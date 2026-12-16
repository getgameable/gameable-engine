---
'@gameable/character': patch
'gameable': patch
---

A character's load no longer fails or hangs when a packing worker does: a worker that errs, cannot read a message or gives no answer within 30 s is let go, and its chunks are packed on the page. A UV attachment that fails while it is prepared (a readback or its passes' compile refused) now lets go of what it made on the way, its compact records among them, instead of keeping them in video memory.
