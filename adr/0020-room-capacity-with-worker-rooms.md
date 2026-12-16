# 0020 — Room capacity is set by CPU and memory per room, not by Jolt's heap

Status: accepted

Supersedes the capacity consequence of ADR 0018 ("about 10 rooms per process"). The rest of
ADR 0018 stands.

## Context

ADR 0018 recorded that one process held 10 rooms and that 12 aborted with `Aborted(OOM)` while
building a Jolt world (observed 2 Oct). The 22 Oct physics probe found why (observed): Jolt 1.1.0's
wasm heap is a fixed 128 MiB that cannot grow, each world reserves a 10 MiB temp allocator, and
`loadJolt` is one module per thread, so the eleventh world in one thread runs out. Since then each
room runs its authority in its own worker thread (`WorkerRoomGame`).

## Decision

Plan room-server capacity from CPU and memory per room, measured per game, not from a fixed room
count. One process runs many rooms, each in its own worker with its own Jolt module. A
physics-heavy game lowers its solver steps (`physics.solver`) before it asks for more processes.

## Consequences

- Observed (2026-10-23, `specs/measurements/2026-10-23-worker-rooms-per-process.md`): 48 rooms of
  the fixture game ran in one process on a laptop, on Windows and in a Linux container, with no
  OOM; about 27 MiB RSS and 0.04 cores per room. 48 was the bench's safety cap, not a limit found.
- Inferred, not observed: the cap moved because each worker has its own Jolt heap. Not measured:
  the room-server host itself, more than 48 rooms, and a game with many awake bodies, where Jolt's
  step time (15.2 ms for 500 awake boxes at the default 10 velocity steps, measured 22 Oct) would
  dominate.
- On Windows some rooms ran behind real time while CPU was mostly idle (observed); the cause is not
  traced. Linux kept real time.
- `tests/boundary/worker-rooms-bench.test.ts` is the bench to rerun before sizing a deployment.
