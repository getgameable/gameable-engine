/**
 * The lighting bake off the page's thread: one worker that keeps each place's gaussians and
 * bakes them under a plan, so a change of the lights never stops the frame.
 *
 * The worker's code is the text of `bakeWorkerMain` and of the bake's own loops in
 * `bakedLighting.ts` (`bakeGaussians`, `encodeStops`, `fingerprintPositions`), joined, as the SOG
 * decode worker is made: no bundler step, no file of its own, one copy of every bake rule.
 *
 * Messages in:
 * - `{ op: 'place', key, count, positions, covariance }`: keep a place's centres and covariances
 *   (copied once; every bake after sends only its plan).
 * - `{ op: 'bake', id, key, plan }`: bake it; replies `{ id, rgb, minStops, maxStops,
 *   fingerprint, count, ms }`, the bytes transferred.
 * - `{ op: 'forget', key }`: drop a place.
 * A failed bake replies `{ id, error }`.
 */
import {
  bakeGaussians,
  encodeStops,
  fingerprintPositions,
  planSplatBake,
  type SplatBakedLighting,
  type SplatLightingRecipe,
} from './bakedLighting.js';
import type { SplatAsset } from './static.js';

/** What a bake gives back. */
export interface SplatBakeResult {
  /** The bake, ready for `setBakedLighting`. */
  readonly bake: SplatBakedLighting;
  /** Milliseconds the bake took where it ran. */
  readonly ms: number;
}

/**
 * Where bakes run. {@link createSplatBaker} gives the worker when the page can start one, else
 * the page's own thread.
 */
export interface SplatBaker {
  /** `worker` or `page`. */
  readonly where: 'worker' | 'page';
  /**
   * Bake a splat under a recipe.
   *
   * @param asset The decoded splat (float positions and a covariance attribute).
   * @param recipe The lights and the mix.
   * @returns The bake; rejects on a recipe live lighting would refuse.
   */
  bake(asset: SplatAsset, recipe: SplatLightingRecipe): Promise<SplatBakeResult>;
  /**
   * Drop what is kept for a splat.
   *
   * @param asset The splat.
   */
  forget(asset: SplatAsset): void;
  /** Stop the worker; bakes in flight reject. */
  dispose(): void;
}

/** A place's arrays, as the worker reads them. */
interface Arrays {
  readonly positions: Float32Array;
  readonly covariance: Float32Array;
}

/**
 * A splat's centres and covariances.
 *
 * @param asset The splat.
 * @returns Its arrays.
 * @throws {RangeError} When it has no float positions or no covariance.
 */
function arraysOf(asset: SplatAsset): Arrays {
  const position = asset.geometry.getAttribute('position') as { array: unknown } | undefined;
  const covariance = asset.geometry.getAttribute('covariance') as { array: unknown } | undefined;
  if (!(position?.array instanceof Float32Array))
    throw new RangeError('the splat has no float position attribute');
  if (!(covariance?.array instanceof Float32Array))
    throw new RangeError('the splat has no float covariance attribute');
  return { positions: position.array, covariance: covariance.array };
}

/**
 * The worker's whole program, run on `self`. Its helpers come in as arguments: this text is
 * joined with theirs and run apart from any module.
 *
 * @param scope The worker's global scope.
 * @param bake `bakeGaussians`.
 * @param encode `encodeStops`.
 * @param fingerprint `fingerprintPositions`.
 */
export function bakeWorkerMain(
  scope: {
    onmessage: ((event: MessageEvent) => void) | null;
    postMessage(message: unknown, transfer?: Transferable[]): void;
  },
  bake: typeof bakeGaussians,
  encode: typeof encodeStops,
  fingerprint: typeof fingerprintPositions,
): void {
  const places = new Map<
    number,
    { positions: Float32Array; covariance: Float32Array; count: number; fingerprint: number }
  >();
  scope.onmessage = (event: MessageEvent) => {
    const message = event.data as {
      op: string;
      id?: number;
      key: number;
      count?: number;
      positions?: Float32Array;
      covariance?: Float32Array;
      plan?: Parameters<typeof bakeGaussians>[3];
    };
    if (message.op === 'place' && message.positions && message.covariance) {
      const count = message.count ?? 0;
      places.set(message.key, {
        positions: message.positions,
        covariance: message.covariance,
        count,
        fingerprint: fingerprint(message.positions, count),
      });
    } else if (message.op === 'forget') places.delete(message.key);
    else if (message.op === 'bake') {
      try {
        const place = places.get(message.key);
        if (place === undefined || message.plan === undefined)
          throw new Error(`no place ${String(message.key)} to bake`);
        const started = performance.now();
        const codes = encode(bake(place.positions, place.covariance, place.count, message.plan));
        scope.postMessage(
          {
            id: message.id,
            rgb: codes.rgb,
            minStops: codes.minStops,
            maxStops: codes.maxStops,
            fingerprint: place.fingerprint,
            count: place.count,
            ms: performance.now() - started,
          },
          [codes.rgb.buffer],
        );
      } catch (error) {
        scope.postMessage({
          id: message.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };
}

/**
 * The worker's code: the bake's loops and {@link bakeWorkerMain}, joined, then started on `self`.
 *
 * @returns JavaScript source for a classic worker.
 *
 * @example
 * ```ts
 * // Inside gameable/splat, as createSplatBaker starts it.
 * const url = URL.createObjectURL(new Blob([bakeWorkerSource()], { type: 'text/javascript' }));
 * const worker = new Worker(url);
 * ```
 */
export function bakeWorkerSource(): string {
  return [
    bakeGaussians.toString(),
    encodeStops.toString(),
    fingerprintPositions.toString(),
    bakeWorkerMain.toString(),
    `${bakeWorkerMain.name}(self, ${bakeGaussians.name}, ${encodeStops.name}, ${fingerprintPositions.name});`,
  ].join('\n');
}

/**
 * A typed array the worker can take a copy of without copying the whole buffer it sits in (a
 * view's own bytes only).
 *
 * @param array The array.
 * @returns It, or a copy of just its part of the buffer.
 */
function ownBytes(array: Float32Array): Float32Array {
  return array.byteOffset === 0 && array.byteLength === array.buffer.byteLength
    ? array
    : array.slice();
}

/** Bakes on the page's thread: what runs where no worker can start (node, tests, a strict CSP). */
function pageBaker(): SplatBaker {
  return {
    where: 'page',
    bake(asset, recipe) {
      try {
        const started = performance.now();
        const { positions, covariance } = arraysOf(asset);
        const codes = encodeStops(
          bakeGaussians(positions, covariance, asset.count, planSplatBake(recipe)),
        );
        return Promise.resolve({
          bake: {
            count: asset.count,
            fingerprint: fingerprintPositions(positions, asset.count),
            ...codes,
            recipe,
          },
          ms: performance.now() - started,
        });
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    forget() {
      // Nothing is kept.
    },
    dispose() {
      // Nothing runs.
    },
  };
}

/**
 * Where to bake: a worker when the page can start one (a bake of a million and a half gaussians
 * then never stops the frame), else the page's thread, with the same results either way.
 *
 * @returns The baker.
 *
 * @example
 * ```ts
 * import { createSplatBaker } from 'gameable/splat';
 *
 * const baker = createSplatBaker();
 * const { bake } = await baker.bake(asset, recipe);
 * place.setBakedLighting(bake);
 * ```
 */
export function createSplatBaker(): SplatBaker {
  if (
    typeof Worker === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  )
    return pageBaker();
  let worker: Worker;
  const url = URL.createObjectURL(new Blob([bakeWorkerSource()], { type: 'text/javascript' }));
  try {
    worker = new Worker(url, { name: 'gameable-bake' });
  } catch {
    // A page whose content policy refuses a worker made from a blob: bake here instead.
    return pageBaker();
  } finally {
    URL.revokeObjectURL(url);
  }
  const keys = new WeakMap<SplatAsset, number>();
  const pending = new Map<
    number,
    {
      resolve: (result: SplatBakeResult) => void;
      reject: (error: Error) => void;
      recipe: SplatLightingRecipe;
    }
  >();
  let nextKey = 1;
  let nextId = 1;
  let disposed = false;
  worker.onmessage = (
    event: MessageEvent<{
      id: number;
      error?: string;
      rgb?: Uint8Array;
      minStops?: number;
      maxStops?: number;
      fingerprint?: number;
      count?: number;
      ms?: number;
    }>,
  ) => {
    const data = event.data;
    const waiting = pending.get(data.id);
    if (waiting === undefined) return;
    pending.delete(data.id);
    if (data.error !== undefined || data.rgb === undefined) {
      waiting.reject(new Error(data.error ?? 'the bake worker sent no bytes'));
      return;
    }
    waiting.resolve({
      bake: {
        count: data.count ?? 0,
        fingerprint: data.fingerprint ?? 0,
        rgb: data.rgb,
        minStops: data.minStops ?? 0,
        maxStops: data.maxStops ?? 0,
        recipe: waiting.recipe,
      },
      ms: data.ms ?? 0,
    });
  };
  worker.onerror = (event) => {
    event.preventDefault();
    for (const waiting of pending.values())
      waiting.reject(new Error(`the bake worker failed: ${event.message}`));
    pending.clear();
  };
  return {
    where: 'worker',
    bake(asset, recipe) {
      if (disposed) return Promise.reject(new Error('the baker is disposed'));
      let plan;
      try {
        plan = planSplatBake(recipe);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
      let key = keys.get(asset);
      if (key === undefined) {
        let arrays: Arrays;
        try {
          arrays = arraysOf(asset);
        } catch (error) {
          return Promise.reject(error instanceof Error ? error : new Error(String(error)));
        }
        key = nextKey;
        nextKey += 1;
        keys.set(asset, key);
        worker.postMessage({
          op: 'place',
          key,
          count: asset.count,
          positions: ownBytes(arrays.positions),
          covariance: ownBytes(arrays.covariance),
        });
      }
      const id = nextId;
      nextId += 1;
      return new Promise<SplatBakeResult>((resolve, reject) => {
        pending.set(id, { resolve, reject, recipe });
        worker.postMessage({ op: 'bake', id, key, plan });
      });
    },
    forget(asset) {
      const key = keys.get(asset);
      if (key === undefined) return;
      keys.delete(asset);
      worker.postMessage({ op: 'forget', key });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      worker.terminate();
      for (const waiting of pending.values()) waiting.reject(new Error('the baker is disposed'));
      pending.clear();
    },
  };
}
