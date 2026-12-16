/**
 * The WebGL fallback's draw order: the worker's sort is the fork's CPU sort, value for value; the
 * worker's own text runs; the page starts one read-back a frame, to the splat waiting longest.
 */
import { CountingSort } from 'three/addons/gpgpu/CountingSort.js';
import { afterEach, describe, expect, it } from 'vitest';

import {
  FALLBACK_SORT_BINS,
  createFallbackSorter,
  fallbackSortWorkerSource,
  leaveReadbackTurns,
  noteReadbackCost,
  sortCentresByDepth,
  takeReadbackTurn,
  type FallbackSortReply,
  type FallbackSortRequest,
} from './fallbackSort.js';

/**
 * A random cloud and a view: centres as the read-back gives them (vec4) and the fork's sort values.
 *
 * @param count
 * @param seed
 */
function cloud(count: number, seed: number) {
  let x = seed;
  const rand = (): number => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
  const centres = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    centres[i * 4] = rand() * 2 - 1;
    centres[i * 4 + 1] = rand() * 2;
    centres[i * 4 + 2] = rand() * 2 - 1;
    centres[i * 4 + 3] = 1;
  }
  // a model-view matrix: a turn about y and a step back
  const a = 0.7;
  const m = new Float64Array([
    Math.cos(a),
    0,
    -Math.sin(a),
    0,
    0,
    1,
    0,
    0,
    Math.sin(a),
    0,
    Math.cos(a),
    0,
    0.1,
    -0.9,
    -3.2,
    1,
  ]);
  return { centres, m, near: 1.5, range: 3.4 };
}

/**
 * The fork's `_sortCPU` through three's own `CountingSort.computeCPU`.
 *
 * @param c
 * @param count
 */
function forkOrder(c: ReturnType<typeof cloud>, count: number): Uint32Array {
  const sort = new CountingSort(count, { binCount: FALLBACK_SORT_BINS });
  const { centres, m, near, range } = c;
  const scale = (FALLBACK_SORT_BINS - 1) / range;
  sort.computeCPU((i: number) => {
    const depth = -(
      m[2] * centres[i * 4] +
      m[6] * centres[i * 4 + 1] +
      m[10] * centres[i * 4 + 2] +
      m[14]
    );
    const bin = Math.min(FALLBACK_SORT_BINS - 1, Math.max(0, Math.floor((depth - near) * scale)));
    return FALLBACK_SORT_BINS - 1 - bin;
  });
  return sort.orderAttribute.array as Uint32Array;
}

describe('sortCentresByDepth', () => {
  it('gives the fork CPU sort order, entry for entry', () => {
    const count = 20000;
    const c = cloud(count, 7);
    const order = new Uint32Array(count);
    sortCentresByDepth(
      c.centres,
      4,
      count,
      c.m,
      c.near,
      c.range,
      new Uint32Array(count),
      new Uint32Array(4096),
      new Uint32Array(4096),
      order,
    );
    expect(Array.from(order)).toEqual(Array.from(forkOrder(c, count)));
  });
});

describe('the sort worker', () => {
  it('runs from its own text: new centres sorted, the old ones handed back, the order array reused', () => {
    const count = 5000;
    const c = cloud(count, 11);
    const replies: FallbackSortReply[] = [];
    const scope: {
      onmessage: ((e: { data: FallbackSortRequest }) => void) | null;
      postMessage(m: FallbackSortReply): void;
    } = {
      onmessage: null,
      postMessage(m) {
        replies.push(m);
      },
    };
    // the worker's code exactly as the Blob carries it, run on a fake scope
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run = new Function('self', fallbackSortWorkerSource()) as (self: typeof scope) => void;
    run(scope);
    const first = c.centres.slice();
    scope.onmessage?.({
      data: { id: 1, seq: 1, centres: first, matrix: c.m, near: c.near, range: c.range, count },
    });
    expect(replies).toHaveLength(1);
    expect(replies[0].spare).toBeUndefined();
    expect(Array.from(replies[0].order)).toEqual(Array.from(forkOrder(c, count)));
    // a view turn: the same centres sorted again for a new matrix, the order array given back
    const turned = { ...c, m: Float64Array.from(c.m, (v, i) => (i === 14 ? v - 1 : v)), near: 2.5 };
    const reuse = replies[0].order;
    scope.onmessage?.({
      data: {
        id: 1,
        seq: 2,
        matrix: turned.m,
        near: turned.near,
        range: turned.range,
        count,
        order: reuse,
      },
    });
    expect(replies[1].order).toBe(reuse);
    expect(Array.from(replies[1].order)).toEqual(Array.from(forkOrder(turned, count)));
    // new centres: the first ones come back for the next read-back
    scope.onmessage?.({
      data: {
        id: 1,
        seq: 3,
        centres: c.centres.slice(),
        matrix: c.m,
        near: c.near,
        range: c.range,
        count,
      },
    });
    expect(replies[2].spare).toBe(first);
    expect(replies[2].seq).toBe(3);
  });

  it('sorts in place where the page has no worker, answering at once', () => {
    const count = 64;
    const c = cloud(count, 3);
    const sorter = createFallbackSorter({ inPlace: true });
    let got: Uint32Array | null = null;
    sorter.onOrder = (reply) => {
      got = reply.order;
    };
    expect(sorter.inWorker).toBe(false);
    sorter.request({
      seq: 1,
      centres: c.centres,
      matrix: c.m,
      near: c.near,
      range: c.range,
      count,
    });
    expect(got).not.toBeNull();
    expect(Array.from(got!)).toEqual(Array.from(forkOrder(c, count)));
    sorter.dispose();
  });
});

describe('takeReadbackTurn', () => {
  const g = globalThis as { document?: unknown };
  const had = 'document' in g;
  const saved = g.document;
  afterEach(() => {
    if (had) g.document = saved;
    else delete g.document;
  });

  it('starts one read-back an animation frame, to the splat that has waited longest', () => {
    const timeline = { currentTime: 1000 };
    g.document = { timeline };
    const renderer = {};
    const [a, b, c] = [{}, {}, {}];
    const last = new Map<object, number>([
      [a, Number.NEGATIVE_INFINITY],
      [b, Number.NEGATIVE_INFINITY],
      [c, Number.NEGATIVE_INFINITY],
    ]);
    const frame = (now: number): object[] => {
      timeline.currentTime = now;
      const started: object[] = [];
      for (const s of [a, b, c])
        if (takeReadbackTurn(renderer, s, last.get(s)!, now)) {
          started.push(s);
          last.set(s, now);
        }
      return started;
    };
    // a draws first every frame, yet each frame's turn goes round all three
    expect(frame(1000)).toEqual([a]);
    expect(frame(1100)).toEqual([b]);
    expect(frame(1200)).toEqual([c]);
    expect(frame(1300)).toEqual([a]);
  });

  it('drops a splat that stops asking, so it never holds the queue', () => {
    const timeline = { currentTime: 0 };
    g.document = { timeline };
    const renderer = {};
    const gone = {};
    const here = {};
    timeline.currentTime = 0;
    expect(takeReadbackTurn(renderer, here, Number.NEGATIVE_INFINITY, 0)).toBe(true);
    // the gone splat asks once, after this frame's turn went (it has waited longest of all), and
    // never again
    timeline.currentTime = 16;
    expect(takeReadbackTurn(renderer, here, 0, 16)).toBe(true);
    expect(takeReadbackTurn(renderer, gone, -1000, 16)).toBe(false);
    timeline.currentTime = 400;
    expect(takeReadbackTurn(renderer, here, 16, 400)).toBe(true);
    // and a disposed one leaves at once
    const other = {};
    timeline.currentTime = 500;
    expect(takeReadbackTurn(renderer, here, 400, 500)).toBe(true);
    expect(takeReadbackTurn(renderer, other, -5000, 500)).toBe(false);
    leaveReadbackTurns(renderer, other);
    timeline.currentTime = 516;
    expect(takeReadbackTurn(renderer, here, 500, 516)).toBe(true);
  });

  it('waits nine times as long as the last read-back blocked the page before the next', () => {
    const timeline = { currentTime: 0 };
    g.document = { timeline };
    const renderer = {};
    const [a, b] = [{}, {}];
    timeline.currentTime = 1000;
    expect(takeReadbackTurn(renderer, a, Number.NEGATIVE_INFINITY, 1000)).toBe(true);
    // a's read-back landed at 1040 after blocking the page 20 ms: quiet until 1220
    noteReadbackCost(renderer, 20, 1040);
    timeline.currentTime = 1100;
    expect(takeReadbackTurn(renderer, b, Number.NEGATIVE_INFINITY, 1100)).toBe(false);
    timeline.currentTime = 1200;
    expect(takeReadbackTurn(renderer, b, Number.NEGATIVE_INFINITY, 1200)).toBe(false);
    timeline.currentTime = 1230;
    expect(takeReadbackTurn(renderer, b, Number.NEGATIVE_INFINITY, 1230)).toBe(true);
  });

  it('spaces read-backs by time where there is no animation timeline', () => {
    delete g.document;
    const renderer = {};
    const s = {};
    expect(takeReadbackTurn(renderer, s, Number.NEGATIVE_INFINITY, 0)).toBe(true);
    expect(takeReadbackTurn(renderer, s, 0, 5)).toBe(false);
    expect(takeReadbackTurn(renderer, s, 0, 13)).toBe(true);
  });
});
