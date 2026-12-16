---
'@gameable/wasm-host': minor
---

Add the opt-in `guestWorker` host loop and `?guestWorker=1` play-page flag.
The wasm guest and synchronous Jolt physics run together in a worker supervised
by page-owned startup and tick deadlines, preserving `GAMEABLE_GUEST_HUNG` on
failure. Games with renderer-owned character physics report
`GAMEABLE_GUEST_WORKER_UNSUPPORTED` once and keep running on the page.
