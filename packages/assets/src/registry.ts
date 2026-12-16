/**
 * The asset registry: string ids in, loaded objects out.
 *
 * Ids are the guest/host contract, so the registry is the only place that knows
 * a URL. Handles are stable, 1-based `u32`s assigned in manifest order, which is
 * what crosses the wasm boundary; `0` means "no asset".
 */
import { fetchGameFile, isNetworkLoadError } from './fetchGameFile.js';
import { emitDiagnostic } from './diagnostic.js';
import { importedSogUrl, readImportedSog } from './importedSog.js';
import type { AssetEntry, AssetManifest } from './manifest.js';
import { gameRoot, gameUrl, joinUrl, resolveAssetUrl } from './manifest.js';

/** Everything a loader is given besides the URL. */
export interface AssetLoaderContext {
  /** The manifest the entry came from. */
  readonly manifest: AssetManifest;
  /** The registry doing the loading, for loaders that need sibling assets. */
  readonly registry: AssetRegistry;
  /** Abort signal, when the caller supplied one. */
  readonly signal?: AbortSignal;
  /** Verified source bytes for pinned entries. Load these instead of fetching the URL again. */
  readonly bytes?: ArrayBuffer;
  /** Retrying game-file transport; loaders must not wrap this in another retry loop. */
  readonly fetch?: typeof fetchGameFile;
}

/**
 * Turns one asset entry into a loaded object.
 *
 * One loader is registered per {@link AssetEntry.type}. What it resolves to is
 * the loader's business: `gltf` yields a `GLTF`, `audio` an `ArrayBuffer`,
 * `splat` and `character` whatever their packages define.
 */
export type AssetLoader = (
  url: string,
  entry: AssetEntry,
  ctx: AssetLoaderContext,
) => Promise<unknown>;

/** Loaders keyed by asset type. */
export type AssetLoaderMap = Readonly<Record<string, AssetLoader>>;

/**
 * Validates candidate or downloaded asset bytes before giving them to a pinned loader.
 *
 * @param bytes The complete asset file.
 * @param expected Its expected lowercase SHA-256.
 * @returns Whether the bytes match the pin.
 */
async function matchesDigest(bytes: ArrayBuffer, expected: string): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return actual === expected;
}

/** One step of a {@link AssetRegistry.preload} run. */
export interface AssetProgress {
  /** Id that just finished. */
  readonly id: string;
  /** Entries finished so far, including failures. */
  readonly loaded: number;
  /** Entries in this run. */
  readonly total: number;
  /** Whether the entry loaded successfully. */
  readonly ok: boolean;
  /** The failure, when `ok` is false. */
  readonly error?: unknown;
}

/** Options accepted by {@link createAssetRegistry}. */
export interface CreateAssetRegistryOptions {
  /** The validated manifest. */
  readonly manifest: AssetManifest;
  /** Loaders by asset type. More can be added later with `registerLoader`. */
  readonly loaders?: AssetLoaderMap;
  /** Abort signal handed to every loader. */
  readonly signal?: AbortSignal;
  /** Browser download for a pinned imported SOG when no verified local copy is available. */
  readonly fetchImportedSog?: (url: URL, init?: RequestInit) => Promise<Response>;
  /**
   * How long one load may take before it is rejected with
   * `GAMEABLE_ASSET_LOAD_TIMEOUT`, in milliseconds. A load that never settles
   * (a stalled download or a decoder that never answers) would otherwise stay
   * loading forever with nothing logged. `0` or `Infinity` turns the deadline off.
   * Defaults to two minutes (`DEFAULT_ASSET_LOAD_TIMEOUT_MS`, 120 000 ms).
   */
  readonly loadTimeoutMs?: number;
}

/** Default deadline for one asset load: two minutes. */
export const DEFAULT_ASSET_LOAD_TIMEOUT_MS = 120_000;

/** Resolves ids to handles, entries, URLs and loaded objects. */
export interface AssetRegistry {
  /** The manifest this registry was built from. */
  readonly manifest: AssetManifest;
  /** Every declared id, in manifest order. */
  readonly ids: readonly string[];

  /**
   * The stable handle for an id.
   *
   * @param id Asset id.
   * @returns A 1-based handle, or `0` when the id is not declared.
   */
  resolve(id: string): number;

  /**
   * The id behind a handle.
   *
   * @param handle Handle from `resolve`.
   * @returns The id, or `undefined` for `0` and out-of-range handles.
   */
  idOf(handle: number): string | undefined;

  /**
   * The manifest entry for an id or a handle.
   *
   * @param idOrHandle Asset id or handle.
   * @returns The entry, or `undefined` when unknown.
   */
  entry(idOrHandle: string | number): AssetEntry | undefined;

  /**
   * The resolved URL for an id or a handle.
   *
   * @param idOrHandle Asset id or handle.
   * @returns The URL, or `undefined` when unknown.
   */
  url(idOrHandle: string | number): string | undefined;

  /**
   * The resolved URL of a video entry's poster (the still shown until its first frame).
   *
   * @param idOrHandle Asset id or handle.
   * @returns The URL, or `undefined` when unknown or when the entry has no poster.
   */
  poster(idOrHandle: string | number): string | undefined;

  /**
   * A path resolved as an entry's `src` is: against the `baseUrl` of the manifest the entry came
   * from. For a file named beside an asset (a splat's `bakedLighting`).
   *
   * @param idOrHandle Asset id or handle.
   * @param path Relative path or absolute URL.
   * @returns The URL, or `undefined` when the asset is unknown.
   */
  urlFor(idOrHandle: string | number, path: string): string | undefined;

  /**
   * Load an asset, or return the promise for one already loading or loaded.
   *
   * Repeat calls for the same id share one promise — the in-flight one while
   * it is loading, then the resolved one forever after — so a hot path may
   * call this every frame without allocating. An unknown id rejects with a
   * shared {@link AssetError}, which is deliberately the same error object
   * every time.
   *
   * @param idOrHandle Asset id or handle.
   * @returns The loaded object.
   */
  load(idOrHandle: string | number): Promise<unknown>;

  /**
   * The already-loaded object for an id.
   *
   * @param idOrHandle Asset id or handle.
   * @returns The object, or `undefined` when it is not loaded yet.
   */
  get(idOrHandle: string | number): unknown;

  /**
   * Load every asset, or every asset carrying `tag`.
   *
   * @param tag Optional tag filter.
   * @returns Resolves once the whole set has settled.
   */
  preload(tag?: string): Promise<void>;

  /**
   * Subscribe to preload progress.
   *
   * @param cb Called once per finished entry.
   * @returns An unsubscribe function.
   */
  onProgress(cb: (progress: AssetProgress) => void): () => void;

  /**
   * Add another manifest's entries while the engine runs: a world package, or
   * anything else that arrives after the game's own manifest was read.
   *
   * Each entry gets the next handle, so every handle already given out stays
   * what it was, and each `src` resolves against the added manifest's own
   * `baseUrl`. An id the registry already holds keeps its first entry and is
   * returned among the skipped, so loading the same world twice is harmless.
   *
   * @param more A parsed manifest (`parseManifest`).
   * @returns The ids that were already declared and were left as they were.
   */
  add(more: AssetManifest): string[];

  /**
   * Register (or replace) the loader for an asset type.
   *
   * This is how `gameable/splat` and `gameable/character` add the `splat`
   * and `character` types without core depending on them.
   *
   * @param type Asset type the loader handles.
   * @param loader The loader.
   * @returns Nothing.
   */
  registerLoader(type: string, loader: AssetLoader): void;

  /**
   * Whether a loader is registered for a type.
   *
   * @param type Asset type.
   * @returns True when a loader exists.
   */
  hasLoader(type: string): boolean;

  /**
   * Drop every cached object and in-flight promise.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/** An asset operation that could not be completed. */
export class AssetError extends Error {
  /** The id involved, when there is one. */
  readonly assetId: string;
  /** Stable diagnostic code for integrity or connection failures. */
  readonly code?: string;

  /**
   * Build an asset error.
   *
   * @param assetId Asset id involved.
   * @param message What went wrong.
   * @param options Standard `Error` options, used to keep the cause.
   */
  constructor(assetId: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AssetError';
    this.assetId = assetId;
  }
}

/**
 * Build an asset registry over a validated manifest.
 *
 * @param options Manifest, loaders and an optional abort signal.
 * @returns The registry.
 *
 * @example
 * ```ts
 * import { createAssetRegistry, parseManifest } from 'gameable/assets';
 *
 * const manifest = parseManifest({
 *   version: 1,
 *   baseUrl: 'assets/',
 *   assets: [{ id: 'shot', type: 'audio', src: 'sfx/shot.ogg', tags: ['sfx'] }],
 * });
 * const assets = createAssetRegistry({ manifest, loaders: {} });
 * console.log(assets.resolve('shot')); // 1
 * console.log(assets.resolve('nope')); // 0
 * ```
 */
export function createAssetRegistry(options: CreateAssetRegistryOptions): AssetRegistry {
  const { manifest } = options;
  // Handles are 1-based positions in this array, so everything a handle needs —
  // the entry, the id, the URL — is one index away and nothing is searched.
  const entries: AssetEntry[] = [...manifest.assets];
  const ids: string[] = entries.map((e) => e.id);
  const urls: string[] = entries.map((e) => resolveAssetUrl(manifest, e));
  const posters: (string | undefined)[] = entries.map((e) =>
    e.poster === undefined ? undefined : joinUrl(manifest.baseUrl, e.poster),
  );
  /** The `baseUrl` each entry's manifest gave. */
  const bases: string[] = entries.map(() => manifest.baseUrl);
  const handles = new Map<string, number>();
  for (const [i, entry] of entries.entries()) {
    handles.set(entry.id, i + 1);
    for (const alias of entry.aliases ?? []) handles.set(alias, i + 1);
  }

  const loaders = new Map<string, AssetLoader>(Object.entries(options.loaders ?? {}));
  const cache = new Map<string, unknown>();
  const inFlight = new Map<string, Promise<unknown>>();
  /** One resolved promise per loaded id, so a cache hit allocates nothing. */
  const settled = new Map<string, Promise<unknown>>();
  /** One rejected promise per unknown id, so a miss allocates nothing either. */
  const unknown = new Map<string, Promise<never>>();
  const progressListeners = new Set<(progress: AssetProgress) => void>();

  /**
   * Normalise an id-or-handle argument to a handle.
   *
   * @param idOrHandle Asset id or handle.
   * @returns The 1-based handle, or `0` when the argument names nothing.
   */
  function toHandle(idOrHandle: string | number): number {
    if (typeof idOrHandle === 'number') {
      return idOrHandle >= 1 && idOrHandle <= entries.length ? idOrHandle : 0;
    }
    return handles.get(idOrHandle) ?? 0;
  }

  /**
   * The cached rejection for an id that is not in the manifest.
   *
   * A game that asks for a missing sound asks for it on every shot, and
   * building an `AssetError` — with its stack — sixty times a second is a
   * measurable cost for a call that does nothing. One error and one rejected
   * promise per distinct name is enough; a sink is attached at construction so
   * a caller that never awaits it cannot trip an unhandled-rejection warning.
   *
   * @param idOrHandle Whatever the caller passed.
   * @returns The shared rejected promise for that name.
   */
  function rejectUnknown(idOrHandle: string | number): Promise<never> {
    const key = String(idOrHandle);
    const hit = unknown.get(key);
    if (hit !== undefined) return hit;
    emitDiagnostic({
      code: 'GAMEABLE_UNKNOWN_ASSET',
      severity: 'error',
      phase: 'asset',
      source: '@gameable/assets',
      assetId: key,
      message: `A game file is missing from the manifest: ${key}`,
    });
    const rejected: Promise<never> = Promise.reject(
      new AssetError(key, `unknown asset "${key}"; add it to assets.json`),
    );
    rejected.catch(() => undefined);
    unknown.set(key, rejected);
    return rejected;
  }

  /**
   * Report a load failure while preserving the registry's existing rejection.
   *
   * @param id Asset id.
   * @param url Requested URL.
   * @param cause Loader failure.
   */
  function reportLoadFailure(id: string, url: string, cause: unknown): void {
    try {
      const failure = cause as {
        url?: unknown;
        status?: unknown;
        response?: { url?: unknown; status?: unknown };
      } | null;
      const status = failure?.status ?? failure?.response?.status;
      const failedUrl = failure?.response?.url ?? failure?.url;
      emitDiagnostic({
        code: cause instanceof AssetError && cause.code ? cause.code : 'GAMEABLE_ASSET_LOAD_FAILED',
        severity: 'error',
        phase: 'asset',
        source: '@gameable/assets',
        assetId: id,
        url: typeof failedUrl === 'string' && failedUrl ? failedUrl : url,
        ...(typeof status === 'number' ? { status } : {}),
        message: `A game file failed to load: ${id} (${typeof status === 'number' ? String(status) : cause instanceof Error ? cause.message : String(cause)})`,
      });
    } catch {
      // Metadata on a loader failure must never replace the original rejection.
    }
  }

  const registry: AssetRegistry = {
    manifest,
    ids,

    resolve(id) {
      return handles.get(id) ?? 0;
    },

    idOf(handle) {
      return handle >= 1 ? ids[handle - 1] : undefined;
    },

    entry(idOrHandle) {
      const handle = toHandle(idOrHandle);
      return handle === 0 ? undefined : entries[handle - 1];
    },

    url(idOrHandle) {
      const handle = toHandle(idOrHandle);
      return handle === 0 ? undefined : urls[handle - 1];
    },

    poster(idOrHandle) {
      const handle = toHandle(idOrHandle);
      return handle === 0 ? undefined : posters[handle - 1];
    },

    urlFor(idOrHandle, path) {
      const handle = toHandle(idOrHandle);
      return handle === 0 ? undefined : joinUrl(bases[handle - 1], path);
    },

    get(idOrHandle) {
      const handle = toHandle(idOrHandle);
      return handle === 0 ? undefined : cache.get(ids[handle - 1]);
    },

    load(idOrHandle) {
      const handle = toHandle(idOrHandle);
      if (handle === 0) return rejectUnknown(idOrHandle);
      const id = ids[handle - 1];
      const done = settled.get(id);
      if (done !== undefined) return done;
      const running = inFlight.get(id);
      if (running !== undefined) return running;

      const entry = entries[handle - 1];
      const loader = loaders.get(entry.type);
      if (loader === undefined) {
        const error = new AssetError(
          id,
          `no loader registered for type "${entry.type}"; call registry.registerLoader('${entry.type}', …) ` +
            'from the package that owns it',
        );
        reportLoadFailure(id, urls[handle - 1], error);
        return Promise.reject(error);
      }

      let attempts = 1;
      const fetchFile: typeof fetchGameFile = (url, init, fetchOptions) =>
        fetchGameFile(url, init, {
          ...fetchOptions,
          onRetry: (used) => {
            emitDiagnostic({
              code: 'GAMEABLE_ASSET_RETRYING',
              severity: 'info',
              phase: 'asset',
              source: '@gameable/assets',
              assetId: id,
              url: urls[handle - 1],
              attempts: used,
              message: `Retrying a game file after ${String(used)} tries: ${id}`,
            });
            fetchOptions?.onRetry?.(used);
          },
          onAttempts: (used) => {
            attempts = Math.max(attempts, used);
            fetchOptions?.onAttempts?.(used);
          },
        });
      const ctx: AssetLoaderContext = options.signal
        ? { manifest, registry, signal: options.signal, fetch: fetchFile }
        : { manifest, registry, fetch: fetchFile };

      const load = async (): Promise<unknown> => {
        if (!entry.sha256) return loader(urls[handle - 1], entry, ctx);
        const url = gameUrl(urls[handle - 1]);
        const imported =
          entry.type === 'splat' && entry.tags?.includes('world') ? importedSogUrl(url) : undefined;
        if (imported !== undefined) {
          const candidate = await readImportedSog(imported, entry.sha256, options.signal);
          if (candidate !== undefined && (await matchesDigest(candidate, entry.sha256))) {
            options.signal?.throwIfAborted();
            return loader(urls[handle - 1], entry, { ...ctx, bytes: candidate });
          }
        }
        const fetchImportedSog = options.fetchImportedSog;
        const response = await fetchFile(
          url,
          options.signal ? { signal: options.signal } : undefined,
          imported && fetchImportedSog
            ? { fetch: (_input, init) => fetchImportedSog(imported, init) }
            : undefined,
        );
        if (!response.ok)
          throw Object.assign(new Error(`Asset HTTP ${String(response.status)}`), {
            status: response.status,
          });
        const bytes = await response.arrayBuffer();
        if (!(await matchesDigest(bytes, entry.sha256))) {
          throw Object.assign(new AssetError(id, `GAMEABLE_ASSET_HASH_MISMATCH: ${id}`), {
            code: 'GAMEABLE_ASSET_HASH_MISMATCH',
          });
        }
        return loader(urls[handle - 1], entry, { ...ctx, bytes });
      };
      const timeoutMs = options.loadTimeoutMs ?? DEFAULT_ASSET_LOAD_TIMEOUT_MS;
      const withDeadline = (): Promise<unknown> => {
        if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) return load();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              Object.assign(
                new AssetError(
                  id,
                  `GAMEABLE_ASSET_LOAD_TIMEOUT: "${id}" (${entry.type}) did not finish loading within ` +
                    `${String(timeoutMs)} ms: ${urls[handle - 1]}`,
                ),
                { code: 'GAMEABLE_ASSET_LOAD_TIMEOUT' },
              ),
            );
          }, timeoutMs);
        });
        return Promise.race([load(), deadline]).finally(() => {
          clearTimeout(timer);
        });
      };
      const promise: Promise<unknown> = withDeadline()
        .then((value) => {
          if (attempts > 1)
            emitDiagnostic({
              code: 'GAMEABLE_ASSET_RETRIED',
              severity: 'info',
              phase: 'asset',
              source: '@gameable/assets',
              assetId: id,
              url: urls[handle - 1],
              attempts,
              message: `A game file loaded after ${String(attempts)} tries: ${id}`,
            });
          cache.set(id, value);
          inFlight.delete(id);
          // Hand the same resolved promise back on every later call: a cache
          // hit is then a map lookup, not a new promise per call.
          settled.set(id, promise);
          return value;
        })
        .catch((cause: unknown) => {
          inFlight.delete(id);
          if (isNetworkLoadError(cause)) {
            const error = Object.assign(
              new AssetError(
                id,
                `Lost the connection while loading "${id}" (tried ${String(attempts)} times). Check your internet, then reload the page.`,
                { cause },
              ),
              { code: 'GAMEABLE_ASSET_NETWORK' },
            );
            emitDiagnostic({
              code: error.code,
              severity: 'error',
              phase: 'asset',
              source: '@gameable/assets',
              assetId: id,
              url: urls[handle - 1],
              attempts,
              message: error.message,
            });
            throw error;
          }
          reportLoadFailure(id, urls[handle - 1], cause);
          if (cause instanceof AssetError) throw cause;
          throw new AssetError(id, `failed to load "${id}" (${entry.type})`, { cause });
        });
      inFlight.set(id, promise);
      return promise;
    },

    async preload(tag) {
      const wanted = entries.filter((e) => tag === undefined || (e.tags?.includes(tag) ?? false));
      const total = wanted.length;
      let loaded = 0;
      const failures: unknown[] = [];

      await Promise.all(
        wanted.map(async (entry) => {
          let ok = true;
          let error: unknown;
          try {
            await registry.load(entry.id);
          } catch (err) {
            ok = false;
            error = err;
            failures.push(err);
          }
          loaded += 1;
          const progress: AssetProgress = ok
            ? { id: entry.id, loaded, total, ok }
            : { id: entry.id, loaded, total, ok, error };
          for (const cb of progressListeners) cb(progress);
        }),
      );

      if (failures.length > 0) {
        throw new AggregateError(
          failures,
          `preload failed for ${String(failures.length)} of ${String(total)} assets`,
        );
      }
    },

    onProgress(cb) {
      progressListeners.add(cb);
      return () => {
        progressListeners.delete(cb);
      };
    },

    add(more) {
      const skipped: string[] = [];
      for (const entry of more.assets) {
        if ([entry.id, ...(entry.aliases ?? [])].some((name) => handles.has(name))) {
          skipped.push(entry.id);
          continue;
        }
        entries.push(entry);
        ids.push(entry.id);
        urls.push(resolveAssetUrl(more, entry));
        posters.push(entry.poster === undefined ? undefined : joinUrl(more.baseUrl, entry.poster));
        bases.push(more.baseUrl);
        handles.set(entry.id, entries.length);
        for (const alias of entry.aliases ?? []) {
          handles.set(alias, entries.length);
          unknown.delete(alias);
        }
        // A miss on this id was cached as a rejection; it is known now.
        unknown.delete(entry.id);
      }
      return skipped;
    },

    registerLoader(type, loader) {
      loaders.set(type, loader);
    },

    hasLoader(type) {
      return loaders.has(type);
    },

    dispose() {
      if (pageRegistry === registry) pageRegistry = undefined;
      cache.clear();
      inFlight.clear();
      settled.clear();
      unknown.clear();
      progressListeners.clear();
    },
  };

  pageRegistry = registry;
  return registry;
}

let pageRegistry: AssetRegistry | undefined;

/**
 * Resolve an id or alias using the most recently created live asset registry.
 *
 * @param id Manifest asset id.
 * @returns Its game-root-aware URL; throws when the registry or id is missing.
 * @example
 * ```ts
 * import { assetUrl } from 'gameable';
 * const response = await fetch(assetUrl('arena'));
 * console.log(response.ok);
 * ```
 */
export function assetUrl(id: string): string {
  const url = pageRegistry?.url(id);
  if (url === undefined) throw new Error(`Unknown asset "${id}"; initialise the engine first`);
  const resolved = gameUrl(url);
  if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(resolved)) return resolved;
  const root = gameRoot();
  return /^[a-z][a-z0-9+.-]*:/i.test(root) ? new URL(resolved, root).href : root + resolved;
}
