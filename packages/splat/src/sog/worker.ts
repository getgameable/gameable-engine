/**
 * The SOG decode worker and the pool that runs it.
 *
 * The worker's code is the text of `workerMain` and of the three decode functions in
 * `decode.ts`, joined (`workerSource`), the same pattern as the character package's WebGL skin
 * worker: no bundler step, no file of its own, no second copy of any decode rule.
 *
 * Messages in (each carries an `id` the reply repeats):
 * - `{ op: 'image', bytes }`: decode one image; replies `{ image }` (its bytes transferred).
 * - `{ op: 'load', key, meta, urls | files, maxShDegree }`: fetch (or take) a SOG's images, decode them and keep the
 *   tables under `key`; replies `{ count, shDegree, bytes, ms }`.
 * - `{ op: 'expand', key, ranges, shDegree }`: decode the gaussians in `ranges` (offset, count pairs) into three's
 *   storage layout (`center`, `covA`, `covB` vec4s, `color` words, `sh1..3` words); replies with them, transferred.
 * - `{ op: 'unload', key }`: forget a file.
 * Replies to a failed op carry `{ error }`.
 */
import { decodeImageRGBA, decodeSogRange, prepareSogTables } from './decode.js';
import type { SogImage, SogMeta } from './decode.js';
import { decodeWebpLossless } from './webp.js';

/** The storage-layout arrays an `expand` returns, for `count` gaussians. */
export interface SogExpanded {
  /** Gaussians in the arrays. */
  readonly count: number;
  /** `count * 4` floats: centre xyz, w = 0. */
  readonly center: Float32Array;
  /** `count * 4` floats: `c00 c01 c02 c11`. */
  readonly covA: Float32Array;
  /** `count * 4` floats: `c12 c22 0 0`. */
  readonly covB: Float32Array;
  /** `count` colour words. */
  readonly color: Uint32Array;
  /** `count * 3` band-1 words, or null. */
  readonly sh1: Uint32Array | null;
  /** `count * 4` band-2 words, or null. */
  readonly sh2: Uint32Array | null;
  /** `count * 6` band-3 words, or null. */
  readonly sh3: Uint32Array | null;
}

/** What `load` reports. */
export interface SogLoaded {
  /** Gaussians in the file. */
  readonly count: number;
  /** Degree the tables keep. */
  readonly shDegree: number;
  /** Bytes fetched. */
  readonly bytes: number;
  /** Bytes the worker keeps for the file (its texels and tables) until it is unloaded. */
  readonly heldBytes: number;
  /** Fetch + decode time inside the worker. */
  readonly ms: number;
  /** Each image's decode time (ms), in the order of the meta's files. */
  readonly imageMs?: readonly number[];
  /** Each image's wait in its worker's queue and its fetch (ms). */
  readonly imageWaitMs?: readonly number[];
  readonly imageFetchMs?: readonly number[];
}

/** The slice of a worker scope `workerMain` uses, so a test can run it on a fake. */
export interface WorkerScopeLike {
  onmessage: ((event: { data: unknown }) => void) | null;
  onmessageerror?: (() => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

/**
 * The worker's entry point. Self-contained: its text is the worker's code.
 *
 * @param scope `self` in the worker.
 * @param prepare `prepareSogTables`.
 * @param decode `decodeSogRange`.
 * @param decodeImage `decodeImageRGBA`.
 * @param decodeLossless `decodeWebpLossless`.
 * @returns Nothing.
 */
export function workerMain(
  scope: WorkerScopeLike,
  prepare: typeof prepareSogTables,
  decode: typeof decodeSogRange,
  decodeImage: typeof decodeImageRGBA,
  decodeLossless: typeof decodeWebpLossless,
): void {
  const files = new Map<string, { tables: ReturnType<typeof prepareSogTables>; batch?: number }>();
  const glState: { gl?: WebGL2RenderingContext | null } = {};
  const imageOf = async (bytes: Uint8Array): Promise<SogImage> =>
    decodeImage(bytes, glState, decodeLossless);

  interface Message {
    readonly id: number;
    readonly op: string;
    readonly index?: number;
    readonly peer?: number;
    readonly port?: MessagePort;
    readonly names?: readonly string[];
    readonly batch?: number;
    readonly deliver?: { readonly to: number; readonly batch: number; readonly name: string };
    readonly expand?: Int32Array;
    readonly postedAt?: number;
    readonly key?: string;
    readonly bytes?: Uint8Array;
    readonly meta?: SogMeta;
    readonly url?: string;
    readonly urls?: Record<string, string>;
    readonly files?: Record<string, Uint8Array>;
    readonly images?: Record<string, SogImage>;
    readonly fetched?: number;
    readonly maxShDegree?: number;
    readonly ranges?: Int32Array;
    readonly shDegree?: number;
  }

  /** An image on its way to the worker that assembles its file. */
  interface Parcel {
    readonly batch: number;
    readonly name: string;
    readonly image: SogImage;
    readonly fetched: number;
  }
  /** A file being assembled here from images other workers decode. */
  interface Assembly {
    readonly id: number;
    readonly key: string;
    readonly meta: SogMeta;
    readonly names: readonly string[];
    readonly maxShDegree: number;
    readonly expand: Int32Array | null;
    readonly shDegree: number;
    readonly started: number;
  }
  const self = { index: -1 };
  const ports = new Map<number, MessagePort>();
  const assemblies = new Map<number, Assembly>();
  const stash = new Map<number, Map<string, Parcel>>();
  let latestBatch = 0;
  const reportMessageError = (): void => {
    scope.postMessage({ fatal: 'messageerror while receiving a request or decoded image' });
  };
  scope.onmessageerror = reportMessageError;

  const heldBytesOf = (tables: ReturnType<typeof prepareSogTables>): number =>
    tables.meansL.byteLength +
    tables.meansU.byteLength +
    tables.quats.byteLength +
    tables.scales.byteLength +
    tables.sh0.byteLength +
    (tables.labels?.byteLength ?? 0) +
    tables.means.byteLength +
    (tables.sh1?.byteLength ?? 0) +
    (tables.sh2?.byteLength ?? 0) +
    (tables.sh3?.byteLength ?? 0);

  const tablesFrom = (
    meta: SogMeta,
    get: (name: string | undefined) => SogImage | undefined,
    maxShDegree: number,
  ): ReturnType<typeof prepareSogTables> =>
    prepare(
      meta,
      {
        meansL: get(meta.means.files[0]) as SogImage,
        meansU: get(meta.means.files[1]) as SogImage,
        quats: get(meta.quats.files[0]) as SogImage,
        scales: get(meta.scales.files[0]) as SogImage,
        sh0: get(meta.sh0.files[0]) as SogImage,
        centroids: get(meta.shN?.files[0]),
        labels: get(meta.shN?.files[1]),
      },
      maxShDegree,
    );

  // three's storage layout for ranges of a held file, and what to transfer
  const expandRanges = (
    tables: ReturnType<typeof prepareSogTables>,
    ranges: Int32Array,
    shDegree: number,
  ): { out: SogExpanded; transfer: Transferable[] } => {
    let count = 0;
    for (let r = 1; r < ranges.length; r += 2) count += ranges[r] ?? 0;
    const degree = Math.min(shDegree, tables.shDegree);
    const out = {
      count,
      center: new Float32Array(count * 4),
      covA: new Float32Array(count * 4),
      covB: new Float32Array(count * 4),
      color: new Uint32Array(count),
      sh1: degree >= 1 ? new Uint32Array(count * 3) : null,
      sh2: degree >= 2 ? new Uint32Array(count * 4) : null,
      sh3: degree >= 3 ? new Uint32Array(count * 6) : null,
    };
    const target = {
      center: out.center,
      centerStride: 4,
      covA: out.covA,
      covAStride: 4,
      covB: out.covB,
      covBStride: 4,
      covBOffset: 0,
      color: out.color,
      sh1: out.sh1,
      sh2: out.sh2,
      sh3: out.sh3,
    };
    let at = 0;
    for (let r = 0; r + 1 < ranges.length; r += 2) {
      const offset = ranges[r] ?? 0;
      const n = Math.min(ranges[r + 1] ?? 0, tables.count - offset);
      if (n > 0) decode(tables, offset, n, target, at);
      at += ranges[r + 1] ?? 0;
    }
    const transfer: Transferable[] = [
      out.center.buffer,
      out.covA.buffer,
      out.covB.buffer,
      out.color.buffer,
    ];
    if (out.sh1 !== null) transfer.push(out.sh1.buffer);
    if (out.sh2 !== null) transfer.push(out.sh2.buffer);
    if (out.sh3 !== null) transfer.push(out.sh3.buffer);
    return { out, transfer };
  };

  const tryFinish = (batch: number): void => {
    const entry = assemblies.get(batch);
    const parcels = stash.get(batch);
    if (entry === undefined || parcels === undefined) return;
    for (const name of entry.names) if (!parcels.has(name)) return;
    assemblies.delete(batch);
    stash.delete(batch);
    try {
      const tables = tablesFrom(
        entry.meta,
        (name) => (name === undefined ? undefined : parcels.get(name)?.image),
        entry.maxShDegree,
      );
      let fetched = 0;
      for (const parcel of parcels.values()) fetched += parcel.fetched;
      const loaded = {
        count: tables.count,
        shDegree: tables.shDegree,
        bytes: fetched,
        heldBytes: heldBytesOf(tables),
        ms: performance.now() - entry.started,
      };
      if (entry.expand !== null) {
        const { out, transfer } = expandRanges(tables, entry.expand, entry.shDegree);
        scope.postMessage({ id: entry.id, loaded, expanded: out }, transfer);
      } else {
        scope.postMessage({ id: entry.id, loaded });
      }
      files.set(entry.key, { tables, batch });
    } catch (error) {
      scope.postMessage({
        id: entry.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const accept = (parcel: Parcel): void => {
    // Peer delivery can beat the parent's assemble message. An earlier batch without an
    // assembly has already finished or been cancelled, so drop late images for that batch.
    const { batch } = parcel;
    if (batch <= latestBatch && !assemblies.has(batch)) return;
    let parcels = stash.get(batch);
    if (parcels === undefined) {
      parcels = new Map<string, Parcel>();
      stash.set(batch, parcels);
    }
    parcels.set(parcel.name, parcel);
    tryFinish(batch);
  };

  const handle = async (message: Message): Promise<void> => {
    const { id, op } = message;
    if (op === 'image' && (message.bytes !== undefined || message.url !== undefined)) {
      const startedAt = Date.now();
      let bytes = message.bytes;
      if (bytes === undefined) {
        const url = message.url ?? '';
        const response = await fetch(url);
        if (!response.ok) throw new Error(`fetch ${url}: ${String(response.status)}`);
        bytes = new Uint8Array(await response.arrayBuffer());
      }
      const decodeStarted = performance.now();
      const image = await imageOf(bytes);
      const ms = performance.now() - decodeStarted;
      const deliver = message.deliver;
      if (deliver !== undefined) {
        // straight to the worker assembling the file: the page's thread is not in the way
        const parcel = {
          batch: deliver.batch,
          name: deliver.name,
          image,
          fetched: bytes.byteLength,
        };
        if (deliver.to === self.index) accept(parcel);
        else {
          const port = ports.get(deliver.to);
          if (port === undefined) throw new Error(`no port to worker ${String(deliver.to)}`);
          port.postMessage(parcel, [image.data.buffer]);
        }
        scope.postMessage({
          id,
          fetched: bytes.byteLength,
          ms,
          waitedMs: startedAt - (message.postedAt ?? startedAt),
          fetchMs: Date.now() - startedAt - ms,
        });
        return;
      }
      scope.postMessage({ id, image, fetched: bytes.byteLength, ms }, [image.data.buffer]);
      return;
    }
    if (op === 'init' && message.index !== undefined) {
      self.index = message.index;
      return;
    }
    if (op === 'port' && message.peer !== undefined && message.port !== undefined) {
      const port = message.port;
      ports.set(message.peer, port);
      port.onmessage = (event: MessageEvent<Parcel>) => {
        accept(event.data);
      };
      port.onmessageerror = reportMessageError;
      return;
    }
    if (
      op === 'assemble' &&
      message.key !== undefined &&
      message.meta !== undefined &&
      message.batch !== undefined
    ) {
      const { batch } = message;
      latestBatch = batch;
      assemblies.set(batch, {
        id,
        key: message.key,
        meta: message.meta,
        names: message.names ?? [],
        maxShDegree: message.maxShDegree ?? 3,
        expand: message.expand ?? null,
        shDegree: message.shDegree ?? 3,
        started: performance.now(),
      });
      tryFinish(batch);
      return;
    }
    if (op === 'cancel' && message.batch !== undefined && message.key !== undefined) {
      const { batch, key } = message;
      const entry = assemblies.get(batch);
      assemblies.delete(batch);
      stash.delete(batch);
      if (files.get(key)?.batch === batch) files.delete(key);
      // An assemble that failed to post can still have images in flight.
      latestBatch = Math.max(latestBatch, batch);
      if (entry !== undefined) scope.postMessage({ id: entry.id, error: 'cancelled' });
      return;
    }
    if (op === 'load' && message.key !== undefined && message.meta !== undefined) {
      const started = performance.now();
      const meta = message.meta;
      const names: string[] = [
        ...meta.means.files,
        ...meta.quats.files,
        ...meta.scales.files,
        ...meta.sh0.files,
        ...(meta.shN !== undefined && (message.maxShDegree ?? 3) > 0 ? meta.shN.files : []),
      ];
      let fetched = message.fetched ?? 0;
      const images = await Promise.all(
        names.map(async (name) => {
          const given = message.images?.[name];
          if (given !== undefined) return given;
          let bytes = message.files?.[name];
          if (bytes === undefined) {
            const url = message.urls?.[name];
            if (url === undefined) throw new Error(`no bytes and no url for ${name}`);
            const response = await fetch(url);
            if (!response.ok) throw new Error(`fetch ${url}: ${String(response.status)}`);
            bytes = new Uint8Array(await response.arrayBuffer());
          }
          fetched += bytes.byteLength;
          return imageOf(bytes);
        }),
      );
      const byName = new Map<string, SogImage>();
      names.forEach((name, index) => byName.set(name, images[index]));
      const tables = tablesFrom(
        meta,
        (name) => (name === undefined ? undefined : byName.get(name)),
        message.maxShDegree ?? 3,
      );
      files.set(message.key, { tables });
      scope.postMessage({
        id,
        loaded: {
          count: tables.count,
          shDegree: tables.shDegree,
          bytes: fetched,
          // what the worker keeps for this file: the texels and the tables
          heldBytes: heldBytesOf(tables),
          ms: performance.now() - started,
        },
      });
      return;
    }
    if (op === 'expand' && message.key !== undefined && message.ranges !== undefined) {
      const tables = files.get(message.key)?.tables;
      if (tables === undefined) throw new Error(`file ${message.key} is not loaded`);
      const { out, transfer } = expandRanges(
        tables,
        message.ranges,
        message.shDegree ?? tables.shDegree,
      );
      scope.postMessage({ id, expanded: out }, transfer);
      return;
    }
    if (op === 'unload' && message.key !== undefined) {
      files.delete(message.key);
      scope.postMessage({ id, unloaded: true });
      return;
    }
    throw new Error(`unknown op ${op}`);
  };

  // say it is running: the pool waits for this before the first files are asked for
  scope.postMessage({ ready: true });
  scope.onmessage = (event) => {
    const message = event.data as Message;
    handle(message).catch((error: unknown) => {
      scope.postMessage({
        id: message.id,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  };
}

/**
 * The worker's code: the decode functions and `workerMain`, joined, then started on `self`.
 *
 * @returns JavaScript source for a classic worker.
 */
export function workerSource(): string {
  return [
    prepareSogTables.toString(),
    decodeSogRange.toString(),
    decodeImageRGBA.toString(),
    decodeWebpLossless.toString(),
    workerMain.toString(),
    `${workerMain.name}(self, ${prepareSogTables.name}, ${decodeSogRange.name}, ${decodeImageRGBA.name}, ${decodeWebpLossless.name});`,
  ].join('\n');
}

/** A decode request in flight. */
interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/** One worker and the requests waiting for its replies. */
interface PoolWorker {
  readonly worker: Worker;
  readonly pending: Map<number, Pending>;
  ready: boolean;
  stopped: boolean;
}

/**
 * A small pool of SOG decode workers.
 *
 * Images and files go to the least busy worker; a file's later `expand`s go to the worker that
 * holds it. Without `Worker` (node, tests) it is not constructed; callers decode in place.
 */
export class SogWorkerPool {
  readonly #workers: PoolWorker[] = [];
  readonly #home = new Map<string, { worker: PoolWorker; batch: number }>();
  #resolveReady: () => void = () => undefined;
  #rejectReady: (error: Error) => void = () => undefined;
  readonly #ready = new Promise<void>((resolve, reject) => {
    this.#resolveReady = resolve;
    this.#rejectReady = reject;
  });
  #nextId = 1;
  #nextBatch = 1;
  #failure?: Error;
  #disposed?: Error;

  /**
   * Start `size` workers.
   *
   * @param size How many; defaults to half the logical processors, between 2 and 8.
   */
  constructor(size?: number) {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
    const n = Math.max(1, Math.floor(size ?? Math.min(8, Math.max(2, Math.floor(cores / 2)))));
    const url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
    // Image-only clients post requests immediately and never call ready().
    void this.#ready.catch(() => undefined);
    try {
      for (let i = 0; i < n; i += 1) {
        const name = `gameable-sog-${String(i)}`;
        const worker = new Worker(url, { name });
        const entry: PoolWorker = { worker, pending: new Map(), ready: false, stopped: false };
        worker.onerror = (event) => {
          this.#stopWorker(
            entry,
            new Error(
              `@gameable/splat: ${name} error${event.message ? `: ${event.message}` : ''}`,
              {
                cause: event.error as unknown,
              },
            ),
          );
        };
        worker.onmessageerror = () => {
          this.#stopWorker(
            entry,
            new Error(`@gameable/splat: ${name} messageerror receiving a reply`),
          );
        };
        worker.onmessage = (
          event: MessageEvent<{ id: number; error?: string; ready?: boolean; fatal?: string }>,
        ) => {
          if (entry.stopped) return;
          if (event.data.fatal !== undefined) {
            this.#stopWorker(entry, new Error(`@gameable/splat: ${name} ${event.data.fatal}`));
            return;
          }
          if (event.data.ready === true) {
            entry.ready = true;
            this.#checkReady();
            return;
          }
          const pending = entry.pending.get(event.data.id);
          if (pending === undefined) return;
          entry.pending.delete(event.data.id);
          if (event.data.error !== undefined) pending.reject(new Error(event.data.error));
          else pending.resolve(event.data);
        };
        this.#workers.push(entry);
        worker.postMessage({ op: 'init', index: i });
      }
      // every pair of workers gets a channel: a decoded image goes straight to the worker that
      // assembles its file, never through the page's thread (busy making buffers and pipelines
      // exactly while the first files load)
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          const channel = new MessageChannel();
          this.#workers[i]?.worker.postMessage({ op: 'port', peer: j, port: channel.port1 }, [
            channel.port1,
          ]);
          this.#workers[j]?.worker.postMessage({ op: 'port', peer: i, port: channel.port2 }, [
            channel.port2,
          ]);
        }
      }
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  #checkReady(): void {
    if (this.#workers.every((entry) => entry.stopped)) {
      this.#rejectReady(this.#failure ?? new Error('@gameable/splat: no SOG workers available'));
    } else if (this.#workers.every((entry) => entry.ready || entry.stopped)) {
      this.#resolveReady();
    }
  }

  #stopWorker(entry: PoolWorker, error: Error): void {
    if (entry.stopped) return;
    entry.stopped = true;
    this.#failure = error;
    entry.worker.onmessage = null;
    entry.worker.onerror = null;
    entry.worker.onmessageerror = null;
    entry.worker.terminate();
    for (const pending of entry.pending.values()) pending.reject(error);
    entry.pending.clear();
    for (const [key, home] of this.#home) if (home.worker === entry) this.#home.delete(key);
    this.#checkReady();
  }

  /**
   * Workers in the pool.
   *
   * @returns How many.
   */
  get size(): number {
    return this.#workers.length;
  }

  /**
   * Resolves once the surviving workers are running, or rejects if none start. A browser starts a
   * worker with the page's own thread, so
   * a page that asks for files and then makes its buffers (hundreds of milliseconds) would leave the
   * workers waiting to start: wait for this first.
   *
   * @returns The promise.
   */
  ready(): Promise<void> {
    return this.#ready;
  }

  /**
   * Post a message to a worker and wait for its reply.
   *
   * @param entry The worker.
   * @param message The request (an `id` is added).
   * @param transfer Buffers to transfer.
   * @returns The reply.
   */
  #call<T>(entry: PoolWorker, message: object, transfer: Transferable[] = []): Promise<T> {
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      entry.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        entry.worker.postMessage({ ...message, id }, transfer);
      } catch (error) {
        entry.pending.delete(id);
        reject(
          error instanceof Error
            ? error
            : new Error('@gameable/splat: could not post SOG worker request', { cause: error }),
        );
      }
    });
  }

  /**
   * The least busy worker.
   *
   * @returns It.
   */
  #idle(): PoolWorker {
    if (this.#disposed !== undefined) throw this.#disposed;
    let best: PoolWorker | undefined;
    for (const entry of this.#workers) {
      if (!entry.stopped && (best === undefined || entry.pending.size < best.pending.size)) {
        best = entry;
      }
    }
    if (best === undefined) {
      throw this.#failure ?? new Error('@gameable/splat: no SOG workers available');
    }
    return best;
  }

  /**
   * Decode one image off the main thread.
   *
   * @param bytes The image file (copied, so the caller's buffer stays usable).
   * @returns Its RGBA texels.
   */
  async decodeImage(bytes: Uint8Array): Promise<SogImage> {
    const copy = bytes.slice();
    const reply = await this.#call<{ image: SogImage }>(
      this.#idle(),
      { op: 'image', bytes: copy },
      [copy.buffer],
    );
    return reply.image;
  }

  /**
   * Load a SOG file into a worker: its images fetched (or given) and decoded, its tables kept.
   *
   * @param key A name for the file, used by `expand` and `unload`.
   * @param meta Its `meta.json`.
   * @param source Image URLs by file name, or the images' bytes by file name.
   * @param source.urls Image URLs by file name.
   * @param source.files Image bytes by file name (taken instead of fetching).
   * @param maxShDegree Highest band to keep.
   * @returns What the worker loaded.
   */
  async load(
    key: string,
    meta: SogMeta,
    source: { readonly urls?: Record<string, string>; readonly files?: Record<string, Uint8Array> },
    maxShDegree: number,
    expand?: { readonly ranges: Int32Array; readonly shDegree: number },
  ): Promise<SogLoaded & { readonly expanded?: SogExpanded }> {
    const home = this.#idle();
    const homeIndex = this.#workers.indexOf(home);
    const names = [
      ...meta.means.files,
      ...meta.quats.files,
      ...meta.scales.files,
      ...meta.sh0.files,
      ...(meta.shN !== undefined && maxShDegree > 0 ? meta.shN.files : []),
    ];
    const batch = this.#nextBatch++;
    this.#home.set(key, { worker: home, batch });
    const started = performance.now();
    // the file's own worker waits for its images first; each image is fetched and decoded by
    // whichever worker is least busy and sent straight to it
    const assembled = this.#call<{ loaded: SogLoaded; expanded?: SogExpanded }>(home, {
      op: 'assemble',
      key,
      batch,
      meta,
      names,
      maxShDegree,
      expand: expand?.ranges,
      shDegree: expand?.shDegree ?? maxShDegree,
    });
    const imageMs: number[] = [];
    const imageWaitMs: number[] = [];
    const imageFetchMs: number[] = [];
    const images = names.map(async (name, index) => {
      const bytes = source.files?.[name];
      const reply = await this.#call<{
        fetched: number;
        ms: number;
        waitedMs: number;
        fetchMs: number;
      }>(
        this.#idle(),
        {
          op: 'image',
          ...(bytes !== undefined ? { bytes } : { url: source.urls?.[name] }),
          deliver: { to: homeIndex, batch, name },
          postedAt: Date.now(),
        },
        bytes !== undefined ? [bytes.buffer] : [],
      );
      imageMs[index] = Math.round(reply.ms);
      imageWaitMs[index] = reply.waitedMs;
      imageFetchMs[index] = Math.round(reply.fetchMs);
    });
    try {
      const [reply] = await Promise.all([assembled, ...images]);
      return {
        ...reply.loaded,
        ms: performance.now() - started,
        imageMs,
        imageWaitMs,
        imageFetchMs,
        ...(reply.expanded !== undefined ? { expanded: reply.expanded } : {}),
      };
    } catch (error) {
      if (this.#home.get(key)?.batch === batch) this.#home.delete(key);
      if (!home.stopped) {
        try {
          home.worker.postMessage({ op: 'cancel', key, batch });
        } catch (cause) {
          // A failed cleanup must preserve the error that caused the load to reject.
          this.#stopWorker(
            home,
            new Error('@gameable/splat: could not cancel SOG assembly', { cause }),
          );
        }
      }
      throw error;
    }
  }

  /**
   * Decode ranges of a loaded file into three's storage layout.
   *
   * @param key The file.
   * @param ranges Offset, count pairs.
   * @param shDegree Bands wanted (capped by the file's).
   * @returns The arrays, back to back in range order.
   */
  async expand(key: string, ranges: Int32Array, shDegree: number): Promise<SogExpanded> {
    const entry = this.#home.get(key)?.worker;
    if (entry === undefined) throw new Error(`@gameable/splat: SOG file ${key} is not loaded`);
    const reply = await this.#call<{ expanded: SogExpanded }>(entry, {
      op: 'expand',
      key,
      ranges,
      shDegree,
    });
    return reply.expanded;
  }

  /**
   * Forget a loaded file (its worker frees the images and tables).
   *
   * @param key The file.
   * @returns Resolves when the worker has let go.
   */
  async unload(key: string): Promise<void> {
    const entry = this.#home.get(key)?.worker;
    if (entry === undefined) return;
    this.#home.delete(key);
    await this.#call(entry, { op: 'unload', key });
  }

  /**
   * Stop every worker; pending requests reject.
   *
   * @returns Nothing.
   */
  dispose(): void {
    if (this.#disposed !== undefined) return;
    this.#disposed = new Error('@gameable/splat: the SOG pool was disposed');
    this.#rejectReady(this.#disposed);
    for (const entry of this.#workers) this.#stopWorker(entry, this.#disposed);
  }
}
