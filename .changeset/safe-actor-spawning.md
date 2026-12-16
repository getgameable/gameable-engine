---
'@gameable/sdk': minor
---

Guard stale actor handles and pending-destroy queries. Add configurable spawn limits and trySpawnActor, with atomic actor construction and inert handles only when spawn limits are reached. Failed spawnActor construction rethrows the original error; trySpawnActor warns and returns null.
