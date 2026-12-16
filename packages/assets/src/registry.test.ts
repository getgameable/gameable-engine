import { describe, expect, it, vi } from 'vitest';

import { parseManifest } from './manifest.js';
import type { AssetProgress } from './registry.js';
import { AssetError, createAssetRegistry } from './registry.js';

/**
 * A three-entry manifest used by most tests here.
 *
 * @returns The parsed manifest.
 */
function manifest() {
  return parseManifest({
    version: 1,
    baseUrl: '/assets/',
    assets: [
      { id: 'arena', type: 'splat', src: 'arena.spz', tags: ['world', 'big'] },
      { id: 'shot', type: 'audio', src: 'sfx/shot.ogg', tags: ['sfx'] },
      { id: 'rock', type: 'gltf', src: 'rock.glb', tags: ['world'] },
    ],
  });
}

describe('handles', () => {
  it('assigns stable 1-based handles in manifest order', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    expect(assets.resolve('arena')).toBe(1);
    expect(assets.resolve('shot')).toBe(2);
    expect(assets.resolve('rock')).toBe(3);
  });

  it('resolves an unknown id to 0', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    expect(assets.resolve('nope')).toBe(0);
    expect(assets.idOf(0)).toBeUndefined();
    expect(assets.idOf(99)).toBeUndefined();
  });

  it('round-trips id -> handle -> id', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    for (const id of assets.ids) expect(assets.idOf(assets.resolve(id))).toBe(id);
  });

  it('looks entries and urls up by id or handle', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    expect(assets.entry('shot')?.type).toBe('audio');
    expect(assets.entry(2)?.id).toBe('shot');
    expect(assets.url('shot')).toBe('/assets/sfx/shot.ogg');
    expect(assets.url(1)).toBe('/assets/arena.spz');
    expect(assets.url('nope')).toBeUndefined();
  });

  it("resolves a video's poster beside its clip, and none for the rest", () => {
    const assets = createAssetRegistry({
      manifest: parseManifest({
        version: 1,
        baseUrl: '/assets/',
        assets: [
          {
            id: 'kael-falls',
            type: 'video',
            src: 'cutscenes/kael-falls.mp4',
            poster: 'cutscenes/kael-falls.jpg',
          },
          { id: 'intro', type: 'video', src: 'cutscenes/intro.mp4' },
          { id: 'shot', type: 'audio', src: 'sfx/shot.ogg' },
        ],
      }),
    });
    expect(assets.url('kael-falls')).toBe('/assets/cutscenes/kael-falls.mp4');
    expect(assets.poster('kael-falls')).toBe('/assets/cutscenes/kael-falls.jpg');
    expect(assets.poster(2)).toBeUndefined();
    expect(assets.poster('shot')).toBeUndefined();
    expect(assets.poster('nope')).toBeUndefined();
  });

  it("resolves a path as an entry's src is, by the manifest it came from", () => {
    const assets = createAssetRegistry({
      manifest: parseManifest({
        version: 1,
        baseUrl: '/assets/',
        assets: [{ id: 'arena', type: 'splat', src: 'places/arena.spz' }],
      }),
    });
    assets.add(
      parseManifest({
        version: 1,
        baseUrl: 'https://cdn.example/more/',
        assets: [{ id: 'yard', type: 'splat', src: 'yard.spz' }],
      }),
    );
    expect(assets.urlFor('arena', 'places/arena.light.bin')).toBe('/assets/places/arena.light.bin');
    expect(assets.urlFor('yard', 'yard.light.bin')).toBe('https://cdn.example/more/yard.light.bin');
    expect(assets.urlFor('nope', 'x')).toBeUndefined();
  });

  it('gives the same entry object for an id, its handle and the manifest', () => {
    const parsed = manifest();
    const assets = createAssetRegistry({ manifest: parsed });

    // The handle indexes the manifest array directly, so there is exactly one
    // entry object per asset and no copy anywhere.
    expect(assets.entry(2)).toBe(assets.entry('shot'));
    expect(assets.entry(2)).toBe(parsed.assets[1]);
    expect(assets.entry('shot')).toBe(assets.entry('shot'));
  });

  it('returns a stable, precomputed url string per handle', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    const first = assets.url(2);
    expect(assets.url(2)).toBe(first);
    expect(assets.url('shot')).toBe(first);
  });

  it('rejects an out-of-range handle rather than an entry from nowhere', () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    expect(assets.entry(0)).toBeUndefined();
    expect(assets.entry(4)).toBeUndefined();
    expect(assets.url(4)).toBeUndefined();
    expect(assets.get(4)).toBeUndefined();
  });
});

describe('add', () => {
  it('takes another manifest’s entries while it runs, each with the next handle', async () => {
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: (url) => Promise.resolve(url) },
    });
    // A miss before the entries arrive...
    await expect(assets.load('attic.trunk.mesh')).rejects.toThrow(/unknown asset/);
    const skipped = assets.add(
      parseManifest({
        version: 1,
        baseUrl: 'https://example.com/worlds/attic/',
        assets: [
          { id: 'attic.trunk.mesh', type: 'gltf', src: 'things/trunk/thing.glb', tags: ['world'] },
          { id: 'rock', type: 'gltf', src: 'another-rock.glb' },
        ],
      }),
    );
    // ...and the id is known afterwards, at its own manifest's address.
    expect(skipped).toEqual(['rock']);
    expect(assets.resolve('arena')).toBe(1);
    expect(assets.resolve('attic.trunk.mesh')).toBe(4);
    expect(assets.idOf(4)).toBe('attic.trunk.mesh');
    expect(assets.url('attic.trunk.mesh')).toBe(
      'https://example.com/worlds/attic/things/trunk/thing.glb',
    );
    expect(assets.url('rock')).toBe('/assets/rock.glb');
    await expect(assets.load('attic.trunk.mesh')).resolves.toBe(
      'https://example.com/worlds/attic/things/trunk/thing.glb',
    );
    // Adding the same world twice changes nothing.
    expect(
      assets.add(
        parseManifest({
          version: 1,
          baseUrl: '/elsewhere/',
          assets: [{ id: 'attic.trunk.mesh', type: 'gltf', src: 'x.glb' }],
        }),
      ),
    ).toEqual(['attic.trunk.mesh']);
    expect(assets.ids).toHaveLength(4);
  });

  it('preloads added entries by tag', async () => {
    const loaded: string[] = [];
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: {
        gltf: (url) => {
          loaded.push(url);
          return Promise.resolve(url);
        },
      },
    });
    assets.add(
      parseManifest({
        version: 1,
        baseUrl: '/worlds/attic/',
        assets: [{ id: 'attic.stool.mesh', type: 'gltf', src: 'stool.glb', tags: ['world.attic'] }],
      }),
    );
    await assets.preload('world.attic');
    expect(loaded).toEqual(['/worlds/attic/stool.glb']);
  });
});

describe('load: memoisation', () => {
  it('hands back one promise per loaded id instead of a fresh one per call', async () => {
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: async () => Promise.resolve({ ok: true }) },
    });

    const loading = assets.load('rock');
    // While it is in flight, every caller shares the in-flight promise.
    expect(assets.load('rock')).toBe(loading);
    await loading;

    // Once it has resolved, they share the resolved one — including through
    // the handle, which normalises to the same id.
    const hit = assets.load('rock');
    expect(assets.load('rock')).toBe(hit);
    expect(assets.load(3)).toBe(hit);
  });

  it('shares one rejection per unknown id and still retries a failed load', async () => {
    let calls = 0;
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: {
        gltf: async () => {
          calls += 1;
          return calls === 1 ? Promise.reject(new Error('boom')) : Promise.resolve({ ok: true });
        },
      },
    });

    const first = assets.load('nope');
    expect(assets.load('nope')).toBe(first);
    await expect(first).rejects.toBeInstanceOf(AssetError);
    // A different unknown name gets its own error.
    await expect(assets.load('also-nope')).rejects.toThrow(/also-nope/);

    // A load that fails is not memoised: the next call really retries.
    await expect(assets.load('rock')).rejects.toThrow(/failed to load/);
    await expect(assets.load('rock')).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);
  });
});

describe('load', () => {
  it('calls the loader with the resolved url and caches the result', async () => {
    const loader = vi.fn(async (url: string) => Promise.resolve({ url }));
    const assets = createAssetRegistry({ manifest: manifest(), loaders: { gltf: loader } });

    const first = await assets.load('rock');
    const second = await assets.load('rock');

    expect(first).toEqual({ url: '/assets/rock.glb' });
    expect(second).toBe(first);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(assets.get('rock')).toBe(first);
    expect(assets.get(3)).toBe(first);
  });

  it('de-duplicates concurrent loads', async () => {
    let resolveIt: ((v: string) => void) | undefined;
    const loader = vi.fn(
      async () =>
        new Promise<string>((res) => {
          resolveIt = res;
        }),
    );
    const assets = createAssetRegistry({ manifest: manifest(), loaders: { gltf: loader } });

    const a = assets.load('rock');
    const b = assets.load('rock');
    expect(loader).toHaveBeenCalledTimes(1);
    resolveIt!('ok');
    expect(await a).toBe('ok');
    expect(await b).toBe('ok');
  });

  it('rejects unknown ids', async () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    await expect(assets.load('nope')).rejects.toBeInstanceOf(AssetError);
    await expect(assets.load('nope')).rejects.toThrow(/add it to assets.json/);
  });

  it('rejects types with no registered loader, naming registerLoader', async () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    await expect(assets.load('arena')).rejects.toThrow(/registerLoader\('splat'/);
  });

  it('wraps loader failures and stays retryable', async () => {
    const loader = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('ok');
    const assets = createAssetRegistry({ manifest: manifest(), loaders: { gltf: loader } });

    await expect(assets.load('rock')).rejects.toBeInstanceOf(AssetError);
    expect(await assets.load('rock')).toBe('ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('is unset after dispose', async () => {
    const loader = vi.fn(async () => Promise.resolve('ok'));
    const assets = createAssetRegistry({ manifest: manifest(), loaders: { gltf: loader } });
    await assets.load('rock');
    assets.dispose();
    expect(assets.get('rock')).toBeUndefined();
    await assets.load('rock');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('passes the abort signal through to the loader', async () => {
    const controller = new AbortController();
    const loader = vi.fn(async (_url: string, _entry: unknown, ctx: { signal?: AbortSignal }) =>
      Promise.resolve(ctx.signal),
    );
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: loader },
      signal: controller.signal,
    });
    expect(await assets.load('rock')).toBe(controller.signal);
  });

  it('rejects and reports a load that never settles once the deadline passes', async () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    const diagnostics: { code: string; severity: string; assetId?: string; url?: string }[] = [];
    target.addEventListener('gameable:diagnostic', (event) => {
      diagnostics.push((event as CustomEvent<(typeof diagnostics)[number]>).detail);
    });
    vi.stubGlobal('dispatchEvent', target.dispatchEvent.bind(target));
    try {
      const loader = vi.fn(async () => new Promise<never>(() => undefined));
      const assets = createAssetRegistry({
        manifest: manifest(),
        loaders: { gltf: loader },
        loadTimeoutMs: 1000,
      });
      const pending = assets.load('rock');
      const outcome = pending.then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(1001);
      const error = await outcome;
      expect(error).toBeInstanceOf(AssetError);
      expect((error as AssetError).code).toBe('GAMEABLE_ASSET_LOAD_TIMEOUT');
      expect((error as AssetError).assetId).toBe('rock');
      expect((error as Error).message).toContain('/assets/rock.glb');
      const errors = diagnostics.filter((d) => d.severity === 'error');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        code: 'GAMEABLE_ASSET_LOAD_TIMEOUT',
        assetId: 'rock',
        url: '/assets/rock.glb',
      });
      // The stuck attempt is cleared, so a later call tries again.
      void assets.load('rock').catch(() => undefined);
      expect(loader).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe('registerLoader', () => {
  it('lets a package add its own type later', async () => {
    const assets = createAssetRegistry({ manifest: manifest() });
    expect(assets.hasLoader('splat')).toBe(false);
    assets.registerLoader('splat', async (url) => Promise.resolve(`splat:${url}`));
    expect(assets.hasLoader('splat')).toBe(true);
    expect(await assets.load('arena')).toBe('splat:/assets/arena.spz');
  });
});

describe('preload', () => {
  it('loads everything and reports progress', async () => {
    const loader = async (url: string) => Promise.resolve(url);
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: loader, audio: loader, splat: loader },
    });
    const seen: AssetProgress[] = [];
    assets.onProgress((p) => seen.push(p));

    await assets.preload();

    expect(seen).toHaveLength(3);
    expect(seen.at(-1)).toMatchObject({ loaded: 3, total: 3, ok: true });
    expect(assets.get('arena')).toBe('/assets/arena.spz');
  });

  it('filters by tag', async () => {
    const loader = vi.fn(async (url: string) => Promise.resolve(url));
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: loader, audio: loader, splat: loader },
    });
    await assets.preload('world');
    expect(loader).toHaveBeenCalledTimes(2);
    expect(assets.get('shot')).toBeUndefined();
  });

  it('aggregates failures and still reports every entry', async () => {
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: {
        gltf: async () => Promise.reject(new Error('bad glb')),
        audio: async (url) => Promise.resolve(url),
        splat: async (url) => Promise.resolve(url),
      },
    });
    const seen: AssetProgress[] = [];
    assets.onProgress((p) => seen.push(p));

    await expect(assets.preload()).rejects.toBeInstanceOf(AggregateError);
    expect(seen).toHaveLength(3);
    expect(seen.filter((p) => !p.ok)).toHaveLength(1);
  });

  it('stops reporting after unsubscribe', async () => {
    const assets = createAssetRegistry({
      manifest: manifest(),
      loaders: { gltf: async (url) => Promise.resolve(url) },
    });
    const cb = vi.fn();
    const off = assets.onProgress(cb);
    off();
    await assets.preload('big').catch(() => undefined);
    await assets.preload().catch(() => undefined);
    expect(cb).not.toHaveBeenCalled();
  });
});

it('rejects a hash mismatch as an AssetError with GAMEABLE_ASSET_HASH_MISMATCH before invoking the loader', async () => {
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('changed'));
  const loader = vi.fn(() => Promise.resolve(undefined));
  try {
    const registry = createAssetRegistry({
      manifest: parseManifest({
        version: 1,
        assets: [
          { id: 'shot', type: 'audio', src: 'https://assets.test/a.ogg', sha256: '0'.repeat(64) },
        ],
      }),
      loaders: { audio: loader },
    });
    const error = await registry.load('shot').catch((error: unknown) => error);
    expect(error).toBeInstanceOf(AssetError);
    expect(error).toMatchObject({ assetId: 'shot', code: 'GAMEABLE_ASSET_HASH_MISMATCH' });
    expect(loader).not.toHaveBeenCalled();
  } finally {
    get.mockRestore();
  }
});

it('passes the verified bytes to a loader and caches the result', async () => {
  const bytes = new TextEncoder().encode('sound');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes));
  const { createAudioLoader } = await import('./loaders');
  try {
    const registry = createAssetRegistry({
      manifest: parseManifest({
        version: 1,
        assets: [{ id: 'shot', type: 'audio', src: 'https://assets.test/a.ogg', sha256: hash }],
      }),
      loaders: { audio: createAudioLoader() },
    });
    expect(new Uint8Array((await registry.load('shot')) as ArrayBuffer)).toEqual(bytes);
    await registry.load('shot');
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    get.mockRestore();
  }
});

describe('local imported SOG handoff', () => {
  const origin = 'https://sandbox.test';
  const archive = '/game/worlds/imported-room/place/place.sog';

  it.each([
    { state: 'verified file', src: archive, candidate: 'abc', local: true },
    { state: 'corrupt file', src: archive, candidate: 'other', local: false },
    { state: 'corrupt file and network', src: archive, candidate: 'other', local: false },
    { state: 'expired file', src: archive, candidate: 'abc', local: false },
    { state: 'no local copy', src: archive, candidate: null, local: false },
    { state: 'truncated file', src: archive, candidate: 'abc', local: false },
    { state: 'body exceeds declared size', src: archive, candidate: 'abc', local: false },
    { state: 'declared size exceeds limit', src: archive, candidate: 'abc', local: false },
    { state: 'missing size', src: archive, candidate: 'abc', local: false },
    { state: 'stalled cache', src: archive, candidate: null, local: false },
    {
      state: 'remote world',
      src: `https://other.test${archive}`,
      candidate: 'abc',
      local: false,
    },
  ])('loads a $state through its permitted source', async ({ state, src, candidate, local }) => {
    // Pin the bytes, independently of the candidate's cache metadata.
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    const importedAt = state === 'expired file' ? Date.now() - 30 * 60 * 1000 - 1 : Date.now();
    const match = vi.fn(() => {
      if (state === 'stalled cache') return new Promise<Response>(() => undefined);
      if (candidate === null) return Promise.resolve(undefined);
      const headers = new Headers({ 'x-gameable-imported-at': String(importedAt) });
      const sizeOverrides: Partial<Record<string, number>> = {
        'truncated file': 4,
        'body exceeds declared size': 2,
        'declared size exceeds limit': 128 * 1024 * 1024 + 1,
      };
      if (state !== 'missing size') {
        headers.set('content-length', String(sizeOverrides[state] ?? candidate.length));
      }
      return Promise.resolve(new Response(candidate, { headers }));
    });
    const normalNetwork = vi.fn(() => Promise.resolve(new Response('abc')));
    const importedNetwork = vi.fn(() =>
      Promise.resolve(new Response(state === 'corrupt file and network' ? 'other' : 'abc')),
    );
    vi.stubGlobal('location', new URL(origin + '/game/'));
    vi.stubGlobal('caches', { match });
    vi.stubGlobal('fetch', normalNetwork);
    try {
      const registry = createAssetRegistry({
        manifest: parseManifest({
          version: 1,
          assets: [{ id: 'room', type: 'splat', src, tags: ['world'], sha256: expected }],
        }),
        loaders: {
          splat: (_url, _entry, ctx) => Promise.resolve(new TextDecoder().decode(ctx.bytes)),
        },
        fetchImportedSog: importedNetwork,
      });
      if (state === 'corrupt file and network') {
        await expect(registry.load('room')).rejects.toMatchObject({
          code: 'GAMEABLE_ASSET_HASH_MISMATCH',
        });
      } else {
        await expect(registry.load('room')).resolves.toBe('abc');
      }
      if (state === 'remote world') {
        expect(match).not.toHaveBeenCalled();
        expect(importedNetwork).not.toHaveBeenCalled();
        expect(normalNetwork).toHaveBeenCalledTimes(1);
      } else {
        expect(match).toHaveBeenCalledExactlyOnceWith(
          origin + '/__gameable-imported-sog/v1/' + expected,
          { cacheName: 'gameable-imported-sog-v1' },
        );
        expect(importedNetwork).toHaveBeenCalledTimes(local ? 0 : 1);
        expect(normalNetwork).not.toHaveBeenCalled();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
