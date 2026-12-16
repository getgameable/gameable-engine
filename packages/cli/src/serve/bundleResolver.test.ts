import { vi as timeoutConfig } from 'vitest';

// Real server and worker startup competes with other test processes.
timeoutConfig.setConfig({ testTimeout: 20_000 });

import { createServer, type Server } from 'node:http';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  readdirSync,
  renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

import { validateBundleDirectory } from '@gameable/bundle/node';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { createSandbox } from '@gameable/wasm-host';

import { installRuntimeGame } from '../testing/installRuntimeGame.js';

import { main } from '../cli.js';
import { resolveServeOptions } from './options.js';
import { startServe } from './startServe.js';
import { HttpBundleResolver, LocalBundleResolver, bundleBaseUrl } from './bundleResolver.js';

const root = mkdtempSync(join(tmpdir(), 'bundle-resolver-'));
const storage = join(root, 'storage');
const game = mkdtempSync(fileURLToPath(new URL('../../../../.bundle-resolver-', import.meta.url)));
let server: Server | undefined;
let base: string;
let resolver: HttpBundleResolver;
let cache: string;
let sequence = 0;
let fault = '';
const requests: string[] = [];

beforeAll(async () => {
  const fixture = fileURLToPath(new URL('../../../../fixtures/tiny-game', import.meta.url));
  await installRuntimeGame(game, fixture);
  for (const version of ['1.0.0', '2.0.0']) {
    expect(
      await main(['bundle', '--id', 'tiny-game', '--version', version, '--out', storage], game),
    ).toBe(0);
  }
  writeFileSync(join(storage, 'games/tiny-game/live.json'), '{"version":"2.0.0"}');
  const http = createServer((req, res) => {
    const path = decodeURIComponent(req.url ?? '/');
    requests.push(path);
    try {
      if (fault === 'missing' && path.endsWith('/settings.json')) {
        res.writeHead(404).end();
        return;
      }
      let bytes = readFileSync(join(storage, path.replace(/^\/prefix\//, '/')));
      if (path.endsWith('/settings.json')) {
        if (fault === 'size') bytes = Buffer.concat([bytes, Buffer.from(' ')]);
        if (fault === 'hash') {
          bytes = Buffer.from(bytes);
          bytes[0] ^= 1;
        }
      }
      if (path.endsWith('/manifest.json') && fault === 'identity') {
        const value = JSON.parse(bytes.toString()) as { version: string };
        value.version = '3.0.0';
        bytes = Buffer.from(JSON.stringify(value));
      }
      if (path.endsWith('/manifest.json') && fault === 'traversal') {
        const value = JSON.parse(bytes.toString()) as { files: { path: string }[] };
        value.files[0].path = '../outside';
        bytes = Buffer.from(JSON.stringify(value));
      }
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  server = http;
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('No HTTP address');
  base = `http://127.0.0.1:${String(address.port)}`;
}, 600_000);

beforeEach(() => {
  fault = '';
  requests.length = 0;
  cache = join(root, `cache-${String(sequence++)}`);
  resolver = new HttpBundleResolver(base, cache);
});

afterAll(async () => {
  const http = server;
  if (http)
    await new Promise<void>((resolve, reject) => {
      http.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  rmSync(root, { recursive: true, force: true });
  rmSync(game, { recursive: true, force: true });
});

it('resolves live without caching the pointer and validates its version', async () => {
  const pointer = join(storage, 'games/tiny-game/live.json');
  expect(await resolver.resolveLive('tiny-game')).toBe('2.0.0');
  writeFileSync(pointer, '{"version":"1.0.0"}');
  expect(await resolver.resolveLive('tiny-game')).toBe('1.0.0');
  writeFileSync(pointer, '{"version":"../escape"}');
  await expect(resolver.resolveLive('tiny-game')).rejects.toThrow(/version/);
  writeFileSync(pointer, '{"version":"2.0.0"}');
});

it('shares concurrent downloads across instances, keeps versions independent and reuses disk offline', async () => {
  const other = new HttpBundleResolver(base, cache);
  const paths = await Promise.all([
    resolver.fetchBundle('tiny-game', '1.0.0'),
    other.fetchBundle('tiny-game', '1.0.0'),
    resolver.fetchBundle('tiny-game', '1.0.0'),
  ]);
  expect(new Set(paths).size).toBe(1);
  expect(requests.filter((path) => path.endsWith('/manifest.json'))).toHaveLength(1);
  const second = await resolver.fetchBundle('tiny-game', '2.0.0');
  expect(second).not.toBe(paths[0]);
  expect(validateBundleDirectory(second).version).toBe('2.0.0');
  const count = requests.length;
  const offline = new HttpBundleResolver('http://127.0.0.1:1', cache);
  expect(await offline.fetchBundle('tiny-game', '1.0.0')).toBe(paths[0]);
  expect(requests).toHaveLength(count);
});

it.each(['missing', 'size', 'hash', 'identity', 'traversal'])(
  'fails cleanly for %s and retries',
  async (mode) => {
    fault = mode;
    await expect(resolver.fetchBundle('tiny-game', '1.0.0')).rejects.toThrow();
    expect(existsSync(join(cache, 'games/tiny-game/1.0.0'))).toBe(false);
    expect(readdirSync(join(cache, 'games/tiny-game'))).toEqual([]);
    fault = '';
    const directory = await resolver.fetchBundle('tiny-game', '1.0.0');
    expect(validateBundleDirectory(directory).gameId).toBe('tiny-game');
  },
);

it('repairs a corrupt cached payload', async () => {
  const directory = await resolver.fetchBundle('tiny-game', '1.0.0');
  writeFileSync(join(directory, 'settings.json'), 'corrupt');
  await resolver.fetchBundle('tiny-game', '1.0.0');
  expect(validateBundleDirectory(directory).version).toBe('1.0.0');
  expect(requests.filter((path) => path.endsWith('/manifest.json'))).toHaveLength(2);
});

it.each(['../escape', '%2e%2e', 'https://evil.test', 'bad/name', 'a\\b'])(
  'rejects unsafe identity %s before HTTP',
  async (value) => {
    await expect(resolver.resolveLive(value)).rejects.toThrow();
    await expect(resolver.fetchBundle(value, '1.0.0')).rejects.toThrow();
    await expect(resolver.fetchBundle('tiny-game', value)).rejects.toThrow();
    expect(requests).toEqual([]);
  },
);

it.each([
  'file:///tmp/',
  'https://user:pass@example.test/',
  'https://example.test/?q=x',
  'https://example.test/#x',
])('rejects storage URL %s', (url) => {
  expect(() => bundleBaseUrl(url)).toThrow();
});

it('validates local bundles and boots a fetched guest after relocating the cache', async () => {
  const local = new LocalBundleResolver(storage);
  expect(await local.resolveLive('tiny-game')).toBe('2.0.0');
  expect(validateBundleDirectory(await local.fetchBundle('tiny-game', '1.0.0')).version).toBe(
    '1.0.0',
  );
  await expect(local.fetchBundle('../escape', '1.0.0')).rejects.toThrow();
  const directory = await resolver.fetchBundle('tiny-game', '1.0.0');
  const moved = `${cache}-moved`;
  renameSync(cache, moved);
  const relocated = new HttpBundleResolver('http://127.0.0.1:1', moved);
  const bundle = await relocated.fetchBundle('tiny-game', '1.0.0');
  expect(bundle).not.toBe(directory);
  const manifest = validateBundleDirectory(bundle);
  const sandbox = await createSandbox({
    mode: 'wasm',
    guestModuleUrl: pathToFileURL(join(bundle, manifest.guest.entry)).href,
    getCoreBytes: (path) =>
      Promise.resolve(new Uint8Array(readFileSync(join(bundle, 'guest', path)))),
    getCoreModule: async (path) => WebAssembly.compile(readFileSync(join(bundle, 'guest', path))),
    host: createMockHost({ strictAssets: false }),
  });
  try {
    sandbox.init(createGameConfig({}));
    const output = sandbox.tick(createFrameInput({ frame: 0 }));
    expect(sandbox.dead).toBe(false);
    expect(output.commands.filter((command) => command.tag === 'spawn')).toHaveLength(4);
  } finally {
    sandbox.shutdown();
  }
}, 60_000);

it('starts bundle-only serve without fetching or requiring games in the image', async () => {
  const handle = await startServe(
    resolveServeOptions(['--bundles', base, '--bundle-cache', cache, '--port', '0'], root, {}),
    undefined,
    {},
  );
  try {
    expect(handle.names).toEqual([]);
    if (!handle.bundles) throw new Error('Missing bundle source');
    expect(requests).toEqual([]);
    expect(await handle.bundles.resolveLive('tiny-game')).toBe('2.0.0');
    expect(
      validateBundleDirectory(await handle.bundles.fetchBundle('tiny-game', '1.0.0')).version,
    ).toBe('1.0.0');
  } finally {
    await handle.close();
  }
}, 30_000);

it('preserves a configured storage prefix', async () => {
  const prefixed = new HttpBundleResolver(`${base}/prefix`, cache);
  expect(await prefixed.resolveLive('tiny-game')).toBe('2.0.0');
  expect(validateBundleDirectory(await prefixed.fetchBundle('tiny-game', '2.0.0')).version).toBe(
    '2.0.0',
  );
  expect(requests.every((path) => path.startsWith('/prefix/games/tiny-game/'))).toBe(true);
});

it('unpublished pointers override a version and an already cached bundle', async () => {
  const storage = mkdtempSync(join(tmpdir(), 'unpublished-'));
  try {
    mkdirSync(join(storage, 'games/tiny-game'), { recursive: true });
    writeFileSync(
      join(storage, 'games/tiny-game/live.json'),
      JSON.stringify({ state: 'unpublished', reason: 'reviewed', version: '1.0.0' }),
    );
    await expect(new LocalBundleResolver(storage).resolveLive('tiny-game')).rejects.toThrow(
      /unavailable/,
    );
  } finally {
    rmSync(storage, { recursive: true, force: true });
  }
});
