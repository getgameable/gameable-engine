/**
 * The motion sets a page's characters move by: each file fetched once, read once (unpacked
 * and packed) and its table built per character, on a thread of their own when the page
 * can start one (`./motionWorker.ts`), so a set arriving never stops the page; in place
 * otherwise (a test, a page whose build left the thread's file out), with the same result.
 */
import { gameUrl } from '@gameable/assets';
import {
  buildMotionTable,
  motionRigFromSnapshot,
  parseMotionSet,
  readMotionSource,
  SOMA_MOTION_RIG,
  type MotionData,
  type MotionRigSnapshot,
  type MotionTable,
  type MotionTableOptions,
} from '@gameable/animation';

import {
  describeMotionSource,
  giveMotionTable,
  overlayMotionSources,
  withoutGetUps,
  type MotionWorkerAnswer,
  type MotionWorkerRequest,
} from './motionWire.js';

/** How one reading of a set's file went. */
export interface MotionSetReport {
  /** The file's address, and the shared file it was laid over (a character's own set), or null. */
  readonly url: string;
  readonly over: string | null;
  /** The modules read (`null`: the whole set). */
  readonly modules: readonly string[] | null;
  /** The files' length, bytes, and whether the first was the compact binary. */
  readonly bytes: number;
  readonly binary: boolean;
  /** Milliseconds: the file's download, and its reading (unpacking and packing). */
  readonly fetchMs: number;
  readonly readMs: number;
  /** Whether the reading was made on the sets' own thread. */
  readonly threaded: boolean;
}

/** A set as read: packed, with what its file says in words. */
export interface ReadMotionSet {
  /** What this reading is called: the address, and the modules when not all. */
  readonly key: string;
  readonly data: MotionData;
  /** The file's own description (its modules, what it stands on, its actions, each take's words). */
  readonly source: unknown;
  readonly report: MotionSetReport;
}

/** The page's motion sets. */
export interface MotionSets {
  /** Whether a thread of their own does the work. */
  readonly threaded: boolean;
  /**
   * A set's file, read once per address and choice of modules.
   *
   * @param url The file (`soma-motion` text or `soma-motion-bin`).
   * @param modules Only these modules' takes; absent: every part but the actions.
   * @param over A shared set's file this one is laid over: the shared set gives every part
   *   (module) this one does not carry. A file `over` that cannot be had is done without.
   * @returns The reading.
   */
  read(url: string, modules?: readonly string[], over?: string): Promise<ReadMotionSet>;
  /**
   * A set's table on one character's rig.
   *
   * @param set The reading.
   * @param rig The little of the rig a table reads, taken at rest.
   * @param how The table builder's own words (`buildMotionTable`'s options: how a walk is
   *   stood on the floor). Absent: none is stated, and the table is what it always was.
   * @returns The table, and the milliseconds it took to build.
   */
  table(
    set: ReadMotionSet,
    rig: MotionRigSnapshot,
    how?: Readonly<MotionTableOptions>,
  ): Promise<{ table: MotionTable; ms: number }>;
  /** Stop the thread and forget every set. */
  dispose(): void;
}

/** Options for {@link createMotionSets}. */
export interface MotionSetsOptions {
  /** The `fetch` a set's file goes through; the global one by default. */
  fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /**
   * `false`: never start a thread. A function: how to start it (a host with its own way of
   * bundling the thread's file). Default: the engine's own, where the page has threads.
   */
  worker?: false | (() => Worker);
  /** The clock, `performance.now()` by default. */
  now?: () => number;
}

/** A turn of the page's own loop, so a long piece of work in place lets a frame through first. */
const breathe = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * The page's motion sets.
 *
 * @param options How files are fetched and whether a thread does the work.
 * @returns The sets.
 *
 * @example
 * ```ts
 * import { snapshotMotionRig } from 'gameable/animation';
 * import { createMotionSets } from 'gameable/host/characters';
 *
 * const sets = createMotionSets();
 * const walk = await sets.read('/motion/everyday-v1.motion.bin', ['idle', 'walk']);
 * const { table, ms } = await sets.table(walk, snapshotMotionRig(rigRoot));
 * console.log(walk.report.bytes, 'bytes;', table.matchableCount, 'frames to search, built in', ms, 'ms');
 * ```
 */
export function createMotionSets(options: MotionSetsOptions = {}): MotionSets {
  const fetchFile = options.fetch ?? ((input: RequestInfo | URL) => fetch(input));
  const now = options.now ?? ((): number => performance.now());
  /** Each file's bytes, fetched once, with how long the download took. */
  const files = new Map<string, Promise<{ bytes: ArrayBuffer; ms: number }>>();
  const readings = new Map<string, Promise<ReadMotionSet>>();
  /** The sets read in place (no thread), by key: the tables are built from these. */
  let disposed = false;

  // ---- the thread, when the page has one
  let worker: Worker | null = null;
  let nextId = 1;
  const waiting = new Map<
    number,
    { resolve: (answer: MotionWorkerAnswer) => void; reject: (cause: Error) => void }
  >();
  /**
   * The thread failed to start or died: everything waiting on it is told, and the work is
   * done in place from here on.
   *
   * @param why What happened.
   */
  function lostWorker(why: string): void {
    worker?.terminate();
    worker = null;
    const all = [...waiting.values()];
    waiting.clear();
    for (const each of all) each.reject(new Error(why));
  }
  if (options.worker !== false && typeof Worker !== 'undefined') {
    try {
      worker =
        typeof options.worker === 'function'
          ? options.worker()
          : new Worker(new URL('./motionWorker.js', import.meta.url), {
              type: 'module',
              name: 'gameable-motion',
            });
      worker.onmessage = (event: MessageEvent<MotionWorkerAnswer>) => {
        const pending = waiting.get(event.data.id);
        if (pending === undefined) return;
        waiting.delete(event.data.id);
        pending.resolve(event.data);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        lostWorker('the motion sets’ thread could not run');
      };
    } catch {
      worker = null;
    }
  }

  /**
   * Whether the thread is still there (it may have died while an answer was awaited).
   *
   * @returns Whether it is.
   */
  const threadAlive = (): boolean => worker !== null;

  /**
   * Ask the thread.
   *
   * @param request What to do (its `id` is set here).
   * @param transfer Buffers handed over with it.
   * @returns The answer.
   */
  function ask(
    request: MotionWorkerRequest,
    transfer: Transferable[],
  ): Promise<MotionWorkerAnswer> {
    return new Promise((resolve, reject) => {
      if (worker === null) {
        reject(new Error('no thread'));
        return;
      }
      request.id = nextId++;
      waiting.set(request.id, { resolve, reject });
      worker.postMessage(request, transfer);
    });
  }

  /**
   * A file's bytes, fetched once.
   *
   * @param url The file.
   * @returns The bytes and the download's milliseconds.
   */
  function file(url: string): Promise<{ bytes: ArrayBuffer; ms: number }> {
    let found = files.get(url);
    if (found === undefined) {
      const started = now();
      found = fetchFile(url).then(async (response) => {
        if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
        return { bytes: await response.arrayBuffer(), ms: now() - started };
      });
      files.set(url, found);
    }
    return found;
  }

  /**
   * Read a set in place.
   *
   * @param parts The files' bytes, a character's own first.
   * @param modules Which modules.
   * @returns The packed set, its description, its form and the milliseconds.
   */
  async function readInPlace(
    parts: readonly ArrayBuffer[],
    modules: readonly string[] | undefined,
  ): Promise<{ data: MotionData; source: unknown; binary: boolean; ms: number }> {
    await breathe();
    const started = now();
    const kept = modules ? { modules } : {};
    const read = parts.map((bytes) => readMotionSource(new Uint8Array(bytes), kept));
    const source = overlayMotionSources(read.map((part) => withoutGetUps(part.source, modules)));
    return {
      data: parseMotionSet(source, kept),
      source: describeMotionSource(source),
      binary: read[0].binary,
      ms: now() - started,
    };
  }

  return {
    get threaded() {
      return worker !== null;
    },

    read(url, modules, over) {
      url = gameUrl(url);
      if (over !== undefined) over = gameUrl(over);
      const key = `${url}${over ? `|${over}` : ''}${modules ? `#${modules.join(',')}` : ''}`;
      let found = readings.get(key);
      if (found === undefined) {
        found = (async (): Promise<ReadMotionSet> => {
          const fetched = [await file(url)];
          // The shared set under a character's own: done without when it cannot be had.
          let under: string | null = null;
          if (over !== undefined) {
            try {
              fetched.push(await file(over));
              under = over;
            } catch {
              files.delete(over);
            }
          }
          if (disposed) throw new Error('motion: the sets were disposed');
          let read: { data: MotionData; source: unknown; binary: boolean; ms: number } | null =
            null;
          let threaded = false;
          if (worker !== null) {
            try {
              // (the thread gets its own copies: a file may be read again for other modules)
              const copies = fetched.map((each) => each.bytes.slice(0));
              const answer = await ask(
                { id: 0, kind: 'read', key, parts: copies, ...(modules ? { modules } : {}) },
                copies,
              );
              if (!answer.ok || answer.data === undefined)
                throw new Error(answer.error ?? 'the set could not be read');
              read = {
                data: answer.data,
                source: answer.source ?? null,
                binary: answer.binary === true,
                ms: answer.ms ?? 0,
              };
              threaded = true;
            } catch (cause) {
              // The thread is gone (never one's own file being wrong: that is said as it is).
              if (threadAlive()) throw cause;
            }
          }
          read ??= await readInPlace(
            fetched.map((each) => each.bytes),
            modules,
          );
          let bytes = 0;
          let fetchMs = 0;
          for (const each of fetched) {
            bytes += each.bytes.byteLength;
            fetchMs = Math.max(fetchMs, each.ms);
          }
          return {
            key,
            data: read.data,
            source: read.source,
            report: {
              url,
              over: under,
              modules: modules ?? null,
              bytes,
              binary: read.binary,
              fetchMs,
              readMs: read.ms,
              threaded,
            },
          };
        })();
        readings.set(key, found);
        // A reading that failed may be asked again (the file may come next time).
        found.catch(() => {
          if (readings.get(key) === found) readings.delete(key);
          files.delete(url);
        });
      }
      return found;
    },

    async table(set, rig, how) {
      const started = now();
      if (worker !== null && set.report.threaded) {
        try {
          const answer = await ask(
            {
              id: 0,
              kind: 'table',
              key: set.key,
              rig,
              ...(how !== undefined ? { options: { ...how } } : {}),
            },
            [],
          );
          if (!answer.ok || answer.table === undefined)
            throw new Error(answer.error ?? 'the table could not be built');
          return { table: giveMotionTable(answer.table, set.data), ms: now() - started };
        } catch (cause) {
          if (threadAlive()) throw cause;
        }
      }
      await breathe();
      const root = motionRigFromSnapshot(rig);
      const table =
        how === undefined
          ? buildMotionTable(set.data, root, SOMA_MOTION_RIG)
          : buildMotionTable(set.data, root, SOMA_MOTION_RIG, undefined, how);
      return { table, ms: now() - started };
    },

    dispose() {
      disposed = true;
      lostWorker('motion: the sets were disposed');
      files.clear();
      readings.clear();
    },
  };
}
