import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { HttpBundleResolver, LocalBundleResolver } from './bundleResolver';

it.each([false, true])(
  'HTTP and local room fetchers materialize from references (site=%s)',
  async (site) => {
    const root = await mkdtemp(join(tmpdir(), 'shared-resolver-'));
    const objects = new Map<string, Buffer>();
    const subdir = site ? 'room/' : '';
    const prefix = 'games/tiny-game/';
    const payloads = new Map([
      ['guest/game.js', Buffer.from('export {};')],
      ['settings.json', Buffer.from('{}')],
      ['assets.json', Buffer.from('{"version":1,"assets":[]}')],
    ]);
    const manifest = {
      schemaVersion: 3,
      gameId: 'tiny-game',
      version: '2.0.0',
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
      files: [...payloads].map(([path, bytes]) => ({
        path,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        contentType: 'application/json',
        from: '1.0.0',
      })),
    };
    if (site)
      objects.set(
        `${prefix}2.0.0/manifest.json`,
        Buffer.from(JSON.stringify({ kind: 'site', room: 'room/manifest.json' })),
      );
    objects.set(`${prefix}2.0.0/${subdir}manifest.json`, Buffer.from(JSON.stringify(manifest)));
    for (const [path, bytes] of payloads) objects.set(`${prefix}1.0.0/${subdir}${path}`, bytes);
    for (const [path, bytes] of objects) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), bytes);
    }
    const get = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const path = new URL(input instanceof Request ? input.url : input.toString()).pathname.slice(
        1,
      );
      const bytes = objects.get(path);
      return Promise.resolve(
        bytes ? new Response(new Uint8Array(bytes)) : new Response('', { status: 404 }),
      );
    });
    try {
      for (const resolver of [
        new HttpBundleResolver('https://storage.test/', join(root, 'cache')),
        new LocalBundleResolver(root),
      ]) {
        const directory = await resolver.fetchBundle('tiny-game', '2.0.0');
        expect(await readFile(join(directory, 'guest/game.js'), 'utf8')).toBe('export {};');
      }
      expect(
        get.mock.calls.some(([url]) =>
          (url instanceof Request ? url.url : url.toString()).includes(
            `/1.0.0/${subdir}guest/game.js`,
          ),
        ),
      ).toBe(true);
      expect(
        get.mock.calls.some(([url]) =>
          (url instanceof Request ? url.url : url.toString()).includes(
            `/2.0.0/${subdir}guest/game.js`,
          ),
        ),
      ).toBe(false);
    } finally {
      get.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  },
);
