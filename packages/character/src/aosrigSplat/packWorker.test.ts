import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PackRange } from './packFast.js';
import { createPackPool, PACK_TIMEOUT_MS } from './packWorker.js';

/** How each fake worker made next behaves: answers, errs as its script loads, or never answers. */
let ways: ('answer' | 'err' | 'silent')[] = [];
const made: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminated = false;
  readonly way: 'answer' | 'err' | 'silent';
  constructor() {
    this.way = ways.shift() ?? 'answer';
    made.push(this);
    // a script refused or broken as it loads: the error comes after the constructor, not from it
    if (this.way === 'err')
      queueMicrotask(() => {
        this.onerror?.({ message: 'refused', preventDefault() {} } as unknown as ErrorEvent);
      });
  }
  postMessage(message: {
    id: number;
    job: { floats: Float32Array; uints: Uint32Array; words: Uint32Array };
  }) {
    if (this.way !== 'answer' || this.terminated) return;
    const { id, job } = message;
    queueMicrotask(() => {
      this.onmessage?.({
        data: { id, floats: job.floats, uints: job.uints, words: job.words },
      } as MessageEvent);
    });
  }
  terminate() {
    this.terminated = true;
  }
}

const range = (): PackRange =>
  ({
    data: new DataView(new ArrayBuffer(16)),
    stride: 16,
    rowsAt: 0,
    bindings: new Float32Array(28),
    bindingsAt: 0,
    floats: new Float32Array(4),
    uints: new Uint32Array(4),
    sh: new Uint8Array(new Uint32Array(2).buffer, 0, 4),
  }) as unknown as PackRange;

beforeEach(() => {
  ways = [];
  made.length = 0;
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('answers a job from a working worker', async () => {
  const pool = createPackPool(2)!;
  const r = range();
  await expect(pool.pack(r, new Uint32Array(2))).resolves.toMatchObject({ floats: r.floats });
  pool.dispose();
});

it('lets go a worker whose script fails as it loads: nothing waits on it, the others take the jobs', async () => {
  ways = ['err', 'answer'];
  const pool = createPackPool(2)!;
  await Promise.resolve();
  expect(made[0].terminated).toBe(true);
  // both jobs go to the worker still alive
  await expect(
    Promise.all([pool.pack(range(), new Uint32Array(2)), pool.pack(range(), new Uint32Array(2))]),
  ).resolves.toHaveLength(2);
  pool.dispose();
});

it('rejects the job of a worker that fails after it was given one', async () => {
  ways = ['silent'];
  const pool = createPackPool(1)!;
  const job = pool.pack(range(), new Uint32Array(2));
  made[0].onerror?.({ message: 'boom', preventDefault() {} } as unknown as ErrorEvent);
  await expect(job).rejects.toThrow(/packing worker failed \(boom\)/);
  // and with no worker left, a next job is refused at once
  await expect(pool.pack(range(), new Uint32Array(2))).rejects.toThrow(/no packing worker/);
  pool.dispose();
});

it('rejects a job no worker answers within the time, and lets that worker go', async () => {
  vi.useFakeTimers();
  ways = ['silent'];
  const pool = createPackPool(1)!;
  const job = pool.pack(range(), new Uint32Array(2));
  const seen = expect(job).rejects.toThrow(/no answer in 30 s/);
  await vi.advanceTimersByTimeAsync(PACK_TIMEOUT_MS);
  await seen;
  expect(made[0].terminated).toBe(true);
  pool.dispose();
});
