# Hostile game

This fixture intentionally hangs or exhausts an unprotected host. It must only
run inside a terminable execution boundary. It is source-only and can be built
with the CLI guest builder by passing this directory as `gameDir`.

Messages after joining:

- `hostile:loop`: never returns from the next tick.
- `hostile:memory`: retains and touches 16 MiB blocks until allocation fails.
- `hostile:frames`: retains another 16 MiB block every frame.
- `ping`: replies with `pong` and the guest frame, for a healthy control room.

For the init failure, use room seed `0xdead`, or pass `{"hostileInit":true}` as the guest configuration's
`options` string. This fails during init before any tick.

`packages/rooms/src/server/host/WorkerRoomGame.test.ts` builds this source with
the CLI's guest builder and runs the real component, engine and Jolt in room
workers over Colyseus. Each case checks the client error and log, with a
second room still ticking and delivering frames. Run:

```sh
npx vitest run packages/rooms/src/server/host/WorkerRoomGame.test.ts --pool=forks --maxWorkers=4
```

This is source-only, not an npm workspace. Do not run the infinite-loop case
without a worker watchdog.
