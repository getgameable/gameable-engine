import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameAddressError, resolveGameAddress, setGameRoot } from './address.js';
import { gameUrl, joinUrl } from './manifest.js';

const pages = [
  'https://sandbox.gameable.inc/play/14a7a0c/',
  'https://sandbox.gameable.inc/game/',
  'https://games-cdn.example/games/g1/0.0.4/site/index.html',
  'https://origin.example/',
];
afterEach(() => {
  setGameRoot(null);
  vi.unstubAllGlobals();
});

it.each([
  [
    pages[0],
    '/play/14a7a0c/assets/a.spz',
    'https://sandbox.gameable.inc/play/14a7a0c/assets/a.spz',
  ],
  [
    pages[1],
    '/game/@fs/opt/x.spz?import&url',
    'https://sandbox.gameable.inc/game/@fs/opt/x.spz?import&url',
  ],
  [pages[2], '/worlds/w.json', 'https://games-cdn.example/games/g1/0.0.4/site/worlds/w.json'],
  [pages[2], 'game:worlds/w.json', 'https://games-cdn.example/games/g1/0.0.4/site/worlds/w.json'],
  [pages[3], '/x', 'https://origin.example/x'],
])('resolves %s: %s', (baseURI, address, expected) => {
  vi.stubGlobal('document', { baseURI });
  expect(resolveGameAddress(address)).toBe(expected);
});

it('matches the whole game-folder prefix and preserves an already resolved path', () => {
  vi.stubGlobal('document', { baseURI: pages[0] });
  expect(resolveGameAddress('/play/14a7a0cx/x')).toBe(
    'https://sandbox.gameable.inc/play/14a7a0c/play/14a7a0cx/x',
  );
  expect(resolveGameAddress('/play/14a7a0c/a/../x?q=1#here')).toBe(
    'https://sandbox.gameable.inc/play/14a7a0c/a/../x?q=1#here',
  );
});

it.each([undefined, 'file:///tmp/tool.mjs'])(
  'allows file addresses without a page (%s)',
  (href) => {
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('location', href ? { href } : undefined);
    const address = 'FiLe:///tmp/assets/a/../x?q=1#here';
    expect(resolveGameAddress(address)).toBe(address);
    expect(joinUrl('/', address)).toBe(address);
    expect(joinUrl('file:///tmp/assets/', 'x')).toBe('file:///tmp/assets/x');
  },
);

it.each([
  [{ baseURI: pages[0] }, undefined],
  [{ baseURI: 'file:///tmp/index.html' }, undefined],
  [{}, undefined],
  [undefined, { href: pages[0] }],
])('refuses file addresses with a browser page (%j, %j)', (document, location) => {
  vi.stubGlobal('document', document);
  vi.stubGlobal('location', location);
  expect(() => resolveGameAddress('file:///x')).toThrow(GameAddressError);
  expect(() => joinUrl('/', 'FiLe:///x')).toThrow(GameAddressError);
});

it.each([
  ['/', './x', '/x'],
  ['/', '../x', '/x'],
  ['/assets/', '../../x?q=1#here', '/x?q=1#here'],
  ['assets/', './a/../x', 'assets/x'],
  ['assets/', '../../x', 'x'],
])('normalizes path-only joins %s + %s', (base, address, expected) => {
  vi.stubGlobal('document', undefined);
  vi.stubGlobal('location', undefined);
  expect(joinUrl(base, address)).toBe(expected);
  expect(joinUrl('/', joinUrl('/', address))).toBe(joinUrl('/', address));
});

it('keeps gameUrl as the same function and leaves relative sources unchanged', () => {
  expect(gameUrl).toBe(resolveGameAddress);
  expect(gameUrl('x')).toBe('x');
  expect(joinUrl('assets/', 'x')).toBe('assets/x');
});

it('collapses game dot segments and preserves query and hash', () => {
  vi.stubGlobal('document', { baseURI: pages[0] });
  expect(resolveGameAddress('GAME:/a/../b/./?q=../x#here')).toBe(
    'https://sandbox.gameable.inc/play/14a7a0c/b/?q=../x#here',
  );
  expect(resolveGameAddress('game:a/%2e%2e/b')).toBe('https://sandbox.gameable.inc/play/14a7a0c/b');
});

it('sanitizes legacy root paths like game paths', () => {
  vi.stubGlobal('document', { baseURI: pages[0] });
  expect(resolveGameAddress('/a/./b/../c.json')).toBe(
    'https://sandbox.gameable.inc/play/14a7a0c/a/c.json',
  );
  expect(resolveGameAddress('/a/%2e%2e/c.json?q=../x#here')).toBe(
    'https://sandbox.gameable.inc/play/14a7a0c/c.json?q=../x#here',
  );
});

it('preserves empty path segments while collapsing dots', () => {
  vi.stubGlobal('document', { baseURI: pages[0] });
  expect(resolveGameAddress('game:a//b')).toBe('https://sandbox.gameable.inc/play/14a7a0c/a//b');
  expect(resolveGameAddress('game:a//../x')).toBe('https://sandbox.gameable.inc/play/14a7a0c/a/x');
  expect(resolveGameAddress('game:a//../../x')).toBe('https://sandbox.gameable.inc/play/14a7a0c/x');
});

it.each(['services', 'companion', 'api', 'local'])('preserves site mount %s', (mount) => {
  vi.stubGlobal('document', { baseURI: pages[0] });
  expect(resolveGameAddress(`/${mount}?q=1#here`)).toBe(`/${mount}?q=1#here`);
  expect(resolveGameAddress(`/${mount}/x`)).toBe(`/${mount}/x`);
});

it.each([
  ...Array.from({ length: 33 }, (_, i) => `a${String.fromCharCode(i === 32 ? 127 : i)}b`),
  'a\\b',
  'https://host/a\\b',
  'javascript:alert(1)',
  'JaVaScRiPt:x',
  'vbscript:x',
  'ftp://host/x',
  'custom+v1.2:x',
  '/../x',
  '/a/../../x',
  '/%2e%2e/x',
  'game:../x',
  'game:a/../../x',
  'game:/../x',
  'game:%2e%2e/x',
  'game:a/.%2e/../x',
  'game:a//../../../x',
])('refuses unsafe address %j', (address) => {
  expect(() => resolveGameAddress(address)).toThrow(GameAddressError);
  try {
    resolveGameAddress(address);
  } catch (error) {
    expect(error).toMatchObject({ address });
    expect(typeof (error as GameAddressError).reason).toBe('string');
    expect((error as Error).message).toContain(address);
    expect((error as Error).message).toContain((error as GameAddressError).reason);
  }
  expect(() => joinUrl('/', address)).toThrow(GameAddressError);
});

const inputs = [
  '',
  'assets/x',
  './x',
  '../x',
  '/x?q=1#here',
  'game:x',
  'game:/a/../x',
  'https://host/a',
  'HTTP://host/a',
  'data:text/plain,x',
  'blob:https://host/id',
  '//host/x',
  '/services/x',
  '/companion/x',
  '/api/x',
  '/local/x',
  '/play/14a7a0c/assets/a.spz',
  '/game/@fs/opt/x.spz?import&url',
  '/games/g1/0.0.4/site/assets/x',
  '/play/14a7a0cx/x',
];
describe.each([...pages, undefined])('idempotence on %s', (baseURI) => {
  it.each([null, 'https://override.example/custom/', '/custom/', './custom/'])(
    'with override %s',
    (override) => {
      vi.stubGlobal('document', baseURI ? { baseURI } : undefined);
      vi.stubGlobal('location', undefined);
      setGameRoot(override);
      for (const address of inputs) {
        const resolved = resolveGameAddress(address);
        expect(resolveGameAddress(resolved), address).toBe(resolved);
        // Relative sources join under the base; joining twice with `/` is stable. Without a page, a
        // path-only folder below the origin root refuses a join that climbs out of it, as game: does.
        const climbsOut =
          !baseURI && (override === '/custom/' || override === './custom/') && address === '../x';
        if (climbsOut) {
          expect(() => joinUrl('/', address), address).toThrow(GameAddressError);
          continue;
        }
        const joined = joinUrl('/', address);
        expect(joinUrl('/', joined), address).toBe(joined);
        expect(gameUrl(joined), address).toBe(joined);
      }
    },
  );
});
