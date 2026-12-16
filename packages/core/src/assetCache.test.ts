import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAssetCache, pageAssetCache } from './assetCache.js';

/** Cache Storage in memory, its buckets open to the test. */
interface MemoryStorage extends CacheStorage {
  readonly buckets: Map<string, Map<string, Response>>;
}

/**
 * Cache Storage in memory: the parts the asset cache uses.
 *
 * @returns The storage.
 */
function memoryStorage(): MemoryStorage {
  const buckets = new Map<string, Map<string, Response>>();
  const keyOf = (key: RequestInfo | URL): string =>
    typeof key === 'string' ? key : key instanceof URL ? key.href : key.url;
  const bucketOf = (rows: Map<string, Response>): Cache =>
    ({
      match: (key: RequestInfo | URL) => Promise.resolve(rows.get(keyOf(key))?.clone()),
      async put(key: RequestInfo | URL, response: Response) {
        // Read whole first, as a real put does: a body that breaks part way stores nothing.
        const bytes = await response.arrayBuffer();
        rows.set(keyOf(key), new Response(bytes, response));
      },
      delete: (key: RequestInfo | URL) => Promise.resolve(rows.delete(keyOf(key))),
      keys: () => Promise.resolve([...rows.keys()].map((url) => new Request(url))),
    }) as unknown as Cache;
  const storage = {
    buckets,
    open(name: string) {
      let rows = buckets.get(name);
      if (rows === undefined) {
        rows = new Map<string, Response>();
        buckets.set(name, rows);
      }
      return Promise.resolve(bucketOf(rows));
    },
    delete: (name: string) => Promise.resolve(buckets.delete(name)),
    has: (name: string) => Promise.resolve(buckets.has(name)),
    keys: () => Promise.resolve([...buckets.keys()]),
    match: () => Promise.resolve(undefined),
  };
  return storage;
}

const ORIGIN = 'https://game.test';
const SHA = 'a'.repeat(64);
const WORLD_SOG = `${ORIGIN}/game/worlds/imported-room/place/place.sog`;
const SOG_SIZE = 16 * 1024 * 1024 + 3;
const SOG_MODIFIED = 'Fri, 04 Dec 2026 20:13:54 GMT';
const SOG_ETAG = `W/"${String(SOG_SIZE)}-${String(Date.parse(SOG_MODIFIED) + 818)}"`;

/** Let the cache's background writes land. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((done) => setTimeout(done, 0));
}

/**
 * A network that answers every URL with its bytes and an ETag, and counts what it was asked.
 *
 * @param bytes The size of every file.
 * @returns The fetch and what it was asked.
 */
function network(bytes = 1000) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: input instanceof Request ? input.url : input.toString(), init });
    if (new Headers(init?.headers).get('if-none-match') === '"v1"')
      return Promise.resolve(new Response(null, { status: 304 }));
    return Promise.resolve(
      new Response(new Uint8Array(bytes), {
        headers: { etag: '"v1"', 'content-length': String(bytes) },
      }),
    );
  });
  return { fetch, calls };
}

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { caches?: unknown }).caches;
  delete (globalThis as { __gameableAssetCache?: unknown }).__gameableAssetCache;
});

describe('createAssetCache', () => {
  it('downloads a large imported world in ordered ranges and saves it for normal revalidation', async () => {
    const requests: { start: number; end: number }[] = [];
    const net = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (headers.get('if-none-match') === SOG_ETAG)
        return Promise.resolve(new Response(null, { status: 304 }));
      const match = /^bytes=(\d+)-(\d+)$/.exec(headers.get('range') ?? '');
      if (!match) throw new Error('Expected an archive range');
      const [start, end] = [Number(match[1]), Number(match[2])];
      if (start > 0) expect(headers.get('if-range')).toBe(SOG_MODIFIED);
      requests.push({ start, end });
      return Promise.resolve(
        new Response(new Uint8Array(end + 1 - start).fill(requests.length), {
          status: 206,
          headers: {
            'content-range': `bytes ${String(start)}-${String(end)}/${String(SOG_SIZE)}`,
            'last-modified': SOG_MODIFIED,
            etag: SOG_ETAG,
          },
        }),
      );
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net, origin: ORIGIN });
    const response = await cache.fetch(WORLD_SOG);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-range')).toBeNull();
    expect(bytes).toHaveLength(SOG_SIZE);
    expect(requests).toHaveLength(5);
    requests.forEach(({ start, end }, index) => {
      expect(start).toBe(index === 0 ? 0 : requests[index - 1].end + 1);
      expect(bytes[start]).toBe(index + 1);
      expect(bytes[end]).toBe(index + 1);
    });
    expect(requests.at(-1)?.end).toBe(SOG_SIZE - 1);
    await settle();
    expect(await cache.usage()).toEqual({ bytes: SOG_SIZE, files: 1 });
    expect((await (await cache.fetch(WORLD_SOG)).arrayBuffer()).byteLength).toBe(SOG_SIZE);
    expect(net).toHaveBeenCalledTimes(6);
  });

  it('uses a server’s full answer when it ignores the archive range', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    expect((await (await cache.fetch(WORLD_SOG)).arrayBuffer()).byteLength).toBe(1000);
    expect(net.calls).toHaveLength(1);
    expect(new Headers(net.calls[0].init?.headers).has('range')).toBe(true);
  });

  it.each([
    'new etag',
    'wrong total',
    'short body',
    'network error',
    'small archive',
    'oversized archive',
  ])('falls back to one full download after a %s', async (failure) => {
    const net = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const match = /^bytes=(\d+)-(\d+)$/.exec(headers.get('range') ?? '');
      if (!match) return Promise.resolve(new Response('complete replacement'));
      const [start, end] = [Number(match[1]), Number(match[2])];
      const tail = start > 0;
      if (tail && failure === 'network error') return Promise.reject(new TypeError('offline'));
      const length = end + 1 - start - (tail && failure === 'short body' ? 1 : 0);
      let total = SOG_SIZE;
      if (failure === 'small archive') total = end + 1;
      if (failure === 'oversized archive') total = 128 * 1024 * 1024 + 1;
      const reported = total + (tail && failure === 'wrong total' ? 1 : 0);
      return Promise.resolve(
        new Response(new Uint8Array(length), {
          status: 206,
          headers: {
            'content-range': `bytes ${String(start)}-${String(end)}/${String(reported)}`,
            'last-modified': SOG_MODIFIED,
            etag: tail && failure === 'new etag' ? '"updated"' : '"original"',
          },
        }),
      );
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net, origin: ORIGIN });
    expect(await (await cache.fetch(WORLD_SOG)).text()).toBe('complete replacement');
    const calls = net.mock.calls.filter(([, init]) => !new Headers(init?.headers).has('range'));
    expect(calls).toHaveLength(1);
  });

  it('cancels pending range bodies on a validator mismatch before starting the full request', async () => {
    const cancel = vi.fn();
    let parts = 0;
    const net = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const match = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range') ?? '');
      if (!match) {
        expect(cancel).toHaveBeenCalled();
        return Promise.resolve(new Response('current archive'));
      }
      const [start, end] = [Number(match[1]), Number(match[2])];
      const headers = {
        'content-range': `bytes ${String(start)}-${String(end)}/${String(SOG_SIZE)}`,
        'last-modified': SOG_MODIFIED,
        etag: ++parts === 3 ? SOG_ETAG.replace(/818"$/, '819"') : SOG_ETAG,
      };
      const body =
        start === 0 ? new Uint8Array(end + 1) : new ReadableStream<Uint8Array>({ cancel });
      return Promise.resolve(new Response(body, { status: 206, headers }));
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net, origin: ORIGIN });
    expect(await (await cache.fetch(WORLD_SOG)).text()).toBe('current archive');
    expect(cancel).toHaveBeenCalledTimes(4);
    expect(net).toHaveBeenCalledTimes(6);
  });

  it('cancels an in-flight world range with the caller’s reason and does not retry', async () => {
    const controller = new AbortController();
    const reason = new Error('left the game');
    const net = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).has('range')).toBe(true);
      controller.abort(reason);
      const rejected = init?.signal?.reason as Error;
      return Promise.reject(rejected);
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net, origin: ORIGIN });
    await expect(cache.fetch(WORLD_SOG, { signal: controller.signal })).rejects.toBe(reason);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it('does not probe generic, cross-origin or already ranged assets', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    await cache.fetch(`${ORIGIN}/assets/place.sog`);
    await cache.fetch('https://other.test/game/worlds/imported-room/place/place.sog');
    await cache.fetch(WORLD_SOG, { headers: { range: 'bytes=0-31' } });
    expect(net.calls.map(({ init }) => new Headers(init?.headers).get('range'))).toEqual([
      null,
      null,
      'bytes=0-31',
    ]);
  });

  it('answers a file named by its hash from the cache, with no request', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    const first = await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    expect((await first.arrayBuffer()).byteLength).toBe(1000);
    await settle();
    const second = await cache.fetch(`${ORIGIN}/elsewhere/head.aosrig`, { sha256: SHA });
    expect((await second.arrayBuffer()).byteLength).toBe(1000);
    expect(second.url).toBe(`${ORIGIN}/elsewhere/head.aosrig`);
    expect(net.calls).toHaveLength(1);
    // the hash never reaches the network, and the browser's own cache is not a second copy
    expect(net.calls[0].init).not.toHaveProperty('sha256');
    expect(net.calls[0].init?.cache).toBe('no-store');
    expect(await cache.usage()).toEqual({ bytes: 1000, files: 1 });
  });

  it('asks the network again for a file it holds by URL, and answers a 304 from the copy', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    await (await cache.fetch(`${ORIGIN}/world.spz`)).arrayBuffer();
    await settle();
    const again = await cache.fetch(`${ORIGIN}/world.spz`);
    expect(again.status).toBe(200);
    expect((await again.arrayBuffer()).byteLength).toBe(1000);
    expect(net.calls).toHaveLength(2);
    expect(new Headers(net.calls[1].init?.headers).get('if-none-match')).toBe('"v1"');
  });

  it('answers a copy with the URL its redirect landed on', async () => {
    const landed = `${ORIGIN}/v7/character.json`;
    const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (new Headers(init?.headers).get('if-none-match') === '"v7"')
        return Promise.resolve(new Response(null, { status: 304 }));
      const response = new Response('{}', { headers: { etag: '"v7"' } });
      Object.defineProperty(response, 'url', { value: landed });
      return Promise.resolve(response);
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch, origin: ORIGIN });
    expect((await cache.fetch(`${ORIGIN}/character.json`)).url).toBe(landed);
    await settle();
    const again = await cache.fetch(`${ORIGIN}/character.json`);
    expect(again.url).toBe(landed);
    expect(await again.text()).toBe('{}');
  });

  it('answers from the copy when the network is down', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    await (await cache.fetch(`${ORIGIN}/world.spz`)).arrayBuffer();
    await settle();
    net.fetch.mockRejectedValueOnce(new TypeError('offline'));
    expect((await (await cache.fetch(`${ORIGIN}/world.spz`)).arrayBuffer()).byteLength).toBe(1000);
  });

  it('leaves another origin, a range, no-store and a file with nothing to check it by to the network', async () => {
    const net = network();
    const storage = memoryStorage();
    const cache = createAssetCache({ storage, fetch: net.fetch, origin: ORIGIN });
    await cache.fetch('https://cdn.test/world.spz');
    await cache.fetch(`${ORIGIN}/world.spz`, { headers: { range: 'bytes=0-9' } });
    await cache.fetch(`${ORIGIN}/world.spz`, { cache: 'no-store' });
    await cache.fetch(`${ORIGIN}/a.bin`, { method: 'POST' });
    const bare = createAssetCache({
      storage,
      origin: ORIGIN,
      fetch: () => Promise.resolve(new Response(new Uint8Array(10))),
    });
    await (await bare.fetch(`${ORIGIN}/plain.bin`)).arrayBuffer();
    await settle();
    expect(await cache.usage()).toEqual({ bytes: 0, files: 0 });
    expect(net.calls.map((c) => c.init?.cache)).toEqual([
      undefined,
      undefined,
      'no-store',
      undefined,
    ]);
  });

  it('keeps a file named by its hash from another origin, with no request the second time', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    await (await cache.fetch('https://aam.test/head.aosrig', { sha256: SHA })).arrayBuffer();
    await settle();
    await (await cache.fetch('https://aam.test/head.aosrig', { sha256: SHA })).arrayBuffer();
    expect(net.calls).toHaveLength(1);
  });

  it('downloads a file asked for twice at once only once', async () => {
    const net = network();
    const cache = createAssetCache({ storage: memoryStorage(), fetch: net.fetch, origin: ORIGIN });
    const [a, b, c] = await Promise.all([
      cache.fetch(`${ORIGIN}/a/points.psp`, { sha256: SHA }),
      cache.fetch(`${ORIGIN}/b/points.psp`, { sha256: SHA }),
      cache.fetch(`${ORIGIN}/c/points.psp`, { sha256: SHA }),
    ]);
    expect((await a.arrayBuffer()).byteLength).toBe(1000);
    expect((await b.arrayBuffer()).byteLength).toBe(1000);
    expect((await c.arrayBuffer()).byteLength).toBe(1000);
    expect(b.url).toBe(`${ORIGIN}/b/points.psp`);
    expect(net.calls).toHaveLength(1);
  });

  it('fetches a file again itself when the download it waited on did not get into the cache', async () => {
    let n = 0;
    const fetch = vi.fn(() => {
      n += 1;
      // the first answer breaks part way, so nothing is kept
      const body =
        n === 1
          ? new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array(10));
                controller.error(new TypeError('connection reset'));
              },
            })
          : new Uint8Array(1000);
      return Promise.resolve(new Response(body));
    });
    const cache = createAssetCache({ storage: memoryStorage(), fetch, origin: ORIGIN });
    const first = cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    const second = cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    await expect((await first).arrayBuffer()).rejects.toThrow();
    expect((await (await second).arrayBuffer()).byteLength).toBe(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('lets a second ask give up while it waits for the first download', async () => {
    let release: (r: Response) => void = () => undefined;
    const fetch = vi.fn(() => new Promise<Response>((r) => (release = r)));
    const cache = createAssetCache({ storage: memoryStorage(), fetch, origin: ORIGIN });
    const first = cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    const abort = new AbortController();
    const second = cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA, signal: abort.signal });
    await settle();
    abort.abort(new Error('gone'));
    await expect(second).rejects.toThrow('gone');
    release(new Response(new Uint8Array(1000)));
    expect((await (await first).arrayBuffer()).byteLength).toBe(1000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('goes to the network past its copy on reload, and keeps the new bytes', async () => {
    let size = 1000;
    const fetch = vi.fn(() => Promise.resolve(new Response(new Uint8Array(size))));
    const cache = createAssetCache({ storage: memoryStorage(), fetch, origin: ORIGIN });
    await (await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA })).arrayBuffer();
    await settle();
    size = 500;
    const fresh = await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA, cache: 'reload' });
    expect((await fresh.arrayBuffer()).byteLength).toBe(500);
    await settle();
    const kept = await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    expect((await kept.arrayBuffer()).byteLength).toBe(500);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('lets the least recently used files go past its budget', async () => {
    let clock = 0;
    const net = network();
    const cache = createAssetCache({
      storage: memoryStorage(),
      fetch: net.fetch,
      origin: ORIGIN,
      maxBytes: 4000,
      now: () => (clock += 1),
    });
    const sha = (n: number): string => String(n).repeat(64);
    const at = (n: number): string => `${ORIGIN}/${String(n)}.bin`;
    for (const n of [1, 2, 3]) {
      await (await cache.fetch(at(n), { sha256: sha(n) })).arrayBuffer();
      await settle();
    }
    // the first is used again, so the second is the oldest when a fourth and fifth come
    await (await cache.fetch(`${ORIGIN}/1.bin`, { sha256: sha(1) })).arrayBuffer();
    for (const n of [4, 5]) {
      await (await cache.fetch(at(n), { sha256: sha(n) })).arrayBuffer();
      await settle();
    }
    expect(await cache.usage()).toEqual({ bytes: 4000, files: 4 });
    net.calls.length = 0;
    await (await cache.fetch(`${ORIGIN}/1.bin`, { sha256: sha(1) })).arrayBuffer();
    expect(net.calls).toHaveLength(0);
    await (await cache.fetch(`${ORIGIN}/2.bin`, { sha256: sha(2) })).arrayBuffer();
    expect(net.calls).toHaveLength(1);
  });

  it('does not keep a file that alone takes more than a quarter of the budget', async () => {
    const net = network(2000);
    const cache = createAssetCache({
      storage: memoryStorage(),
      fetch: net.fetch,
      origin: ORIGIN,
      maxBytes: 4000,
    });
    await (await cache.fetch(`${ORIGIN}/big.bin`, { sha256: SHA })).arrayBuffer();
    await settle();
    expect(await cache.usage()).toEqual({ bytes: 0, files: 0 });
  });

  it('lets nothing go when a download breaks part way', async () => {
    const net = network();
    let broken = false;
    const fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (!broken) return net.fetch(input, init);
      let pulls = 0;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new Uint8Array(500));
          else {
            await new Promise((done) => setTimeout(done, 5));
            controller.error(new Error('the line dropped'));
          }
        },
      });
      return Promise.resolve(new Response(body, { headers: { 'content-length': '1000' } }));
    };
    const cache = createAssetCache({ storage: memoryStorage(), fetch, origin: ORIGIN });
    for (const n of [1, 2]) {
      await (
        await cache.fetch(`${ORIGIN}/${String(n)}.bin`, { sha256: String(n).repeat(64) })
      ).arrayBuffer();
      await settle();
    }
    broken = true;
    await expect(
      (await cache.fetch(`${ORIGIN}/3.bin`, { sha256: '3'.repeat(64) })).arrayBuffer(),
    ).rejects.toThrow();
    await settle();
    expect(await cache.usage()).toEqual({ bytes: 2000, files: 2 });
  });

  it('lets the oldest files go when the storage is full, as many bytes as the file', async () => {
    const memory = memoryStorage();
    const bucket = await memory.open('gameable-assets-v1');
    const put = bucket.put.bind(bucket);
    let full = false;
    bucket.put = async (key: RequestInfo | URL, response: Response): Promise<void> => {
      if (!full) return put(key, response);
      await response.arrayBuffer();
      throw new DOMException('full', 'QuotaExceededError');
    };
    const storage = { ...memory, open: () => Promise.resolve(bucket) };
    const net = network();
    const cache = createAssetCache({
      storage,
      fetch: net.fetch,
      origin: ORIGIN,
      maxBytes: 100_000,
    });
    for (const n of [1, 2, 3]) {
      await (
        await cache.fetch(`${ORIGIN}/${String(n)}.bin`, { sha256: String(n).repeat(64) })
      ).arrayBuffer();
      await settle();
    }
    full = true;
    await (await cache.fetch(`${ORIGIN}/4.bin`, { sha256: '4'.repeat(64) })).arrayBuffer();
    await settle();
    expect(await cache.usage()).toEqual({ bytes: 2000, files: 2 });
    net.calls.length = 0;
    await (await cache.fetch(`${ORIGIN}/1.bin`, { sha256: '1'.repeat(64) })).arrayBuffer();
    expect(net.calls).toHaveLength(1);
  });

  it('keeps its index across pages, and lets go of files the index does not name', async () => {
    const storage = memoryStorage();
    const net = network();
    const first = createAssetCache({ storage, fetch: net.fetch, origin: ORIGIN });
    await (await first.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA })).arrayBuffer();
    await settle();
    // the index is written a second after the last change
    await new Promise((done) => setTimeout(done, 1100));
    const rows = storage.buckets.get('gameable-assets-v1');
    rows?.set('https://gameable-asset-cache.invalid/sha256/stray', new Response('x'));
    const next = createAssetCache({ storage, fetch: net.fetch, origin: ORIGIN });
    expect(await next.usage()).toEqual({ bytes: 1000, files: 1 });
    expect(rows?.has('https://gameable-asset-cache.invalid/sha256/stray')).toBe(false);
  });

  it('is only the network without Cache Storage', async () => {
    const net = network();
    const cache = createAssetCache({ fetch: net.fetch, origin: ORIGIN });
    await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    await cache.fetch(`${ORIGIN}/head.aosrig`, { sha256: SHA });
    expect(net.calls).toHaveLength(2);
  });
});

describe('pageAssetCache', () => {
  it('is none without Cache Storage, or when the page turned it off', () => {
    expect(pageAssetCache()).toBeNull();
    (globalThis as { caches?: unknown }).caches = memoryStorage();
    expect(pageAssetCache()).not.toBeNull();
    expect(pageAssetCache()).toBe(pageAssetCache());
    (globalThis as { __gameableAssetCache?: unknown }).__gameableAssetCache = false;
    expect(pageAssetCache()).toBeNull();
  });
});
