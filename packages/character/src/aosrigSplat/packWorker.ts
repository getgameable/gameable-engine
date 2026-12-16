/**
 * Workers that pack a character's gaussians beside each other (packFast.ts `packSplitRange`, the very function the
 * page runs, its source handed to each worker): a chunk's rows, bindings and arrays go to a worker and come back
 * written. Packing 1.57 M gaussians on the page thread took about 0.8 s of a character's load (Intel Core Ultra 7); a
 * chunk of 262,144 takes about 0.14 s, and the chunks go at once.
 *
 * The workers are made from a Blob of the functions' own text (as `sog/worker.ts`), so the built package needs no
 * worker file of its own. Where a page cannot make one (no Worker, a constructor that throws), the caller packs on the
 * page as before. A worker that fails later (its script refused as it loads, an error, no answer within
 * `PACK_TIMEOUT_MS`) is let go and its jobs rejected at once, so the caller packs those chunks on the page instead of
 * waiting on it.
 */
import { packSplitRange, type PackRange } from './packFast.js';

/** A range as it goes to a worker: its typed arrays' buffers transferred, its views made again there. */
interface PackJob extends Omit<PackRange, 'data' | 'sh'> {
  /** The rows from `rowsAt`, as bytes. */
  readonly rows: ArrayBuffer;
  /** The chunk's aux words, the harmonic bytes inside them at `shByteOffset`. */
  readonly words: Uint32Array;
  readonly shByteOffset: number;
  readonly shLength: number;
}

/** What a worker hands back: the three arrays, written. */
export interface PackedArrays {
  readonly floats: Float32Array;
  readonly uints: Uint32Array;
  readonly words: Uint32Array;
}

/** The pool. */
export interface PackPool {
  readonly size: number;
  /**
   * Pack one range in a worker. The range's arrays are transferred (unusable here until the answer comes back).
   *
   * @param range The range: its `data` covers rows from `rowsAt`, its `bindings` from `bindingsAt`; `sh` is a view of
   *   `words`.
   * @param words The aux words `range.sh` is a view of.
   * @returns The arrays, written.
   */
  pack(range: PackRange, words: Uint32Array): Promise<PackedArrays>;
  dispose(): void;
}

/**
 * How long a job may wait for its worker's answer, queue included: a chunk of 262,144 takes about 0.14 s (Intel Core
 * Ultra 7), so this is reached only by a worker that is gone.
 */
export const PACK_TIMEOUT_MS = 30_000;

/** The worker's own code: answers each range with its arrays written (`pack` is packSplitRange). */
function packWorkerMain(pack: (j: unknown) => void): void {
  const scope = self as unknown as {
    onmessage: ((e: MessageEvent) => void) | null;
    postMessage: (message: unknown, transfer?: Transferable[]) => void;
  };
  scope.onmessage = (e: MessageEvent) => {
    const { id, job } = e.data as { id: number; job: PackJob };
    try {
      const sh = new Uint8Array(job.words.buffer, job.shByteOffset, job.shLength);
      pack({ ...job, data: new DataView(job.rows), sh });
      scope.postMessage({ id, floats: job.floats, uints: job.uints, words: job.words }, [
        job.floats.buffer,
        job.uints.buffer,
        job.words.buffer,
      ]);
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}

/**
 * A pool of packing workers, or null where the page cannot make them.
 *
 * @param size How many (default: the cores but two, at most 6, at least 1).
 * @returns The pool, or null.
 */
export function createPackPool(size?: number): PackPool | null {
  if (
    typeof Worker === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  )
    return null;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const n = Math.max(1, Math.min(6, size ?? cores - 2));
  let url = '';
  const workers: Worker[] = [];
  try {
    const source = `(${packWorkerMain.toString()})(${packSplitRange.toString()});`;
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    for (let k = 0; k < n; k++) workers.push(new Worker(url, { name: `aosrig-pack-${String(k)}` }));
  } catch {
    // a constructor that refused after others were made: let those go too
    for (const w of workers) w.terminate();
    if (url) URL.revokeObjectURL(url);
    return null;
  }
  const busy = workers.map(() => 0);
  const dead = workers.map(() => false);
  const waiting = new Map<
    number,
    {
      resolve: (a: PackedArrays) => void;
      reject: (e: Error) => void;
      k: number;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let next = 0;
  // a worker that errs, cannot read a message or does not answer is let go, and everything it holds is rejected now:
  // nothing more goes to it, so no job waits on a worker that will never answer
  const fail = (k: number, why: string) => {
    if (dead[k]) return;
    dead[k] = true;
    workers[k].terminate();
    for (const [id, job] of waiting)
      if (job.k === k) {
        waiting.delete(id);
        clearTimeout(job.timer);
        job.reject(new Error(`aosrig-splat: a packing worker failed (${why})`));
      }
  };
  workers.forEach((w, k) => {
    w.onmessage = (e: MessageEvent) => {
      const d = e.data as { id: number; error?: string } & Partial<PackedArrays>;
      const job = waiting.get(d.id);
      if (!job) return;
      waiting.delete(d.id);
      clearTimeout(job.timer);
      busy[k]--;
      if (d.error !== undefined) job.reject(new Error(d.error));
      else if (!d.floats || !d.uints || !d.words)
        job.reject(new Error('aosrig-splat: a packing worker answered without its arrays'));
      else job.resolve({ floats: d.floats, uints: d.uints, words: d.words });
    };
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      fail(k, e.message || 'its script did not run');
    };
    w.onmessageerror = () => {
      fail(k, 'a message it could not read');
    };
  });
  return {
    size: n,
    pack(range, words) {
      // the least busy worker still alive; none left, the caller packs on the page (nothing is transferred)
      let k = -1;
      for (let j = 0; j < workers.length; j++) if (!dead[j] && (k < 0 || busy[j] < busy[k])) k = j;
      if (k < 0) return Promise.reject(new Error('aosrig-splat: no packing worker is left'));
      busy[k]++;
      const id = next++;
      const bytes = range.data;
      // the worker's own copy of its rows (the page keeps the PLY), and its bindings
      const rows = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const bindings = range.bindings.slice();
      const job: PackJob = {
        stride: range.stride,
        rowsAt: range.rowsAt,
        lanes: range.lanes,
        rest: range.rest,
        into: range.into,
        bindings,
        bindingsAt: range.bindingsAt,
        tx: range.tx,
        ty: range.ty,
        tz: range.tz,
        start: range.start,
        count: range.count,
        floats: range.floats,
        uints: range.uints,
        shSteps: range.shSteps,
        at: range.at,
        shStride: range.shStride,
        c: range.c,
        rows,
        words,
        shByteOffset: range.sh.byteOffset,
        shLength: range.sh.length,
      };
      return new Promise<PackedArrays>((resolve, reject) => {
        const timer = setTimeout(() => {
          fail(k, `no answer in ${String(PACK_TIMEOUT_MS / 1000)} s`);
        }, PACK_TIMEOUT_MS);
        waiting.set(id, { resolve, reject, k, timer });
        workers[k].postMessage({ id, job }, [
          rows,
          bindings.buffer,
          range.floats.buffer,
          range.uints.buffer,
          words.buffer,
        ]);
      });
    },
    dispose() {
      for (const w of workers) w.terminate();
      URL.revokeObjectURL(url);
      for (const job of waiting.values()) {
        clearTimeout(job.timer);
        job.reject(new Error('aosrig-splat: the packing pool was let go'));
      }
      waiting.clear();
    },
  };
}
