import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  findEntry,
  joinUrl,
  loadManifest,
  ManifestError,
  parseManifest,
  resolveAssetUrl,
} from './manifest.js';

/**
 * A minimal valid manifest document.
 *
 * @returns A fresh JSON object, safe to mutate in a test.
 */
function doc(): Record<string, unknown> {
  return {
    version: 1,
    baseUrl: '/assets/',
    assets: [
      { id: 'arena', type: 'splat', src: 'arena.spz', tags: ['world'] },
      { id: 'shot', type: 'audio', src: 'sfx/shot.ogg', tags: ['sfx'] },
    ],
  };
}

describe('parseManifest', () => {
  it('accepts the schema example verbatim', () => {
    const manifest = parseManifest({
      version: 1,
      baseUrl: '/assets/',
      assets: [
        {
          id: 'arena',
          type: 'splat',
          src: 'arena.spz',
          tags: ['world'],
          collider: { shape: 'mesh', src: 'arena.collider.glb', layer: 'static' },
        },
        { id: 'shot', type: 'audio', src: 'sfx/shot.ogg', tags: ['sfx'] },
        {
          id: 'npc-myra',
          type: 'character',
          src: 'characters/myra/scene.json',
          rig: {
            backend: 'gnm',
            pack: 'characters/myra/gnm_head.aosrig',
            vertexCount: 17821,
            expressionSpace: { kind: 'gnm', dim: 387 },
          },
        },
      ],
    });
    expect(manifest.assets).toHaveLength(3);
    expect(manifest.assets[2].rig!.backend).toBe('gnm');
    expect(manifest.version).toBe(1);
  });

  it('accepts a video entry (a cutscene) with its poster', () => {
    const manifest = parseManifest({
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
      ],
    });
    expect(manifest.assets[0].poster).toBe('cutscenes/kael-falls.jpg');
    expect(manifest.assets[1].poster).toBeUndefined();
    expect(resolveAssetUrl(manifest, 'kael-falls')).toBe('/assets/cutscenes/kael-falls.mp4');
  });

  it("accepts a splat entry's baked lighting", () => {
    const manifest = parseManifest({
      version: 1,
      assets: [{ id: 'arena', type: 'splat', src: 'arena.spz', bakedLighting: 'arena.light.bin' }],
    });
    expect(manifest.assets[0].bakedLighting).toBe('arena.light.bin');
  });

  it("accepts a splat entry's shadow sources", () => {
    const manifest = parseManifest({
      version: 1,
      assets: [
        { id: 'arena', type: 'splat', src: 'arena.spz', shadowSources: 'arena.shadows.json' },
      ],
    });
    expect(manifest.assets[0].shadowSources).toBe('arena.shadows.json');
  });

  it("accepts a splat entry's light probe grid", () => {
    const manifest = parseManifest({
      version: 1,
      assets: [{ id: 'arena', type: 'splat', src: 'arena.spz', lightProbes: 'arena.probes.json' }],
    });
    expect(manifest.assets[0].lightProbes).toBe('arena.probes.json');
  });

  it('defaults baseUrl to the empty string and honours the option fallback', () => {
    expect(parseManifest({ version: 1, assets: [] }).baseUrl).toBe('');
    expect(parseManifest({ version: 1, assets: [] }, { baseUrl: '/x/' }).baseUrl).toBe('/x/');
  });

  it('prefers the declared baseUrl over the fallback', () => {
    expect(parseManifest(doc(), { baseUrl: '/ignored/' }).baseUrl).toBe('/assets/');
  });

  it('freezes the result', () => {
    const manifest = parseManifest(doc());
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.assets)).toBe(true);
    expect(Object.isFrozen(manifest.assets[0])).toBe(true);
  });

  it.each([
    [null, '$'],
    [[], '$'],
    ['nope', '$'],
    [{ version: 2, assets: [] }, '$.version'],
    [{ assets: [] }, '$.version'],
    [{ version: 1 }, '$.assets'],
    [{ version: 1, assets: {} }, '$.assets'],
    [{ version: 1, assets: [], extra: 1 }, '$.extra'],
    [{ version: 1, baseUrl: 3, assets: [] }, '$.baseUrl'],
  ])('rejects %j at %s', (json, path) => {
    expect(() => parseManifest(json)).toThrow(ManifestError);
    try {
      parseManifest(json);
    } catch (err) {
      expect((err as ManifestError).path).toBe(path);
    }
  });

  it.each([
    [{ id: 'Arena', type: 'splat', src: 'a.spz' }, 'assets[0].id'],
    [{ id: 'a b', type: 'splat', src: 'a.spz' }, 'assets[0].id'],
    [{ id: 'a', type: 'model', src: 'a.spz' }, 'assets[0].type'],
    [{ id: 'a', type: 'splat' }, 'assets[0].src'],
    [{ id: 'a', type: 'splat', src: '' }, 'assets[0].src'],
    [{ id: 'a', type: 'splat', src: 'a.spz', nope: 1 }, 'assets[0].nope'],
    [{ id: 'a', type: 'character', src: 'a.json' }, 'assets[0].rig'],
    [{ id: 'a', type: 'audio', src: 'a.ogg', rig: { backend: 'orl' } }, 'assets[0].rig'],
    [{ id: 'a', type: 'video', src: 'a.mp4', rig: { backend: 'orl' } }, 'assets[0].rig'],
    [{ id: 'a', type: 'audio', src: 'a.ogg', poster: 'a.jpg' }, 'assets[0].poster'],
    [{ id: 'a', type: 'video', src: 'a.mp4', poster: '' }, 'assets[0].poster'],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', bakedLighting: 'a.light.bin' },
      'assets[0].bakedLighting',
    ],
    [{ id: 'a', type: 'splat', src: 'a.spz', bakedLighting: '' }, 'assets[0].bakedLighting'],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', shadowSources: 'a.shadows.json' },
      'assets[0].shadowSources',
    ],
    [{ id: 'a', type: 'splat', src: 'a.spz', shadowSources: '' }, 'assets[0].shadowSources'],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', lightProbes: 'a.probes.json' },
      'assets[0].lightProbes',
    ],
    [{ id: 'a', type: 'splat', src: 'a.spz', lightProbes: '' }, 'assets[0].lightProbes'],
    [{ id: 'a', type: 'splat', src: 'a.spz', tags: ['x', 'x'] }, 'assets[0].tags[1]'],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', collider: { shape: 'box' } },
      'assets[0].collider.halfExtents',
    ],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', collider: { shape: 'sphere' } },
      'assets[0].collider.radius',
    ],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', collider: { shape: 'capsule', radius: 1 } },
      'assets[0].collider.height',
    ],
    [
      { id: 'a', type: 'gltf', src: 'a.glb', collider: { shape: 'sphere', radius: 0 } },
      'assets[0].collider.radius',
    ],
    [{ id: 'a', type: 'character', src: 'a.json', rig: { backend: 'gnm' } }, 'assets[0].rig.pack'],
    [
      { id: 'a', type: 'character', src: 'a.json', rig: { backend: 'zzz' } },
      'assets[0].rig.backend',
    ],
    [
      {
        id: 'a',
        type: 'character',
        src: 'a.json',
        rig: { backend: 'orl', expressionSpace: { kind: 'arkit52', dim: 0 } },
      },
      'assets[0].rig.expressionSpace.dim',
    ],
  ])('rejects entry %j at %s', (entry, path) => {
    try {
      parseManifest({ version: 1, assets: [entry] });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ManifestError);
      expect((err as ManifestError).path).toBe(path);
    }
  });

  it('accepts a skinned character with no pack', () => {
    const manifest = parseManifest({
      version: 1,
      assets: [
        { id: 'char.hero', type: 'character', src: 'aosrig_v0.glb', rig: { backend: 'skinned' } },
      ],
    });
    expect(manifest.assets[0].rig!.backend).toBe('skinned');
    expect(manifest.assets[0].rig!.pack).toBeUndefined();
  });

  it('still requires a pack for the gnm backend', () => {
    expect(() =>
      parseManifest({
        version: 1,
        assets: [{ id: 'a', type: 'character', src: 'a.json', rig: { backend: 'gnm' } }],
      }),
    ).toThrow(/is required when backend is "gnm"/);
  });

  it("takes a character's look (the studio's shapes, the two blends) and refuses the lab's trained shape or an unknown name", () => {
    const entry = (look: unknown) => ({
      version: 1,
      assets: [
        {
          id: 'a',
          type: 'character',
          src: 'a/character.json',
          rig: { backend: 'aosrig-splat', look },
        },
      ],
    });
    expect(
      parseManifest(entry({ pointShape: 'studio', blend: 'stored' })).assets[0].rig!.look,
    ).toEqual({ pointShape: 'studio', blend: 'stored' });
    expect(parseManifest(entry({ blend: 'linear' })).assets[0].rig!.look).toEqual({
      blend: 'linear',
    });
    expect(parseManifest(entry({ pointShape: 'size-aware' })).assets[0].rig!.look).toEqual({
      pointShape: 'size-aware',
    });
    expect(() => parseManifest(entry({ pointShape: 'trained' }))).toThrow(
      /engine, studio, full-opacity, size-aware/,
    );
    expect(() => parseManifest(entry({ blend: 'srgb' }))).toThrow(/stored, linear/);
    expect(() => parseManifest(entry({ shape: 'studio' }))).toThrow(/unknown property/);
    expect(() => parseManifest(entry('studio'))).toThrow(/must be an object/);
  });

  it('names every backend when one is unknown', () => {
    expect(() =>
      parseManifest({
        version: 1,
        assets: [{ id: 'a', type: 'character', src: 'a.json', rig: { backend: 'zzz' } }],
      }),
    ).toThrow(/orl, gnm, skinned/);
  });

  it('rejects duplicate ids', () => {
    const json = {
      version: 1,
      assets: [
        { id: 'a', type: 'gltf', src: 'a.glb' },
        { id: 'a', type: 'gltf', src: 'b.glb' },
      ],
    };
    expect(() => parseManifest(json)).toThrow(/duplicate id "a"/);
  });

  it('accepts a box collider with half extents and an offset', () => {
    const manifest = parseManifest({
      version: 1,
      assets: [
        {
          id: 'crate',
          type: 'gltf',
          src: 'crate.glb',
          collider: { shape: 'box', halfExtents: [1, 2, 3], offset: [0, 1, 0], layer: 'dynamic' },
        },
      ],
    });
    expect(manifest.assets[0].collider!.halfExtents).toEqual([1, 2, 3]);
    expect(manifest.assets[0].collider!.layer).toBe('dynamic');
  });

  it('accepts expression-space segments', () => {
    const manifest = parseManifest({
      version: 1,
      assets: [
        {
          id: 'myra',
          type: 'character',
          src: 'myra/scene.json',
          rig: {
            backend: 'orl',
            controlNames: ['jaw', 'brow'],
            vertexCount: 10,
            expressionSpace: {
              kind: 'gnm68',
              dim: 68,
              segments: [{ name: 'left_eye', offset: 0, length: 34 }],
            },
          },
        },
      ],
    });
    expect(manifest.assets[0].rig!.expressionSpace!.segments![0].name).toBe('left_eye');
  });
});

describe('findEntry', () => {
  it('finds by id and returns undefined otherwise', () => {
    const manifest = parseManifest(doc());
    expect(findEntry(manifest, 'shot')?.src).toBe('sfx/shot.ogg');
    expect(findEntry(manifest, 'missing')).toBeUndefined();
  });
});

describe('joinUrl', () => {
  it.each([
    ['', 'a.glb', 'a.glb'],
    ['/assets/', 'a.glb', '/assets/a.glb'],
    ['/assets', 'a.glb', '/assets/a.glb'],
    ['/assets/', 'sfx/a.ogg', '/assets/sfx/a.ogg'],
    ['/assets/', '/root.glb', '/root.glb'],
    ['/assets/', 'https://cdn.example/a.glb', 'https://cdn.example/a.glb'],
    [
      '/assets/',
      'data:application/octet-stream;base64,AA==',
      'data:application/octet-stream;base64,AA==',
    ],
    ['/assets/', '//cdn.example/a.glb', '//cdn.example/a.glb'],
    ['https://cdn.example/a/b/', 'c.glb', 'https://cdn.example/a/b/c.glb'],
    ['https://cdn.example/a/b', 'c.glb', 'https://cdn.example/a/b/c.glb'],
    ['https://cdn.example/a/b/', '../c.glb', 'https://cdn.example/a/c.glb'],
    ['https://cdn.example/a/b/', '/c.glb', '/c.glb'],
  ])('joins %s + %s', (base, src, expected) => {
    expect(joinUrl(base, src)).toBe(expected);
  });
});

describe('resolveAssetUrl', () => {
  it('resolves by entry and by id', () => {
    const manifest = parseManifest(doc());
    expect(resolveAssetUrl(manifest, 'arena')).toBe('/assets/arena.spz');
    expect(resolveAssetUrl(manifest, manifest.assets[1])).toBe('/assets/sfx/shot.ogg');
  });

  it('throws for an unknown id', () => {
    expect(() => resolveAssetUrl(parseManifest(doc()), 'nope')).toThrow(ManifestError);
  });
});

describe('browser manifest URLs', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    'https://cdn.test/games/g/1.0.0/site/index.html',
    'https://sandbox.test/game/',
    'https://cdn.test/play/abc123/index.html',
  ])('resolves the site root against the document at %s', (baseURI) => {
    vi.stubGlobal('document', { baseURI });
    const src = 'characters/a/character.json';
    const manifest = parseManifest({
      version: 1,
      baseUrl: '/',
      assets: [{ id: 'a', type: 'character', src, rig: { backend: 'orl' } }],
    });
    expect(resolveAssetUrl(manifest, 'a')).toBe(new URL(src, baseURI).href);
  });

  it.each([
    ['https://assets.test/models/', 'https://assets.test/models/characters/a/character.json'],
    ['/other/', 'https://cdn.test/games/g/1.0.0/site/other/characters/a/character.json'],
    ['./x/', 'https://cdn.test/games/g/1.0.0/site/x/characters/a/character.json'],
    ['./', 'https://cdn.test/games/g/1.0.0/site/characters/a/character.json'],
    [undefined, 'https://cdn.test/games/g/1.0.0/site/characters/a/character.json'],
  ])('preserves browser resolution for baseUrl %s', (baseUrl, expected) => {
    const baseURI = 'https://cdn.test/games/g/1.0.0/site/index.html';
    vi.stubGlobal('document', { baseURI });
    const manifest = parseManifest({
      version: 1,
      baseUrl,
      assets: [
        {
          id: 'a',
          type: 'character',
          src: 'characters/a/character.json',
          rig: { backend: 'orl' },
        },
      ],
    });
    expect(new URL(resolveAssetUrl(manifest, 'a'), baseURI).href).toBe(expected);
  });

  it('resolves game-root sources and preserves absolute sources', () => {
    vi.stubGlobal('document', { baseURI: 'https://cdn.test/games/g/site/index.html' });
    expect(joinUrl('/', '/shared/a.glb')).toBe('https://cdn.test/games/g/site/shared/a.glb');
    expect(joinUrl('/', 'https://assets.test/a.glb')).toBe('https://assets.test/a.glb');
    expect(joinUrl('/', '//assets.test/a.glb')).toBe('//assets.test/a.glb');
  });

  it('keeps Node root-relative resolution unchanged', () => {
    vi.stubGlobal('document', undefined);
    expect(joinUrl('/', 'characters/a/character.json')).toBe('/characters/a/character.json');
  });

  it('uses the document directory when an omitted baseUrl defaults to /', async () => {
    vi.stubGlobal('document', { baseURI: 'https://cdn.test/games/g/1.0.0/site/index.html' });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ version: 1, assets: [{ id: 'a', type: 'gltf', src: 'a.glb' }] }),
        ),
      );
    const manifest = await loadManifest('/assets.json', { fetch });
    expect(manifest.baseUrl).toBe('https://cdn.test/games/g/1.0.0/site/');
    expect(resolveAssetUrl(manifest, 'a')).toBe('https://cdn.test/games/g/1.0.0/site/a.glb');
  });
});

describe('loadManifest', () => {
  it('defaults baseUrl to the manifest directory', async () => {
    const fakeFetch = (() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ version: 1, assets: [{ id: 'a', type: 'gltf', src: 'a.glb' }] }),
          {
            status: 200,
          },
        ),
      )) as unknown as typeof globalThis.fetch;

    const manifest = await loadManifest('/content/pack/assets.json?v=2', { fetch: fakeFetch });
    expect(manifest.baseUrl).toBe('/content/pack/');
    expect(resolveAssetUrl(manifest, 'a')).toBe('/content/pack/a.glb');
  });

  it('reports a failed fetch', async () => {
    const fakeFetch = (() =>
      Promise.resolve(new Response('nope', { status: 404 }))) as unknown as typeof globalThis.fetch;
    await expect(loadManifest('/missing.json', { fetch: fakeFetch })).rejects.toThrow(/404/);
  });
});

describe('findEntry: per-manifest memo', () => {
  it('indexes a manifest once and keeps the index keyed on its identity', () => {
    const json = {
      version: 1,
      assets: [
        { id: 'a', type: 'audio', src: 'a.ogg' },
        { id: 'b', type: 'audio', src: 'b.ogg' },
      ],
    };
    const first = parseManifest(json);
    const second = parseManifest(json);

    // Two parses of the same JSON are two manifests, each with its own entries
    // and its own index; nothing is shared between them by accident.
    expect(findEntry(first, 'b')).toBe(first.assets[1]);
    expect(findEntry(second, 'b')).toBe(second.assets[1]);
    expect(findEntry(first, 'b')).not.toBe(findEntry(second, 'b'));

    // The memo is exact because `parseManifest` freezes what it returns: the
    // entry list behind an index can never change.
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.assets)).toBe(true);
    expect(findEntry(first, 'missing')).toBeUndefined();
    expect(findEntry(first, 'a')).toBe(findEntry(first, 'a'));
  });
});

describe('rig.motion: how one character moves', () => {
  const entry = (motion: unknown): unknown => ({
    version: 1,
    assets: [
      {
        id: 'char.hero',
        type: 'character',
        src: 'hero/character.json',
        rig: { backend: 'aosrig-splat', motion },
      },
    ],
  });

  it('takes false (this character by the clips, as before) or the path of its own set', () => {
    expect(parseManifest(entry(false)).assets[0].rig?.motion).toBe(false);
    expect(parseManifest(entry('motion.bin')).assets[0].rig?.motion).toBe('motion.bin');
    expect(parseManifest(entry(undefined)).assets[0].rig?.motion).toBeUndefined();
  });

  it('refuses true (the system is on by default: there is nothing to turn on) and other kinds', () => {
    expect(() => parseManifest(entry(true))).toThrow(/rig\.motion/);
    expect(() => parseManifest(entry(3))).toThrow(/rig\.motion/);
  });
});

describe("rig.height: a character's real height", () => {
  const entry = (height: unknown): unknown => ({
    version: 1,
    assets: [
      {
        id: 'char.max',
        type: 'character',
        src: 'max/character.json',
        rig: { backend: 'aosrig-splat', ...(height === undefined ? {} : { height }) },
      },
    ],
  });

  it('takes metres, and nothing when absent', () => {
    expect(parseManifest(entry(1.88)).assets[0].rig?.height).toBe(1.88);
    expect(parseManifest(entry(undefined)).assets[0].rig?.height).toBeUndefined();
  });

  it('refuses a height that is not metres of a person (a string, zero, centimetres)', () => {
    expect(() => parseManifest(entry('1.88'))).toThrow(/rig\.height/);
    expect(() => parseManifest(entry(0))).toThrow(/rig\.height/);
    expect(() => parseManifest(entry(188))).toThrow(/rig\.height/);
  });
});
