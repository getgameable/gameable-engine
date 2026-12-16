/**
 * The decode worker, run in-process on a fake `self` (its code is the decode functions' text, so
 * the same lines run here as in the worker), and its source text run as a worker would run it.
 */
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { decodeSogRange, prepareSogTables, type SogImage, type SogMeta } from './decode.js';
import { decodeImageRGBA } from './decode.js';
import { decodeSogTables } from './parse.js';
import { decodeWebpLossless } from './webp.js';
import { SogWorkerPool, workerMain, workerSource, type WorkerScopeLike } from './worker.js';

/**
 * A tiny SOG of `n` gaussians with fixed texels: enough to prove the plumbing, not the decode.
 *
 * @param n
 */
function tinySog(n: number): { meta: SogMeta; images: Record<string, SogImage> } {
  const side = Math.ceil(Math.sqrt(n));
  const image = (fill: (i: number, c: number) => number): SogImage => {
    const data = new Uint8Array(side * side * 4);
    for (let i = 0; i < side * side; i += 1)
      for (let c = 0; c < 4; c += 1) data[i * 4 + c] = fill(i, c);
    return { width: side, height: side, data };
  };
  const book = Array.from({ length: 256 }, (_, i) => (i - 128) / 64);
  return {
    meta: {
      version: 2,
      count: n,
      means: { mins: [-1, -1, -1], maxs: [1, 1, 1], files: ['means_l.webp', 'means_u.webp'] },
      scales: { codebook: book, files: ['scales.webp'] },
      quats: { files: ['quats.webp'] },
      sh0: { codebook: book, files: ['sh0.webp'] },
    },
    images: {
      'means_l.webp': image((i, c) => (i * 7 + c * 13) & 255),
      'means_u.webp': image((i, c) => (i * 3 + c * 5) & 255),
      'quats.webp': image((i, c) => (c === 3 ? 252 + (i % 4) : 100 + ((i + c) % 50))),
      'scales.webp': image((i, c) => (60 + i + c) & 255),
      'sh0.webp': image((i, c) => (c === 3 ? 200 : (i * 11 + c) & 255)),
    },
  };
}

/** A fake worker scope that records what it posts. */
function fakeScope(): WorkerScopeLike & {
  posted: unknown[];
  send(data: unknown): Promise<unknown>;
} {
  const posted: unknown[] = [];
  const waiting: ((value: unknown) => void)[] = [];
  const scope = {
    onmessage: null as WorkerScopeLike['onmessage'],
    posted,
    postMessage(message: unknown) {
      posted.push(message);
      waiting.shift()?.(message);
    },
    send(data: unknown): Promise<unknown> {
      return new Promise((resolve) => {
        waiting.push(resolve);
        scope.onmessage?.({ data });
      });
    },
  };
  return scope;
}

describe('workerMain', () => {
  it('loads a file from decoded images, expands ranges as decodeSogRange does, and unloads', async () => {
    const scope = fakeScope();
    workerMain(scope, prepareSogTables, decodeSogRange, decodeImageRGBA, decodeWebpLossless);
    const { meta, images } = tinySog(50);
    const loaded = (await scope.send({
      id: 1,
      op: 'load',
      key: 'a',
      meta,
      images,
      maxShDegree: 3,
    })) as {
      id: number;
      loaded: { count: number; shDegree: number; heldBytes: number };
    };
    expect(loaded.id).toBe(1);
    expect(loaded.loaded.count).toBe(50);
    expect(loaded.loaded.shDegree).toBe(0);
    expect(loaded.loaded.heldBytes).toBeGreaterThan(0);

    const ranges = new Int32Array([10, 5, 40, 3]);
    const reply = (await scope.send({ id: 2, op: 'expand', key: 'a', ranges, shDegree: 3 })) as {
      expanded: {
        count: number;
        center: Float32Array;
        color: Uint32Array;
        sh1: Uint32Array | null;
      };
    };
    expect(reply.expanded.count).toBe(8);
    expect(reply.expanded.sh1).toBeNull();
    // the same as decoding the two ranges directly
    const tables = prepareSogTables(
      meta,
      {
        meansL: images['means_l.webp'],
        meansU: images['means_u.webp'],
        quats: images['quats.webp'],
        scales: images['scales.webp'],
        sh0: images['sh0.webp'],
      },
      3,
    );
    const center = new Float32Array(8 * 4);
    const covA = new Float32Array(8 * 4);
    const covB = new Float32Array(8 * 4);
    const color = new Uint32Array(8);
    const target = {
      center,
      centerStride: 4,
      covA,
      covAStride: 4,
      covB,
      covBStride: 4,
      covBOffset: 0,
      color,
    };
    decodeSogRange(tables, 10, 5, target, 0);
    decodeSogRange(tables, 40, 3, target, 5);
    expect([...reply.expanded.center]).toEqual([...center]);
    expect([...reply.expanded.color]).toEqual([...color]);

    const gone = (await scope.send({ id: 3, op: 'unload', key: 'a' })) as { unloaded: boolean };
    expect(gone.unloaded).toBe(true);
    const missing = (await scope.send({ id: 4, op: 'expand', key: 'a', ranges })) as {
      error: string;
    };
    expect(missing.error).toMatch(/not loaded/);
  });

  it('answers an unknown request with an error, not silence', async () => {
    const scope = fakeScope();
    workerMain(scope, prepareSogTables, decodeSogRange, decodeImageRGBA, decodeWebpLossless);
    const reply = (await scope.send({ id: 9, op: 'nonsense' })) as { id: number; error: string };
    expect(reply.id).toBe(9);
    expect(reply.error).toMatch(/unknown op/);
  });

  it('reports a peer messageerror to the pool', () => {
    const scope = fakeScope();
    workerMain(scope, prepareSogTables, decodeSogRange, decodeImageRGBA, decodeWebpLossless);
    const { port1, port2 } = new MessageChannel();
    try {
      scope.onmessage?.({ data: { op: 'port', peer: 1, port: port1 } });
      port1.dispatchEvent(new MessageEvent('messageerror'));
      expect(scope.posted.at(-1)).toEqual({
        fatal: 'messageerror while receiving a request or decoded image',
      });
    } finally {
      port1.close();
      port2.close();
    }
  });

  it('drops cancelled assembly data, including late images and already assembled tables', async () => {
    const scope = fakeScope();
    workerMain(scope, prepareSogTables, decodeSogRange, decodeImageRGBA, decodeWebpLossless);
    const { meta, images } = tinySog(1);
    const names = Object.keys(images);
    const { port1, port2 } = new MessageChannel();
    const send = (data: object): void => scope.onmessage?.({ data });
    const parcel = (batch: number, name: string): void => {
      port1.dispatchEvent(
        new MessageEvent('message', { data: { batch, name, image: images[name], fetched: 1 } }),
      );
    };
    try {
      send({ op: 'port', peer: 1, port: port1 });
      send({ op: 'assemble', id: 1, key: 'a', batch: 1, meta, names });
      send({ op: 'cancel', key: 'a', batch: 1 });
      parcel(1, names[0]);
      for (const name of names.slice(1)) parcel(2, name);
      send({ op: 'assemble', id: 2, key: 'a', batch: 2, meta, names });
      expect(scope.posted.at(-1)).toEqual({ id: 1, error: 'cancelled' });
      parcel(2, names[0]);
      expect(scope.posted.at(-1)).toMatchObject({ id: 2, loaded: { count: 1 } });
      send({ op: 'cancel', key: 'a', batch: 2 });
      await expect(
        scope.send({ op: 'expand', id: 3, key: 'a', ranges: new Int32Array() }),
      ).resolves.toEqual({
        id: 3,
        error: 'file a is not loaded',
      });
    } finally {
      port1.close();
      port2.close();
    }
  });
});

describe('workerSource', () => {
  it('is code a worker can run: it starts workerMain on self', () => {
    const scope = fakeScope();
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run = new Function('self', workerSource()) as (self: WorkerScopeLike) => void;
    run(scope);
    expect(typeof scope.onmessage).toBe('function');
  });
});

class FakeWorker {
  static readonly instances: FakeWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; error?: Error }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly sent: { op: string; id?: number; port?: MessagePort }[] = [];
  failOnPost?: string;
  readonly terminate = vi.fn();

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: (typeof this.sent)[number]): void {
    if (message.op === this.failOnPost) throw new Error(`${message.op} post failed`);
    this.sent.push(message);
    message.port?.close();
  }

  receive(data: unknown): void {
    this.onmessage?.({ data });
  }

  reply(data: object): void {
    this.receive({ id: this.sent.at(-1)?.id, ...data });
  }
}

describe('SogWorkerPool lifecycle', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const { meta, images } = tinySog(1);
  const image = images['means_l.webp'];
  let pool: SogWorkerPool | undefined;

  beforeEach(() => {
    FakeWorker.instances.length = 0;
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
  });

  afterEach(() => {
    pool?.dispose();
    pool = undefined;
    vi.unstubAllGlobals();
  });

  it('rejects every pending request on a failed worker and keeps healthy work running', async () => {
    pool = new SogWorkerPool(2);
    const [failed, healthy] = FakeWorker.instances;
    healthy.receive({ ready: true });
    const first = pool.decodeImage(bytes);
    const unaffected = pool.decodeImage(bytes);
    const second = pool.decodeImage(bytes);
    const cause = new Error('worker startup failed');
    failed.onerror?.({ message: cause.message, error: cause });

    await expect(first).rejects.toThrow(cause.message);
    await expect(first).rejects.toHaveProperty('cause', cause);
    await expect(second).rejects.toThrow(cause.message);
    await expect(pool.ready()).resolves.toBeUndefined();
    expect(failed.terminate).toHaveBeenCalledOnce();
    healthy.reply({ image });
    await expect(unaffected).resolves.toBe(image);

    const next = pool.decodeImage(bytes);
    healthy.reply({ image });
    await expect(next).resolves.toBe(image);
  });

  it('rejects pending, startup and future work after the last worker emits messageerror', async () => {
    pool = new SogWorkerPool(1);
    const [worker] = FakeWorker.instances;
    const pending = pool.decodeImage(bytes);
    worker.onmessageerror?.();
    await expect(pending).rejects.toThrow(/messageerror/);
    await expect(pool.ready()).rejects.toThrow(/messageerror/);
    await expect(pool.decodeImage(bytes)).rejects.toThrow(/messageerror/);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.sent.filter(({ op }) => op === 'image')).toHaveLength(1);
  });

  it('rejects a failed assembly while images on a healthy worker are still pending', async () => {
    pool = new SogWorkerPool(2);
    const [home, peer] = FakeWorker.instances;
    const load = pool.load('a', meta, {}, 0);
    expect(peer.sent.some(({ op }) => op === 'image')).toBe(true);
    home.receive({ fatal: 'messageerror while receiving a request or decoded image' });
    await expect(load).rejects.toThrow(/messageerror/);
    expect(home.sent.some(({ op }) => op === 'cancel')).toBe(false);
    await expect(pool.expand('a', new Int32Array(), 0)).rejects.toThrow(/not loaded/);
  });

  it('preserves a failed image worker’s error if sending the assembly cancellation fails', async () => {
    pool = new SogWorkerPool(2);
    const [home, peer] = FakeWorker.instances;
    const load = pool.load('a', meta, {}, 0);
    home.failOnPost = 'cancel';
    peer.onerror?.({ message: 'image worker stopped' });
    await expect(load).rejects.toThrow(/image worker stopped/);
  });

  it('preserves request and postMessage errors while the same worker continues to serve requests', async () => {
    pool = new SogWorkerPool(1);
    const [worker] = FakeWorker.instances;
    worker.failOnPost = 'image';
    await expect(pool.decodeImage(bytes)).rejects.toThrow('image post failed');
    worker.failOnPost = undefined;

    const invalid = pool.decodeImage(bytes);
    worker.reply({ error: 'bad image' });
    await expect(invalid).rejects.toThrow('bad image');
    const healthy = pool.decodeImage(bytes);
    worker.reply({ image });
    await expect(healthy).resolves.toBe(image);
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it('runs the parser fallback after worker failure and retains both errors if the fallback fails', async () => {
    const fixtures = JSON.parse(
      readFileSync(new URL('./fixtures/webp-lossless.json', import.meta.url), 'utf8'),
    ) as { noise: { webp: string } };
    const webp = new Uint8Array(Buffer.from(fixtures.noise.webp, 'base64'));
    const decoded = decodeSogTables(meta, () => Promise.resolve(webp));
    await vi.waitFor(() => {
      expect(FakeWorker.instances).toHaveLength(2);
      expect(FakeWorker.instances.every(({ sent }) => sent.some(({ op }) => op === 'image'))).toBe(
        true,
      );
    });
    for (const worker of FakeWorker.instances) worker.onmessageerror?.();
    await expect(decoded).resolves.toMatchObject({ count: 1 });

    const malformed = decodeSogTables(meta, () => Promise.resolve(webp.subarray(0, 17)));
    const fallbackError = new Error('@gameable/splat: lossless WebP: not a RIFF/WEBP/VP8L file');
    await expect(malformed).rejects.toBeInstanceOf(AggregateError);
    await expect(malformed).rejects.toMatchObject({
      errors: [
        new Error('@gameable/splat: gameable-sog-1 messageerror receiving a reply'),
        fallbackError,
      ],
      cause: fallbackError,
    });
  });
});
