import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { gameNameOf } from './gameName.js';
import { resolveServeOptions, roomSeeds } from './options.js';

describe('resolveServeOptions', () => {
  it('defaults: built mode, port 8790, localhost and 127.0.0.1 origins, no proxy, 8 rooms', () => {
    expect(resolveServeOptions([], '/game', {})).toEqual({
      guestFrameMs: 3000,
      mode: 'built',
      gameDir: '/game',
      gamesDir: undefined,
      port: 8790,
      host: '127.0.0.1',
      origins: ['http://localhost:*', 'http://127.0.0.1:*'],
      trustProxy: 0,
      maxRooms: 8,
      seed: undefined,
    });
  });

  it('--direct is one room', () => {
    expect(resolveServeOptions(['--direct'], '/game', {}).maxRooms).toBe(1);
    expect(resolveServeOptions(['--direct', '--max-rooms', '1'], '/game', {}).maxRooms).toBe(1);
  });

  it('reads every flag, and the container environment under the flags', () => {
    const env = {
      PORT: '9000',
      HOST: '0.0.0.0',
      TRUST_PROXY: '2',
      ORIGINS: 'https://a.example, https://b.example',
    };
    expect(resolveServeOptions([], '/g', env)).toMatchObject({
      port: 9000,
      host: '0.0.0.0',
      trustProxy: 2,
      origins: ['https://a.example', 'https://b.example'],
    });
    const argv = [
      '--port',
      '0',
      '--host',
      '::',
      '--trust-proxy',
      '1',
      '--origins',
      'https://c.example',
      '--games',
      '/srv/games',
      '--max-rooms',
      '4',
      '--seed',
      '7',
    ];
    const flagged = resolveServeOptions(argv, '/g', env);
    expect(flagged).toMatchObject({
      port: 0,
      host: '::',
      trustProxy: 1,
      origins: ['https://c.example'],
      maxRooms: 4,
      seed: 7,
    });
    expect(flagged.gamesDir).toMatch(/\/srv\/games$/);
  });

  it('refuses bad numbers, an unknown flag, and --direct with --games', () => {
    expect(() => resolveServeOptions(['--port', 'x'], '/g', {})).toThrow(/--port/);
    expect(() => resolveServeOptions(['--port', '70000'], '/g', {})).toThrow(/--port/);
    expect(() => resolveServeOptions(['--max-rooms', '0'], '/g', {})).toThrow(/--max-rooms/);
    expect(() => resolveServeOptions(['--trust-proxy', '-1'], '/g', {})).toThrow(/--trust-proxy/);
    expect(() => resolveServeOptions([], '/g', { PORT: 'abc' })).toThrow(/PORT/);
    expect(() => resolveServeOptions(['--wat'], '/g', {})).toThrow(/--wat/);
    expect(() => resolveServeOptions(['--direct', '--games', '/x'], '/g', {})).toThrow(/--games/);
  });
});

describe('roomSeeds', () => {
  it('rolls a fresh 32-bit seed per room, or repeats a pinned one', () => {
    const roll = roomSeeds(undefined);
    const seeds = new Set(Array.from({ length: 16 }, () => roll()));
    expect(seeds.size).toBeGreaterThan(14);
    for (const s of seeds) expect(Number.isInteger(s) && s >= 0 && s < 2 ** 32).toBe(true);
    const pinned = roomSeeds(7);
    expect([pinned(), pinned()]).toEqual([7, 7]);
  });
});

describe('gameNameOf', () => {
  it("is the package name without its npm scope (the coordinator's ruling, net/page's catalogName)", () => {
    expect(gameNameOf(fileURLToPath(new URL('../../../../templates/race', import.meta.url)))).toBe(
      'template-race',
    );
    expect(
      gameNameOf(fileURLToPath(new URL('../../../../templates/third-person', import.meta.url))),
    ).toBe('template-third-person');
  });
});

it('configures HTTP bundles with a cache resolved against cwd', () => {
  const configured = resolveServeOptions(
    ['--bundles', 'https://storage.test/prefix', '--bundle-cache', 'cache'],
    '/game',
    {},
  );
  expect(configured.bundlesUrl).toBe('https://storage.test/prefix/');
  expect(configured.bundleCacheDir).toMatch(/\/game\/cache$/);
  expect(
    resolveServeOptions(['--bundles', 'https://storage.test'], '/game', {}).bundleCacheDir,
  ).toMatch(/\/game\/\.gameable\/bundles$/);
});

it.each([
  ['--bundles', 'file:///tmp'],
  ['--bundles', 'https://user:pass@storage.test'],
  ['--bundles', 'https://storage.test', '--direct'],
  ['--bundle-cache', '/tmp/cache'],
])('rejects incompatible bundle options %s', (...args) => {
  expect(() => resolveServeOptions(args, '/game', {})).toThrow();
});

it('serves the built catalog alongside on-demand bundles', () => {
  const options = resolveServeOptions(
    ['--bundles', 'https://storage.test', '--games', '/games'],
    '/game',
    {},
  );
  expect(options.gamesDir).toMatch(/\/games$/);
  expect(options.bundlesUrl).toBe('https://storage.test/');
});

it('configures the guest memory cap from a flag or environment', () => {
  expect(resolveServeOptions(['--guest-memory-mib', '64'], '/game', {}).guestMemoryLimitBytes).toBe(
    64 * 1024 * 1024,
  );
  expect(
    resolveServeOptions([], '/game', { GAMEABLE_GUEST_MEMORY_MIB: '128' }).guestMemoryLimitBytes,
  ).toBe(128 * 1024 * 1024);
  expect(() => resolveServeOptions(['--guest-memory-mib', '0'], '/game', {})).toThrow(
    /guest-memory-mib/,
  );
});

it('resolves the guest frame watchdog from flags and environment and refuses invalid deadlines', () => {
  expect(resolveServeOptions([], '/game', {}).guestFrameMs).toBe(3000);
  expect(resolveServeOptions([], '/game', { GAMEABLE_GUEST_FRAME_MS: '400' }).guestFrameMs).toBe(
    400,
  );
  expect(
    resolveServeOptions(['--guest-frame-ms', '100'], '/game', { GAMEABLE_GUEST_FRAME_MS: '400' })
      .guestFrameMs,
  ).toBe(100);
  expect(() => resolveServeOptions(['--guest-frame-ms', '0'], '/game', {})).toThrow();
});
