/**
 * Worker rooms in ONE process, one joined player each, 600 frames at 60 Hz.
 * Run without an npm script (after installing the workspace dependencies):
 * GAMEABLE_BOUNDARY=1 node node_modules/vitest/vitest.mjs run -c tests/boundary/vitest.config.ts worker-rooms-bench --maxWorkers=2
 * Or: GAMEABLE_BOUNDARY=1 npx vitest run -c tests/boundary/vitest.config.ts worker-rooms-bench --maxWorkers=2
 * GAMEABLE_BENCH_ROOMS="1,10,20" overrides the default 1,10,12,20,32.
 * Successful runs probe N+1, then increase by 25% up to 48 rooms.
 * Stop at the first failure or process RSS >= 8 GiB. Counts share one process;
 * allocator retention means later baselines need not match the first baseline.
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { EventLoopUtilization } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';

import { engineGame } from '../../packages/rooms/src/server/host/engineGame.js';
import { WorkerRoomGame } from '../../packages/rooms/src/server/host/WorkerRoomGame.js';
import { BOUNDARY_ENABLED, ensureFixtureBuilt, FIXTURE_ASSETS } from './harness.ts';

const STEPS = 600;
const MAX_ROOMS = 48;
const RSS_LIMIT = 8 * 1024 ** 3;
const RUN_TIMEOUT = 60_000;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** @returns Whether other container work has left less than 1 GiB available. */
function memoryPressure(): boolean {
  if (process.platform !== 'linux') return false;
  const available = readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+) kB$/m)?.[1];
  return available !== undefined && Number(available) * 1024 < 1024 ** 3;
}

/** Write directly so Vitest console capture cannot discard benchmark rows. */
function print(line: string): void {
  process.stdout.write(line + '\n');
}

interface LiveRoom {
  game: WorkerRoomGame;
  worker: Worker;
  exited: Promise<void>;
  startFrame: number;
  elapsed: number;
  /** Worker event-loop utilisation when ticking began; the busy share of its thread. */
  elu: EventLoopUtilization | undefined;
  /** Busy share over the 600 frames, 0..1. */
  busy: number;
}

/** @param values Samples. @param q Quantile. @returns Nearest-rank sample. */
function percentile(values: number[], q: number): string {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
  return value === undefined ? '—' : value.toFixed(3);
}

/** @param memory Main-thread process.memoryUsage result. @returns MiB columns. */
function memoryCells(memory: {
  rss: number;
  heapUsed: number;
  external: number;
  arrayBuffers: number;
}): string {
  return [memory.rss, memory.heapUsed, memory.external, memory.arrayBuffers]
    .map((bytes) => (bytes / 1024 ** 2).toFixed(1))
    .join(' | ');
}

/** @param room Authority with its exit listener already installed. */
async function dispose(room: LiveRoom): Promise<void> {
  room.game.dispose();
  // The public API returns void. Observe the real Worker's exit so counts do
  // not overlap; force termination if graceful shutdown fails to acknowledge.
  // eslint-disable-next-line no-undef -- NodeJS is a type namespace from @types/node.
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      room.exited,
      new Promise<void>((resolve, reject) => {
        timer = setTimeout(() => {
          void room.worker.terminate().then(() => resolve(), reject);
        }, 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe.skipIf(!BOUNDARY_ENABLED)('worker rooms per process', () => {
  it('measures capacity with real worker authorities', async () => {
    const counts = (process.env.GAMEABLE_BENCH_ROOMS ?? '1,10,12,20,32').split(',').map(Number);
    if (counts.some((n) => !Number.isSafeInteger(n) || n < 1 || n > MAX_ROOMS))
      throw new Error('GAMEABLE_BENCH_ROOMS must contain integers from 1 to 48');
    const planned = [...new Set(counts)].sort((a, b) => a - b);
    const built = await ensureFixtureBuilt();
    const coreBytes = new Map<string, Uint8Array<ArrayBuffer>>();
    const bytes = async (path: string): Promise<Uint8Array<ArrayBuffer>> => {
      let value = coreBytes.get(path);
      if (!value) {
        value = new Uint8Array(await readFile(join(built.guestDir, path)));
        coreBytes.set(path, value);
      }
      return value;
    };
    const factory = engineGame({
      definition: { features: { multiplayer: { maxPlayers: 1, sendHz: 20 } } },
      guest: {
        guestModuleUrl: pathToFileURL(built.guestEntry).href,
        getCoreBytes: bytes,
        getCoreModule: async (path) => WebAssembly.compile(await bytes(path)),
      },
      seed: 7,
      manifest: {
        version: 1,
        assets: FIXTURE_ASSETS.map((id) => ({
          id,
          type: id === 'shot' ? 'audio' : id === 'arena' ? 'splat' : 'gltf',
          src: `${id}.bin`,
        })),
      },
    });
    const cpu =
      process.platform === 'linux'
        ? readFileSync('/proc/cpuinfo', 'utf8').match(/^model name\s*:\s*(.+)$/m)?.[1]
        : 'see host hardware report';
    print(
      `Worker-room bench: ${process.platform}, Node ${process.version}, CPU: ${cpu ?? 'unknown'}`,
    );
    print(
      '600 frames/room (10 simulated seconds at 60 Hz), one joined player; default 256 MiB guest/worker limits.',
    );
    print(
      'Timing: main-thread observed wall ms/600 frames and ms/frame, including worker scheduling, IPC and polling (5 ms); worker busy % is the event-loop utilisation of each room thread over its 600 frames (worker.performance.eventLoopUtilization), the CPU-cost measure; process cores is process.cpuUsage (all threads) over the same wall time. All rooms measured concurrently after all joins. Quantiles are across room totals; ms/frame divides each total by 600, not individual tick CPU times.',
    );
    print(
      'RSS covers the process including workers. heapUsed/external/arrayBuffers cover only the calling main isolate, NOT summed worker heaps. Memory sampled before startup and after ticking, before disposal; peak RSS polled during startup and ticking.',
    );
    const table = [
      '| rooms | started | completed | RSS before MiB | heap before MiB | external before MiB | buffers before MiB | RSS after MiB | heap after MiB | external after MiB | buffers after MiB | peak RSS MiB | p50 wall ms/600 | p99 wall ms/600 | p50 wall ms/frame | p99 wall ms/frame | p50 worker busy % | p99 worker busy % | process cores | first error (JSON escaped) |',
      '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |',
    ];
    print(table.join('\n'));

    let probing = false;
    let successfulCounts = 0;
    for (let index = 0; index < planned.length; index += 1) {
      const count = planned[index]!;
      const before = process.memoryUsage();
      if (before.rss >= RSS_LIMIT || memoryPressure()) {
        print('Stopped before next count: RSS >= 8 GiB or system MemAvailable < 1 GiB.');
        break;
      }
      const live: LiveRoom[] = [];
      let firstError: string | null = null;
      let cpuStart: ReturnType<typeof process.cpuUsage> | undefined;
      let wallStart = 0;
      let peakRss = before.rss;
      let pressured = false;
      let lastMemoryCheck = performance.now();
      const monitor = setInterval(() => {
        peakRss = Math.max(peakRss, process.memoryUsage.rss());
        if (performance.now() - lastMemoryCheck >= 1000) {
          pressured ||= memoryPressure();
          lastMemoryCheck = performance.now();
        }
        // Drain like the server, including while subsequent workers boot.
        for (const room of live) room.game.takeFrames(0);
      }, 5);
      try {
        for (let i = 0; i < count; i += 1) {
          if (peakRss >= RSS_LIMIT) throw new Error('Safety stop: process RSS >= 8 GiB');
          if (pressured)
            throw new Error('Safety stop: system MemAvailable < 1 GiB (shared container)');
          // Production startup already has a 30-second timeout and terminates
          // rejected workers. No detached Promise.race can leak a late boot.
          const game = await factory.create({ maxPlayers: 1 });
          expect(game).toBeInstanceOf(WorkerRoomGame);
          const authority = game as WorkerRoomGame;
          // Test-only inspection: no public disposal completion is exposed.
          const worker: unknown = Reflect.get(authority, 'worker');
          if (!(worker instanceof Worker)) throw new Error('Missing worker exit handle');
          const exited = new Promise<void>((resolve) => worker.once('exit', () => resolve()));
          live.push({
            game: authority,
            worker,
            exited,
            startFrame: 0,
            elapsed: 0,
            elu: undefined,
            busy: 0,
          });
          authority.join(0, 'bench', null);
          await authority.seatReady(0); // frame watchdog bounds join failures
          authority.snapshotFor(0); // activates encoded output, as a welcome does
        }
        for (const room of live) {
          room.startFrame = room.game.frame;
          room.elu = room.worker.performance.eventLoopUtilization();
        }
        cpuStart = process.cpuUsage();
        const started = performance.now();
        wallStart = started;
        while (live.some((room) => room.elapsed === 0)) {
          for (const room of live) {
            if (room.game.ended !== null) throw new Error(room.game.ended);
            if (room.elapsed === 0 && room.game.frame - room.startFrame >= STEPS) {
              room.elapsed = performance.now() - started;
              room.busy = room.worker.performance.eventLoopUtilization(room.elu).utilization;
            }
          }
          if (peakRss >= RSS_LIMIT) throw new Error('Safety stop: process RSS >= 8 GiB');
          if (pressured)
            throw new Error('Safety stop: system MemAvailable < 1 GiB (shared container)');
          if (performance.now() - started > RUN_TIMEOUT)
            throw new Error('Timed out waiting for 600 frames per room after 60000 ms');
          await sleep(5);
        }
      } catch (error) {
        firstError = error instanceof Error ? error.message : String(error);
      } finally {
        clearInterval(monitor);
        const after = process.memoryUsage();
        peakRss = Math.max(peakRss, after.rss);
        const elapsed = live.filter((room) => room.elapsed > 0).map((room) => room.elapsed);
        const perFrame = elapsed.map((ms) => ms / STEPS);
        const busy = live.filter((room) => room.elapsed > 0).map((room) => room.busy * 100);
        const cpu = cpuStart === undefined ? undefined : process.cpuUsage(cpuStart);
        const cores =
          cpu === undefined || wallStart === 0
            ? '—'
            : ((cpu.user + cpu.system) / 1000 / (performance.now() - wallStart)).toFixed(2);
        const row = `| ${count} | ${live.length} | ${elapsed.length} | ${memoryCells(before)} | ${memoryCells(after)} | ${(peakRss / 1024 ** 2).toFixed(1)} | ${percentile(elapsed, 0.5)} | ${percentile(elapsed, 0.99)} | ${percentile(perFrame, 0.5)} | ${percentile(perFrame, 0.99)} | ${percentile(busy, 0.5)} | ${percentile(busy, 0.99)} | ${cores} | ${JSON.stringify(firstError)?.replaceAll('|', '\\u007c')} |`;
        table.push(row);
        print(row);
        // Preserve the unmodified message as well as the table's escaped cell.
        if (firstError !== null) print('First error verbatim:\n' + firstError);
        await Promise.all(live.map(dispose));
      }
      if (firstError !== null || peakRss >= RSS_LIMIT) break;
      successfulCounts += 1;
      if (index === planned.length - 1 && count < MAX_ROOMS) {
        planned.push(Math.min(MAX_ROOMS, count + (probing ? Math.ceil(count / 4) : 1)));
        probing = true;
      } else if (count === MAX_ROOMS)
        print('Reached safety cap of 48 rooms; failure boundary not established.');
    }
    print('\nComplete worker-room table (all workers disposed):\n' + table.join('\n'));
    // A broken fixture/worker setup must not look like a successful benchmark.
    expect(successfulCounts).toBeGreaterThan(0);
  }, 3_600_000);
});
