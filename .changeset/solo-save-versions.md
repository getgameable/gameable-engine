---
'@gameable/sdk': minor
'@gameable/wasm-host': minor
'@gameable/net': minor
---

Persist solo documents in IndexedDB across page sessions. Opt into save schema
versions and ordered migrations through defineGame's save option, retaining
original documents as backups and refusing writes to saves from newer builds.
Keep schema metadata and backups when room players exchange inventory.
