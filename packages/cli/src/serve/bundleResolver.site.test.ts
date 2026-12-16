import { vi as timeoutConfig } from 'vitest';

timeoutConfig.setConfig({ testTimeout: 20_000 });

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventoryBundle, validateBundleDirectory } from '@gameable/bundle/node';
import { TestPlayer } from '@gameable/rooms/testing';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { HttpBundleResolver, LocalBundleResolver } from './bundleResolver.js';
import { resolveServeOptions } from './options.js';
import { startServe } from './startServe.js';

const root = mkdtempSync(join(tmpdir(), 'site-room-resolver-'));
const versionDirectory = join(root, 'storage/games/tiny-game/1.0.0');
const roomDirectory = join(versionDirectory, 'room');
const requests: string[] = [];
let storage: Server | undefined;
let base: string;
let cache: string;
let resolver: HttpBundleResolver;
let sequence = 0;
let corrupt = false;

/** @param room Optional server manifest location advertised by the site. */
function writeSite(room?: unknown): void {
  writeFileSync(
    join(versionDirectory, 'manifest.json'),
    JSON.stringify({ kind: 'site', entry: 'site/index.html', files: [], room }),
  );
}

beforeAll(async () => {
  const builder = (await import(
    new URL('../../../../fixtures/tiny-game/scripts/build.mjs', import.meta.url).href
  )) as {
    buildTinyGame(options: { quiet: boolean; game: string; out: string }): { guestDir: string };
  };
  const { guestDir } = builder.buildTinyGame({
    quiet: true,
    game: 'twoSeats',
    out: join(root, 'build'),
  });
  mkdirSync(roomDirectory, { recursive: true });
  cpSync(guestDir, join(roomDirectory, 'guest'), { recursive: true });
  writeFileSync(
    join(roomDirectory, 'settings.json'),
    JSON.stringify({
      features: { multiplayer: { maxPlayers: 2, sendHz: 20 } },
      world: {},
      physics: { gravity: [0, 0, 0] },
      maxPlayers: 2,
      sendHz: 20,
    }),
  );
  mkdirSync(join(roomDirectory, 'assets'));
  writeFileSync(join(roomDirectory, 'assets/arena.glb'), 'room asset');
  writeFileSync(
    join(roomDirectory, 'assets.json'),
    JSON.stringify({
      version: 1,
      assets: ['arena', 'enemy-capsule', 'shot'].map((id) => ({
        id,
        type: 'gltf',
        src: 'assets/arena.glb',
      })),
    }),
  );
  writeFileSync(
    join(roomDirectory, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 2,
      gameId: 'tiny-game',
      version: '1.0.0',
      slug: 'tiny-game',
      engine: {
        compositionId: '0123456789abcdef',
        core: '0.1.0',
        modules: [],
        guestContract: 'gameable:engine@0.2.0',
      },
      guest: { entry: 'guest/game.js' },
      settings: 'settings.json',
      assets: 'assets.json',
      files: inventoryBundle(roomDirectory),
    }),
  );
  writeFileSync(join(versionDirectory, '../live.json'), '{"version":"1.0.0"}');
  storage = createServer((req, res) => {
    const path = decodeURIComponent(req.url ?? '/');
    requests.push(path);
    try {
      let bytes = readFileSync(join(root, 'storage', path.replace(/^\/prefix\//, '')));
      if (corrupt && path.endsWith('/room/assets/arena.glb')) {
        bytes = Buffer.from(bytes);
        bytes[0] ^= 1;
      }
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => storage?.listen(0, '127.0.0.1', resolve));
  const address = storage.address();
  if (!address || typeof address === 'string') throw new Error('No storage address');
  base = `http://127.0.0.1:${String(address.port)}/prefix/`;
}, 600_000);

beforeEach(() => {
  writeSite('room/manifest.json');
  corrupt = false;
  requests.length = 0;
  cache = join(root, `cache-${String(sequence++)}`);
  resolver = new HttpBundleResolver(base, cache);
});

afterAll(async () => {
  const server = storage;
  if (server)
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  rmSync(root, { recursive: true, force: true });
});

it('opens a site with a verified room bundle through the room server', async () => {
  const origin = { origin: 'http://game.test' };
  const handle = await startServe(
    resolveServeOptions(
      ['--bundles', base, '--bundle-cache', cache, '--port', '0', '--origins', origin.origin],
      root,
      {},
    ),
    undefined,
    {},
  );
  try {
    const player = await TestPlayer.create(
      `ws://127.0.0.1:${String(handle.port)}`,
      'tiny-game',
      { version: '1.0.0' },
      origin,
    );
    try {
      const deadline = Date.now() + 10_000;
      while (player.replica.counts.rows === 0 && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(player.replica.counts.rows).toBeGreaterThan(0);
    } finally {
      await player.leave();
    }
    expect(requests).toContain('/prefix/games/tiny-game/1.0.0/room/manifest.json');
    expect(requests).toContain('/prefix/games/tiny-game/1.0.0/room/guest/game.js');
    expect(requests).toContain('/prefix/games/tiny-game/1.0.0/room/assets/arena.glb');
    expect(requests.some((path) => path.includes('/site/'))).toBe(false);
    const directory = await resolver.fetchBundle('tiny-game', '1.0.0');
    expect(validateBundleDirectory(directory).schemaVersion).toBe(2);
    const count = requests.length;
    const offline = new HttpBundleResolver('http://127.0.0.1:1', cache);
    expect(await offline.fetchBundle('tiny-game', '1.0.0')).toBe(directory);
    expect(requests).toHaveLength(count);
    writeFileSync(join(versionDirectory, '../live.json'), '{"state":"unpublished"}');
    await expect(resolver.resolveLive('tiny-game')).rejects.toThrow(/unavailable/);
  } finally {
    writeFileSync(join(versionDirectory, '../live.json'), '{"version":"1.0.0"}');
    await handle.close();
  }
}, 30_000);

it('refuses solo sites in HTTP and local storage without fetching any room files', async () => {
  writeSite();
  await expect(resolver.fetchBundle('tiny-game', '1.0.0')).rejects.toThrow(/solo only/i);
  await expect(
    new LocalBundleResolver(join(root, 'storage')).fetchBundle('tiny-game', '1.0.0'),
  ).rejects.toThrow(/solo only/i);
  expect(requests).toEqual(['/prefix/games/tiny-game/1.0.0/manifest.json']);
  expect(existsSync(join(cache, 'games/tiny-game/1.0.0'))).toBe(false);
});

it('rejects a room payload with a wrong hash, leaves no partial cache, and retries', async () => {
  corrupt = true;
  await expect(resolver.fetchBundle('tiny-game', '1.0.0')).rejects.toThrow(/SHA-256 mismatch/);
  expect(readdirSync(join(cache, 'games/tiny-game'))).toEqual([]);
  corrupt = false;
  expect(validateBundleDirectory(await resolver.fetchBundle('tiny-game', '1.0.0')).gameId).toBe(
    'tiny-game',
  );
});

it('verifies local room bundles relative to room/', async () => {
  const local = new LocalBundleResolver(join(root, 'storage'));
  expect(await local.fetchBundle('tiny-game', '1.0.0')).toBe(roomDirectory);
  const payload = join(roomDirectory, 'assets/arena.glb');
  const original = readFileSync(payload);
  try {
    writeFileSync(payload, 'bad! asset');
    await expect(local.fetchBundle('tiny-game', '1.0.0')).rejects.toThrow(/SHA-256 mismatch/);
  } finally {
    writeFileSync(payload, original);
  }
});

it.each(['../manifest.json', 'site/manifest.json', 'https://evil.test/manifest.json', null])(
  'rejects an invalid site room path %s before following it',
  async (room) => {
    writeSite(room);
    await expect(resolver.fetchBundle('tiny-game', '1.0.0')).rejects.toThrow(/room manifest path/);
    await expect(
      new LocalBundleResolver(join(root, 'storage')).fetchBundle('tiny-game', '1.0.0'),
    ).rejects.toThrow(/room manifest path/);
    expect(requests).toHaveLength(1);
  },
);
