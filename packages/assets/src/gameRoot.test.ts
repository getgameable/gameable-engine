import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { gameRoot, gameUrl, setGameRoot, SITE_ROOTS } from './manifest.js';
import { joinUrl, loadManifest } from './manifest.js';

const page = 'https://cdn.example/games/g1/0.0.9/site/index.html';
const root = 'https://cdn.example/games/g1/0.0.9/site/';

beforeEach(() => {
  setGameRoot(null);
  vi.stubGlobal('document', { baseURI: page });
  vi.stubGlobal('location', { href: 'https://other.example/ignored/index.html' });
});
afterEach(() => {
  setGameRoot(null);
  vi.unstubAllGlobals();
});

describe('game root', () => {
  it('uses the document directory ahead of location', () => {
    expect(gameRoot()).toBe(root);
  });
  it('preserves origin-root file resolution', () => {
    vi.stubGlobal('document', { baseURI: 'https://origin.example/index.html' });
    expect(gameRoot()).toBe('https://origin.example/');
    expect(gameUrl('/x')).toBe('https://origin.example/x');
  });
  it('uses location when there is no document', () => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('location', { href: page });
    expect(gameRoot()).toBe(root);
    expect(gameUrl('/x')).toBe(root + 'x');
  });
  it('falls back to / without a page', () => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('location', undefined);
    expect(gameRoot()).toBe('/');
    expect(gameUrl('/x?q=1#here')).toBe('/x?q=1#here');
    expect(gameUrl('game:x')).toBe('/x');
    expect(joinUrl('/assets/', 'x')).toBe('/assets/x');
  });
  it.each([
    ['https://assets.example/game', 'https://assets.example/game/'],
    ['https://assets.example/game/', 'https://assets.example/game/'],
    ['./custom', root + 'custom/'],
    ['/custom/', 'https://cdn.example/custom/'],
  ])('overrides with %s and clears it', (override, expected) => {
    setGameRoot(override);
    expect(gameRoot()).toBe(expected);
    expect(gameUrl('/x')).toBe(expected + 'x');
    setGameRoot(null);
    expect(gameRoot()).toBe(root);
  });
  it('supports an absolute override without a page', () => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('location', undefined);
    setGameRoot('https://worker.example/game');
    expect(gameRoot()).toBe('https://worker.example/game/');
  });
});

describe('game addresses', () => {
  it.each([
    '',
    'x',
    './x',
    '../x',
    'https://a/x',
    'http://a/x',
    'data:text/plain,x',
    'blob:https://a/id',
    '//host/x',
  ])('preserves %s', (path) => {
    expect(gameUrl(path)).toBe(path);
  });
  it.each(['/worlds/a/', 'game:worlds/a/', 'game:/worlds/a/'])('resolves %s', (path) => {
    expect(gameUrl(path)).toBe(root + 'worlds/a/');
  });
  it.each(['/x?q=1#here', 'game:x?q=1#here', 'game:/x?q=1#here'])(
    'keeps query and hash in %s',
    (path) => {
      expect(gameUrl(path)).toBe(root + 'x?q=1#here');
    },
  );
  it('exports the readonly service roots', () => {
    expect(SITE_ROOTS).toEqual(['services', 'companion', 'api', 'local']);
    expect(Object.isFrozen(SITE_ROOTS)).toBe(true);
  });
  it.each(['services', 'companion', 'api', 'local'])('reserves exactly the %s segment', (mount) => {
    for (const suffix of ['', '/', '/x', '?q=1#here', '#here']) {
      expect(gameUrl('/' + mount + suffix)).toBe('/' + mount + suffix);
    }
    expect(gameUrl('/' + mount + 'x/file')).toBe(root + mount + 'x/file');
    expect(gameUrl('game:/' + mount + '/x')).toBe(root + mount + '/x');
  });
});

describe('manifest game addresses', () => {
  it.each(['/src', 'game:src', 'game:/src'])('resolves source %s before the base', (src) => {
    expect(joinUrl('https://other.example/assets/', src)).toBe(root + 'src');
    expect(joinUrl('', src)).toBe(root + 'src');
  });
  it('resolves root-absolute bases, including /', () => {
    expect(joinUrl('/assets/', 'x?q=1#here')).toBe(root + 'assets/x?q=1#here');
    expect(joinUrl('/', 'x')).toBe(root + 'x');
  });
  it.each(['https://a/x', 'http://a/x', 'data:text/plain,x', 'blob:https://a/id', '//host/x'])(
    'preserves absolute source %s',
    (src) => {
      expect(joinUrl('/assets/', src)).toBe(src);
    },
  );
});

it('loads a manifest from the game folder and uses that directory for its entries', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          version: 1,
          assets: [{ id: 'x', type: 'audio', src: 'x.ogg' }],
        }),
      ),
    ),
  );
  const manifest = await loadManifest('/assets/assets.json', { fetch });
  expect(fetch).toHaveBeenCalledWith(root + 'assets/assets.json', undefined);
  expect(joinUrl(manifest.baseUrl, 'x.ogg')).toBe(root + 'assets/x.ogg');
});

it('refuses unsupported schemes through both public URL helpers', () => {
  expect(() => gameUrl('custom+v1.2:x')).toThrow('scheme');
  expect(() => joinUrl('/assets/', 'custom:x')).toThrow('scheme');
});
