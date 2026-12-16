/**
 * The WebGL2 fallback's draw order for a dynamic splat, kept off the page thread and to a fixed
 * cost a frame however many splats stand.
 *
 * A dynamic splat on the fallback has no GPU sort: its owner reads the deformed centres back
 * (`createStorageReadback`) and the order is sorted on the CPU. With every splat reading back every
 * 50 ms and sorting on the page thread (the fork's `_sortCPU`) and Millennial's seven standing, a
 * frame was about 100 ms (36 ms of read-backs, 34 ms of sorting, measured on a desktop card without
 * WebGPU), and a character still loading got 8 ms of work between frames: the seventh stood after
 * 48 s against 26 s on the vertex-stage fallback.
 *
 * Two parts:
 * - **A shared read-back turn** ({@link takeReadbackTurn}): at most one read-back starts per
 *   animation frame per renderer, given to the splat that has waited longest, and none until the
 *   page has worked nine times as long as the last read-back blocked it ({@link noteReadbackCost}).
 *   Chrome's `getBufferSubData` always waits for the graphics process to run every command sent
 *   before it, so a read-back costs 2 ms on a quiet card and 50 ms on a busy one (measured on a
 *   desktop card shared with another job): spaced by its cost, it stays a tenth of the
 *   page's time either way.
 * - **The sort in a worker** ({@link createFallbackSorter}): the same counting sort as the fork's
 *   `_sortCPU` (4096 bins over the depth range, back to front, index order within a bin), run
 *   on the read-back centres in a worker; the order comes back to the splat through the fork's
 *   owner order (edit 29, `setSortOrder`). Without `Worker` (a test, a locked-down page) the same
 *   function runs in place.
 *
 * The worker's code is the text of {@link sortCentresByDepth} and {@link fallbackSortWorkerMain}
 * joined ({@link fallbackSortWorkerSource}): self-contained functions, no import, no closure.
 */

/** Depth bins of the counting sort: the fork's `BIN_COUNT`. */
export const FALLBACK_SORT_BINS = 4096;

/**
 * Sort a splat's centres back to front, exactly as the fork's `_sortCPU` with three's
 * `CountingSort.computeCPU`: bin = clamp(floor((depth - near) * (bins - 1) / range)), key = bins -
 * 1 - bin, a stable counting sort by key.
 *
 * @param centres The centres, `stride` floats a gaussian (xyz first).
 * @param stride Floats a gaussian in `centres` (4 for the read-back vec4s, 3 for xyz).
 * @param count Gaussians to sort.
 * @param m The model-view matrix's 16 elements (column-major), the fork's `_sortMatrix`.
 * @param near The near end of the depth range.
 * @param range The depth range's length (at least 0.0001).
 * @param bins Scratch, `count` entries.
 * @param counts Scratch, 4096 entries.
 * @param offsets Scratch, 4096 entries.
 * @param order Out: `count` slot indices, back to front.
 * @returns Nothing.
 */
export function sortCentresByDepth(
  centres: Float32Array,
  stride: number,
  count: number,
  m: ArrayLike<number>,
  near: number,
  range: number,
  bins: Uint32Array,
  counts: Uint32Array,
  offsets: Uint32Array,
  order: Uint32Array,
): void {
  const BINS = 4096;
  const scale = (BINS - 1) / Math.max(range, 0.0001);
  const m2 = m[2],
    m6 = m[6],
    m10 = m[10],
    m14 = m[14];
  counts.fill(0);
  for (let i = 0; i < count; i++) {
    const j = i * stride;
    const depth = -(m2 * centres[j] + m6 * centres[j + 1] + m10 * centres[j + 2] + m14);
    const bin = Math.min(BINS - 1, Math.max(0, Math.floor((depth - near) * scale)));
    const key = BINS - 1 - bin;
    bins[i] = key;
    counts[key] = counts[key] + 1;
  }
  let sum = 0;
  for (let k = 0; k < BINS; k++) {
    offsets[k] = sum;
    sum += counts[k];
  }
  for (let i = 0; i < count; i++) {
    const key = bins[i];
    const at = offsets[key];
    order[at] = i;
    offsets[key] = at + 1;
  }
}

/** A sort request to the worker. */
export interface FallbackSortRequest {
  /** The splat's id (one worker serves every splat of the page). */
  readonly id: number;
  /** Increases with every request of the splat; the reply carries it back. */
  readonly seq: number;
  /** New centres (vec4 a gaussian, transferred); absent to sort the last ones again for a new view. */
  readonly centres?: Float32Array;
  /** The model-view matrix's 16 elements. */
  readonly matrix: Float64Array;
  readonly near: number;
  readonly range: number;
  readonly count: number;
  /** An order array to fill (transferred back from an earlier reply), or absent. */
  readonly order?: Uint32Array;
  /** Forget this splat (its centres and scratch). */
  readonly drop?: true;
}

/** The worker's reply. */
export interface FallbackSortReply {
  readonly id: number;
  readonly seq: number;
  readonly order: Uint32Array;
  /** The centres the request's new ones replaced, handed back for the next read-back. */
  readonly spare?: Float32Array;
  /** Milliseconds the sort took in the worker. */
  readonly ms: number;
}

/**
 * The worker's message loop. Self-contained: it runs as the worker's code (its text) and, in
 * tests, on a fake `self`.
 *
 * @param self The worker's global scope (or a fake with the same two members).
 * @param self.onmessage
 * @param self.postMessage
 * @param sortFn The sort ({@link sortCentresByDepth}; the worker passes its own copy).
 * @returns Nothing.
 */
export function fallbackSortWorkerMain(
  self: {
    onmessage: ((event: { data: FallbackSortRequest }) => void) | null;
    postMessage(message: FallbackSortReply, transfer: Transferable[]): void;
  },
  sortFn: typeof sortCentresByDepth,
): void {
  const states = new Map<
    number,
    { centres: Float32Array | null; bins: Uint32Array; counts: Uint32Array; offsets: Uint32Array }
  >();
  self.onmessage = (event) => {
    const q = event.data;
    if (q.drop) {
      states.delete(q.id);
      return;
    }
    let s = states.get(q.id);
    if (!s) {
      s = {
        centres: null,
        bins: new Uint32Array(0),
        counts: new Uint32Array(4096),
        offsets: new Uint32Array(4096),
      };
      states.set(q.id, s);
    }
    let spare: Float32Array | undefined;
    if (q.centres) {
      spare = s.centres ?? undefined;
      s.centres = q.centres;
    }
    const count = Math.min(q.count, s.centres ? Math.floor(s.centres.length / 4) : 0);
    if (s.bins.length < count) s.bins = new Uint32Array(count);
    const order = q.order && q.order.length === q.count ? q.order : new Uint32Array(q.count);
    for (let i = count; i < q.count; i++) order[i] = i;
    const t0 = performance.now();
    if (s.centres)
      sortFn(s.centres, 4, count, q.matrix, q.near, q.range, s.bins, s.counts, s.offsets, order);
    const ms = performance.now() - t0;
    // No object spread: this text runs as the worker's code as it is.
    const reply: { id: number; seq: number; order: Uint32Array; ms: number; spare?: Float32Array } =
      { id: q.id, seq: q.seq, order, ms };
    const transfer: Transferable[] = [order.buffer];
    if (spare) {
      reply.spare = spare;
      transfer.push(spare.buffer);
    }
    self.postMessage(reply, transfer);
  };
}

/**
 * The worker's code: the sort and the loop, joined.
 *
 * @returns JavaScript for a `Blob` worker.
 */
export function fallbackSortWorkerSource(): string {
  return [
    `const sortCentresByDepth = ${sortCentresByDepth.toString()};`,
    `const fallbackSortWorkerMain = ${fallbackSortWorkerMain.toString()};`,
    'fallbackSortWorkerMain(self, sortCentresByDepth);',
  ].join('\n');
}

/** One splat's handle on the page's sorter. */
export interface FallbackSorter {
  /** True when the sort runs in a worker (false: in place, on the page thread). */
  readonly inWorker: boolean;
  /**
   * Ask for an order. With `centres` the sorter takes them (transferred to the worker); without,
   * it sorts its last centres again (a new view). One request at a time: the caller waits for
   * `onOrder` before the next.
   *
   * @param q The request, without the id.
   * @returns Nothing.
   */
  request(q: Omit<FallbackSortRequest, 'id' | 'drop'>): void;
  /** Called with each order (and the centres handed back, when the request brought new ones). */
  onOrder: ((reply: FallbackSortReply) => void) | null;
  /** Forget this splat. */
  dispose(): void;
}

/** The page's one worker, shared by every splat; null when a worker cannot be made. */
let shared: {
  worker: Worker;
  handlers: Map<number, (reply: FallbackSortReply) => void>;
  broken: boolean;
} | null = null;
let workerRefused = false;
let nextId = 1;

/**
 * The page's sort worker, made on first use.
 *
 * @returns The worker and its handlers, or null without `Worker` (or when it failed once).
 */
function sharedWorker(): typeof shared {
  if (shared && !shared.broken) return shared;
  if (workerRefused) return null;
  const g = globalThis as {
    Worker?: typeof Worker;
    Blob?: typeof Blob;
    URL?: { createObjectURL?(blob: Blob): string };
  };
  if (typeof g.Worker !== 'function' || typeof g.Blob !== 'function' || !g.URL?.createObjectURL) {
    workerRefused = true;
    return null;
  }
  try {
    const url = g.URL.createObjectURL(
      new g.Blob([fallbackSortWorkerSource()], { type: 'text/javascript' }),
    );
    const worker = new g.Worker(url);
    const handlers = new Map<number, (reply: FallbackSortReply) => void>();
    const made = { worker, handlers, broken: false };
    worker.onmessage = (event: MessageEvent<FallbackSortReply>) => {
      handlers.get(event.data.id)?.(event.data);
    };
    worker.onerror = (event) => {
      // A worker that fails stops sorting; the splats sort in place from then on.
      made.broken = true;
      workerRefused = true;
      console.warn(
        '@gameable/splat: the WebGL draw-order worker failed; sorting in place:',
        event,
      );
    };
    shared = made;
    return made;
  } catch (error) {
    workerRefused = true;
    console.warn('@gameable/splat: no WebGL draw-order worker; sorting in place:', error);
    return null;
  }
}

/**
 * A splat's handle on the page's draw-order sorter: the shared worker when the page can make
 * one, else the same sort in place (synchronously, `onOrder` called before `request` returns).
 *
 * @param options
 * @param options.inPlace Force the in-place sort (tests).
 * @returns The handle.
 * @example
 * ```ts
 * const sorter = createFallbackSorter();
 * sorter.onOrder = ({ order }) => splat.setSortOrder(order, camera);
 * sorter.request({ seq: 1, centres, matrix, near, range, count });
 * ```
 */
export function createFallbackSorter(options: { inPlace?: boolean } = {}): FallbackSorter {
  const id = nextId++;
  const page = options.inPlace ? null : sharedWorker();
  if (page) {
    const sorter: FallbackSorter = {
      inWorker: true,
      onOrder: null,
      request(q) {
        const transfer: Transferable[] = [];
        if (q.centres) transfer.push(q.centres.buffer);
        if (q.order) transfer.push(q.order.buffer);
        page.worker.postMessage({ ...q, id }, transfer);
      },
      dispose() {
        page.handlers.delete(id);
        if (!page.broken) page.worker.postMessage({ id, drop: true, seq: 0 });
      },
    };
    page.handlers.set(id, (reply) => sorter.onOrder?.(reply));
    return sorter;
  }
  // In place: the worker's own loop on a fake scope, replies delivered at once.
  const scope: Parameters<typeof fallbackSortWorkerMain>[0] = {
    onmessage: null,
    postMessage(message) {
      sorter.onOrder?.(message);
    },
  };
  fallbackSortWorkerMain(scope, sortCentresByDepth);
  const sorter: FallbackSorter = {
    inWorker: false,
    onOrder: null,
    request(q) {
      scope.onmessage?.({ data: { ...q, id } });
    },
    dispose() {
      scope.onmessage?.({
        data: { id, drop: true, seq: 0, matrix: new Float64Array(16), near: 0, range: 1, count: 0 },
      });
    },
  };
  return sorter;
}

/** Splats waiting for a read-back, per renderer. */
interface ReadbackTurns {
  /** The animation frame the last read-back started in (`document.timeline.currentTime`). */
  frame: number | null;
  /** `performance.now()` at the last start (the frame stand-in where there is no timeline). */
  lastStartAt: number;
  /** Each waiting splat: when it last read back, and when it last asked. */
  readonly waiting: Map<object, { lastStart: number; askedAt: number }>;
  /** No read-back starts before this (`performance.now()`), after the last one's cost. */
  quietUntil: number;
}

const turnsByRenderer = new WeakMap<object, ReadbackTurns>();

/** Where there is no animation timeline, read-backs start at least this far apart. */
export const READBACK_GAP_MS = 12;
/** A read-back's blocking time is at most this share of the page's time (one in ten). */
export const READBACK_COST_SHARE = 10;
/** A splat that has not asked for this long (hidden, removed) stops holding the queue. */
const WAIT_EXPIRES_MS = 250;

/**
 * The current animation frame's time, the same for every call within one frame; null where
 * the page has no animation timeline.
 *
 * @returns The frame's time, or null.
 */
function animationFrame(): number | null {
  const t = (globalThis as { document?: { timeline?: { currentTime?: unknown } } }).document
    ?.timeline?.currentTime;
  return typeof t === 'number' ? t : null;
}

/**
 * Whether a splat may start its centre read-back now: at most one starts per animation frame
 * per renderer, and the turn goes to the splat that has waited longest (oldest last read-back).
 * Ask every frame while a read-back is due; a splat that stops asking (hidden, disposed) is
 * dropped from the queue after a quarter second.
 *
 * @param renderer The renderer the splats draw with.
 * @param who The splat.
 * @param lastStart `performance.now()` at its last read-back (-Infinity before the first).
 * @param now `performance.now()`.
 * @returns True when the splat should start its read-back now.
 */
export function takeReadbackTurn(
  renderer: object,
  who: object,
  lastStart: number,
  now: number,
): boolean {
  const turns = turnsOf(renderer);
  turns.waiting.set(who, { lastStart, askedAt: now });
  if (now < turns.quietUntil) return false;
  const frame = animationFrame();
  if (frame !== null ? turns.frame === frame : now - turns.lastStartAt < READBACK_GAP_MS)
    return false;
  let first: object | null = null;
  let oldest = Number.POSITIVE_INFINITY;
  for (const [splat, wait] of turns.waiting) {
    if (now - wait.askedAt > WAIT_EXPIRES_MS) {
      turns.waiting.delete(splat);
      continue;
    }
    if (wait.lastStart < oldest) {
      oldest = wait.lastStart;
      first = splat;
    }
  }
  if (first !== who) return false;
  turns.waiting.delete(who);
  turns.frame = frame;
  turns.lastStartAt = now;
  return true;
}

/**
 * A renderer's read-back queue, made on first use.
 *
 * @param renderer The renderer.
 * @returns Its queue.
 */
function turnsOf(renderer: object): ReadbackTurns {
  let turns = turnsByRenderer.get(renderer);
  if (!turns) {
    turns = {
      frame: null,
      lastStartAt: Number.NEGATIVE_INFINITY,
      waiting: new Map(),
      quietUntil: Number.NEGATIVE_INFINITY,
    };
    turnsByRenderer.set(renderer, turns);
  }
  return turns;
}

/**
 * Say how long a landed read-back blocked the page: no read-back of the renderer's starts until
 * the page has worked {@link READBACK_COST_SHARE} - 1 times as long.
 *
 * @param renderer The renderer.
 * @param blockedMs How long the read-back's `getBufferSubData` took.
 * @param now `performance.now()` when it returned.
 * @returns Nothing.
 */
export function noteReadbackCost(renderer: object, blockedMs: number, now: number): void {
  const turns = turnsOf(renderer);
  turns.quietUntil = Math.max(turns.quietUntil, now + blockedMs * (READBACK_COST_SHARE - 1));
}

/**
 * Take a splat out of the read-back queue (it was disposed).
 *
 * @param renderer The renderer.
 * @param who The splat.
 * @returns Nothing.
 */
export function leaveReadbackTurns(renderer: object, who: object): void {
  turnsByRenderer.get(renderer)?.waiting.delete(who);
}
