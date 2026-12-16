/**
 * The page's asset cache: big files kept in the browser's Cache Storage, so a reload does not download them again.
 *
 * The browser's own HTTP cache does not keep a game's files reliably. A dev server sends them `no-cache` with an
 * ETag made of size and mtime, so a sandbox that pulls the same file again changes the ETag and the browser downloads
 * it whole; and Chrome dropped a 42 MB character head between two fetches a second apart while it kept the 2 MB body
 * (Wildbound on the sandbox: 11 MB on the wire, every reload, for every head). This cache holds them
 * itself, least recently used out first, within a byte budget.
 *
 * - **A file named by its hash** (`init.sha256`, 64 hex characters: a character package's files, which the loader
 *   checks against `character.json`) is answered from the cache with no request at all. The cache does not hash it
 *   again: the loader does, and a file that does not match is asked for once more with `cache: 'reload'`, which goes
 *   to the network and replaces the copy.
 * - **Any other file on the page's own origin** is kept with its ETag or Last-Modified and asked for again with them;
 *   a 304 is answered from the copy, and so is a network that is down.
 * - Everything else goes straight to the network: another origin (a conditional request would need a CORS preflight
 *   the server may refuse), a method other than GET, a range, `cache: 'no-store'`, a response that is not a plain 200
 *   or says `no-store`, and a file with nothing to check it by.
 *
 * The page turns it off before the game loads with `globalThis.__gameableAssetCache = false`. A page without Cache
 * Storage (Node, an insecure origin) has none, and every fetch goes to the network.
 */

import { fetchWorldSog } from './worldSogDownload.js';

/** A `fetch`, as the loaders take one. */
export type AssetFetch = (input: RequestInfo | URL, init?: AssetFetchInit) => Promise<Response>;

/** `fetch`'s options, plus the file's hash when the caller knows it. */
export type AssetFetchInit = RequestInit & {
  /** The file's SHA-256 as 64 hex characters: the cache answers it without asking the network. */
  readonly sha256?: string;
};

/** Options for {@link createAssetCache}. */
export interface AssetCacheOptions {
  /** Bytes the cache may hold; the least recently used files go past it. Default 2 GiB. */
  readonly maxBytes?: number;
  /** The Cache Storage to use. Default `globalThis.caches`; none means no cache. */
  readonly storage?: CacheStorage;
  /** The bucket's name. Default `gameable-assets-v1`. */
  readonly name?: string;
  /** The network under the cache. Default the global `fetch`. */
  readonly fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** The page's own origin, for which files may be revalidated. Default `location.origin`. */
  readonly origin?: string;
  /** The clock for least recently used. Default `Date.now`. */
  readonly now?: () => number;
}

/** What the cache holds. */
export interface AssetCacheUsage {
  /** Bytes, over every file. */
  readonly bytes: number;
  /** Files. */
  readonly files: number;
}

/** The asset cache. */
export interface AssetCache {
  /** Fetch through the cache, over the network it was made with. */
  readonly fetch: AssetFetch;
  /**
   * The same cache over another network: a host's own `fetch` (credentials, a proxy).
   *
   * @param network The `fetch` a miss goes to.
   * @returns A fetch through this cache.
   */
  over(network: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): AssetFetch;
  /**
   * What it holds now.
   *
   * @returns Bytes and files.
   */
  usage(): Promise<AssetCacheUsage>;
  /**
   * Forget every file.
   *
   * @returns Resolves once the bucket is gone.
   */
  clear(): Promise<void>;
}

/** The default byte budget: 2 GiB, a dozen characters' full packages. */
export const DEFAULT_ASSET_CACHE_BYTES = 2 * 1024 * 1024 * 1024;

/** The bucket's default name. */
const DEFAULT_NAME = 'gameable-assets-v1';

/** The keys live under this made-up origin: nothing is ever fetched from it. */
const KEY_ORIGIN = 'https://gameable-asset-cache.invalid/';

/** The key of the least-recently-used index, in the same bucket. */
const INDEX_KEY = `${KEY_ORIGIN}index`;

/** Milliseconds a change to the index waits before it is written, so a load's many touches are one write. */
const INDEX_WRITE_MS = 1000;

/** A file is not kept when it alone would take more than this share of the budget. */
const LARGEST_SHARE = 0.25;

/** One file the cache holds, in the index. */
interface Held {
  /** Its bytes. */
  bytes: number;
  /** When it was last answered or stored, by the cache's clock. */
  used: number;
}

/** The stored copy's own headers, which carry what it was stored with. */
const STORED_URL = 'x-gameable-url';
const STORED_ETAG = 'x-gameable-etag';
const STORED_MODIFIED = 'x-gameable-last-modified';

/**
 * Make an asset cache. Most code wants the page's one, {@link pageAssetCache}.
 *
 * @param options The budget, the storage, the network and the clock.
 * @returns The cache.
 * @example
 * ```ts
 * import { createAssetCache } from 'gameable/core';
 *
 * const cache = createAssetCache({ maxBytes: 512 * 1024 * 1024 });
 * const response = await cache.fetch('characters/hero/head-b98a395cb50e.aosrig', {
 *   sha256: 'b98a395cb50e761c5054a1676af62f01436b275cbee279537274dbb8126b6335',
 * });
 * console.log(response.ok, (await cache.usage()).files);
 * ```
 */
export function createAssetCache(options: AssetCacheOptions = {}): AssetCache {
  const storage = options.storage ?? (globalThis as { caches?: CacheStorage }).caches;
  const name = options.name ?? DEFAULT_NAME;
  const maxBytes = options.maxBytes ?? DEFAULT_ASSET_CACHE_BYTES;
  const now = options.now ?? Date.now;
  const origin =
    options.origin ?? (globalThis as { location?: { origin?: string } }).location?.origin ?? '';
  const network =
    options.fetch ??
    ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => fetch(input, init));

  let bucket: Promise<Cache | undefined> | undefined;
  let index: Promise<Map<string, Held>> | undefined;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The files named by their hash on their way into the cache, each to whether it got there: a second ask for one waits
   * for the copy instead of downloading it again (two of the same character loading at once).
   */
  const coming = new Map<string, Promise<boolean>>();

  /**
   * The bucket, opened once; `undefined` where there is no Cache Storage or it will not open.
   *
   * @returns The bucket.
   */
  function open(): Promise<Cache | undefined> {
    if (storage === undefined) return Promise.resolve(undefined);
    bucket ??= storage.open(name).catch(() => undefined);
    return bucket;
  }

  /**
   * The index, read once and squared with what the bucket holds: a file the index does not name (another tab's, a
   * write that never finished) is let go, so nothing stays past the budget unseen.
   *
   * @returns The index.
   */
  function held(): Promise<Map<string, Held>> {
    index ??= (async () => {
      const map = new Map<string, Held>();
      const cache = await open();
      if (cache === undefined) return map;
      try {
        const stored = await cache.match(INDEX_KEY);
        const rows = stored ? ((await stored.json()) as Record<string, Partial<Held> | null>) : {};
        for (const [key, row] of Object.entries(rows))
          if (typeof row?.bytes === 'number' && typeof row.used === 'number')
            map.set(key, { bytes: row.bytes, used: row.used });
        const there = new Set<string>();
        for (const request of await cache.keys()) {
          if (request.url === INDEX_KEY) continue;
          there.add(request.url);
          if (!map.has(request.url)) await cache.delete(request.url);
        }
        for (const key of [...map.keys()]) if (!there.has(key)) map.delete(key);
      } catch {
        /* an index that cannot be read starts empty */
      }
      return map;
    })();
    return index;
  }

  /** Write the index soon, once for a burst of changes. */
  function saveSoon(): void {
    if (writeTimer !== undefined) return;
    writeTimer = setTimeout(() => {
      writeTimer = undefined;
      void save();
    }, INDEX_WRITE_MS);
  }

  /**
   * Write the index now.
   *
   * @returns Resolves once written, or once it could not be.
   */
  async function save(): Promise<void> {
    const cache = await open();
    if (cache === undefined) return;
    try {
      const rows = Object.fromEntries(await held());
      await cache.put(INDEX_KEY, new Response(JSON.stringify(rows)));
    } catch {
      /* the next change writes it again */
    }
  }

  /**
   * Let the least recently used files go until `room` more bytes fit the budget.
   *
   * @param map The index.
   * @param cache The bucket.
   * @param room Bytes to make room for.
   * @returns Resolves once they are gone.
   */
  async function evict(map: Map<string, Held>, cache: Cache, room: number): Promise<void> {
    let total = room;
    for (const row of map.values()) total += row.bytes;
    if (total <= maxBytes) return;
    const oldest = [...map.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [key, row] of oldest) {
      if (total <= maxBytes) break;
      map.delete(key);
      total -= row.bytes;
      await cache.delete(key).catch(() => false);
    }
    saveSoon();
  }

  /**
   * Keep a response's body under `key` as it streams to the caller; nothing is kept when the stream fails or is
   * cancelled part way.
   *
   * @param key The key.
   * @param url The file's URL.
   * @param response The network's response, a 200 with a body.
   * @param kept Told whether the copy was stored, once it is or is not.
   * @returns The response to give the caller: the same bytes, streamed.
   */
  function keep(
    key: string,
    url: string,
    response: Response,
    kept: (stored: boolean) => void = () => undefined,
  ): Response {
    const body = response.body;
    if (body === null) {
      kept(false);
      return response;
    }
    const [toCaller, toCache] = body.tee();
    let bytes = 0;
    const counted = toCache.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength;
          controller.enqueue(chunk);
        },
      }),
    );
    // Where a redirect landed, so a copy answers with it as the network did (a package resolves its files beside it).
    const landed = response.url === '' ? url : response.url;
    const headers = new Headers();
    const type = response.headers.get('content-type');
    if (type !== null) headers.set('content-type', type);
    headers.set(STORED_URL, landed);
    const etag = response.headers.get('etag');
    if (etag !== null) headers.set(STORED_ETAG, etag);
    const modified = response.headers.get('last-modified');
    if (modified !== null) headers.set(STORED_MODIFIED, modified);
    void (async () => {
      const cache = await open();
      if (cache === undefined) {
        await counted.cancel().catch(() => undefined);
        kept(false);
        return;
      }
      const map = await held();
      const expected = Number(response.headers.get('content-length') ?? 0);
      if (expected > 0) await evict(map, cache, expected);
      try {
        await cache.put(key, new Response(counted, { headers }));
      } catch (cause) {
        // A stream that broke or was cancelled keeps nothing and lets nothing go. Storage that is full lets the oldest
        // files go, as many bytes as this one, so the next one fits.
        if ((cause as { name?: unknown } | null)?.name === 'QuotaExceededError') {
          let total = 0;
          for (const row of map.values()) total += row.bytes;
          await evict(map, cache, maxBytes - total + Math.max(bytes, expected));
        }
        kept(false);
        return;
      }
      map.set(key, { bytes, used: now() });
      kept(true);
      await evict(map, cache, 0);
      saveSoon();
    })().catch(() => {
      kept(false);
    });
    return answer(new Response(toCaller, response), landed);
  }

  /**
   * A response that says the URL it is for, as the network's would.
   *
   * @param response The response.
   * @param url Its URL.
   * @returns The same response.
   */
  function answer(response: Response, url: string): Response {
    if (response.url === '') Object.defineProperty(response, 'url', { value: url });
    return response;
  }

  /**
   * Mark a file used now.
   *
   * @param key Its key.
   * @returns Resolves once marked.
   */
  async function touch(key: string): Promise<void> {
    const row = (await held()).get(key);
    if (row === undefined) return;
    row.used = now();
    saveSoon();
  }

  /**
   * The cache's key for a request, or `null` when it goes straight to the network.
   *
   * @param url The request's absolute URL.
   * @param sha The file's hash, when the caller gave it.
   * @returns The key.
   */
  function keyOf(url: string, sha: string | undefined): string | null {
    if (typeof sha === 'string' && /^[a-f0-9]{64}$/.test(sha)) return `${KEY_ORIGIN}sha256/${sha}`;
    if (origin !== '' && url.startsWith(`${origin}/`))
      return `${KEY_ORIGIN}url/${encodeURIComponent(url)}`;
    return null;
  }

  /**
   * Fetch through the cache.
   *
   * @param under The network.
   * @param input What to fetch.
   * @param init Its options, the hash among them.
   * @returns The response: the cache's copy, or the network's.
   */
  async function through(
    under: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
    input: RequestInfo | URL,
    init?: AssetFetchInit,
  ): Promise<Response> {
    // The hash is the cache's own: the network is given the rest.
    const { sha256: hash, ...rest } = init ?? {};
    const request = typeof input === 'object' && 'method' in input ? input : null;
    const method = (rest.method ?? request?.method ?? 'GET').toUpperCase();
    const ranged =
      new Headers(rest.headers).has('range') || (request?.headers.has('range') ?? false);
    const page = (globalThis as { location?: { href?: string } }).location?.href;
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      page,
    ).href;
    const key = method === 'GET' && !ranged && rest.cache !== 'no-store' ? keyOf(url, hash) : null;
    const cache = key === null ? undefined : await open();
    if (key === null || cache === undefined) return under(input, rest);

    const hashed = key.startsWith(`${KEY_ORIGIN}sha256/`);
    const hit = rest.cache === 'reload' ? undefined : await cache.match(key).catch(() => undefined);
    if (hit !== undefined && hashed) {
      void touch(key);
      return answer(hit, url);
    }
    // The same file on its way already: its copy, once stored. One that did not get there is fetched again here.
    const pending = hashed && rest.cache !== 'reload' ? coming.get(key) : undefined;
    if (pending !== undefined) {
      const copy = (await until(pending, rest.signal))
        ? await cache.match(key).catch(() => undefined)
        : undefined;
      if (copy !== undefined) {
        void touch(key);
        return answer(copy, url);
      }
    }
    // A copy by URL answers with the URL it was stored from: where a redirect landed.
    const stored = hit?.headers.get(STORED_URL) ?? url;
    let response: Response;
    if (hit !== undefined) {
      // Asked again with what it was stored with: a 304 is the copy.
      const headers = new Headers(rest.headers);
      const etag = hit.headers.get(STORED_ETAG);
      const modified = hit.headers.get(STORED_MODIFIED);
      if (etag !== null) headers.set('if-none-match', etag);
      else if (modified !== null) headers.set('if-modified-since', modified);
      try {
        response = await under(input, { ...rest, headers, cache: 'no-store' });
      } catch (cause) {
        if (rest.signal?.aborted === true) throw cause;
        void touch(key);
        return answer(hit, stored);
      }
      if (response.status === 304) {
        void touch(key);
        return answer(hit, stored);
      }
    } else {
      // Said on the way before the first await, so an ask that comes while this one downloads waits for it.
      let arrived: (kept: boolean) => void = () => undefined;
      const arrival =
        hashed && !coming.has(key) ? new Promise<boolean>((r) => (arrived = r)) : null;
      if (arrival !== null) {
        coming.set(key, arrival);
        const done = arrived;
        arrived = (kept) => {
          if (coming.get(key) === arrival) coming.delete(key);
          done(kept);
        };
      }
      try {
        // The cache is the copy: the browser's own would be a second one.
        const requestInit: RequestInit = { ...rest, cache: 'no-store' };
        const target = new URL(url);
        response =
          !hashed &&
          target.origin === origin &&
          /^\/game\/worlds\/[^/]+\/place\/place\.sog$/i.test(target.pathname) &&
          (typeof input === 'string' || input instanceof URL)
            ? await fetchWorldSog(under, input, target, requestInit)
            : await under(input, requestInit);
      } catch (cause) {
        arrived(false);
        throw cause;
      }
      if (!worthKeeping(key, response)) {
        arrived(false);
        return response;
      }
      return keep(key, url, response, arrived);
    }
    if (!worthKeeping(key, response)) return response;
    return keep(key, url, response);
  }

  /**
   * Wait for a file on its way, or for the caller to give up on it.
   *
   * @param pending Whether the file got into the cache.
   * @param signal The caller's abort.
   * @returns Whether it did; a rejection when the caller aborted first.
   */
  function until(
    pending: Promise<boolean>,
    signal: AbortSignal | null | undefined,
  ): Promise<boolean> {
    if (!signal) return pending;
    if (signal.aborted) return Promise.reject(signal.reason as Error);
    return new Promise<boolean>((resolve, reject) => {
      const gone = (): void => {
        reject(signal.reason as Error);
      };
      signal.addEventListener('abort', gone, { once: true });
      void pending.then((kept) => {
        signal.removeEventListener('abort', gone);
        resolve(kept);
      });
    });
  }

  /**
   * Whether a network response may be kept.
   *
   * @param key Its key.
   * @param response The response.
   * @returns True for a plain 200 with a body, under the size limit, that does not say `no-store`, and (when it is not
   *   named by its hash) that can be checked again.
   */
  function worthKeeping(key: string, response: Response): boolean {
    if (response.status !== 200 || response.body === null) return false;
    if (/no-store/i.test(response.headers.get('cache-control') ?? '')) return false;
    const size = Number(response.headers.get('content-length') ?? 0);
    if (size > maxBytes * LARGEST_SHARE) return false;
    if (key.startsWith(`${KEY_ORIGIN}sha256/`)) return true;
    return response.headers.has('etag') || response.headers.has('last-modified');
  }

  return {
    fetch: (input, init) => through(network, input, init),
    over: (under) => (input, init) => through(under, input, init),
    async usage() {
      let bytes = 0;
      const map = await held();
      for (const row of map.values()) bytes += row.bytes;
      return { bytes, files: map.size };
    },
    async clear() {
      if (storage === undefined) return;
      await storage.delete(name).catch(() => false);
      bucket = undefined;
      index = undefined;
    },
  };
}

/** The page's cache, made on first use. */
let pageCache: AssetCache | undefined;

/**
 * The page's asset cache, one for every loader on the page; `null` when the page turned it off
 * (`globalThis.__gameableAssetCache = false`) or has no Cache Storage.
 *
 * @returns The cache, or `null`.
 * @example
 * ```ts
 * import { pageAssetCache } from 'gameable/core';
 *
 * const cache = pageAssetCache();
 * const response = await (cache?.fetch ?? fetch)('worlds/bay/world.spz');
 * console.log(response.ok);
 * ```
 */
export function pageAssetCache(): AssetCache | null {
  const page = globalThis as { __gameableAssetCache?: unknown; caches?: CacheStorage };
  if (page.__gameableAssetCache === false || page.caches === undefined) return null;
  pageCache ??= createAssetCache();
  return pageCache;
}
