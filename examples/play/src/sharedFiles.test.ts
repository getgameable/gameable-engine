import { expect, it, vi } from 'vitest';
import { bundleGuest, loadPlayerData } from './settings';

it('loads shared documents and resolves their assets and guest bytes against the current inventory', async () => {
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
    settings: 'settings.json',
    assets: 'assets.json',
    guest: { entry: 'guest/game.js' },
    files: [
      { path: 'settings.json' },
      { path: 'assets.json', from: '1.0.0' },
      { path: 'assets/0/arena.spz', from: '1.0.0' },
      { path: 'assets/1/collider.glb' },
      { path: 'guest/game.js', from: '1.0.0' },
      { path: 'guest/core.wasm', from: '1.0.0' },
    ].map((file) => ({
      ...file,
      sha256: '0'.repeat(64),
      bytes: 0,
      contentType: 'application/json',
    })),
  };
  const base = 'https://storage.test/prefix/';
  const respond = (input: string | URL | Request): Response => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url === `${base}games/tiny-game/2.0.0/settings.json`)
      return Response.json({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 });
    if (url === `${base}games/tiny-game/1.0.0/assets.json`)
      return Response.json({
        version: 1,
        assets: [
          {
            id: 'arena',
            type: 'splat',
            src: 'assets/0/arena.spz',
            collider: { shape: 'mesh', src: 'assets/1/collider.glb' },
          },
        ],
      });
    if (url === `${base}games/tiny-game/1.0.0/guest/core.wasm`) return new Response('wasm');
    throw new Error(`Unexpected URL: ${url}`);
  };
  const get = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input) => Promise.resolve(respond(input)));
  try {
    const data = await loadPlayerData(base, 'tiny-game', manifest);
    expect(data.assets.assets[0].src).toBe(`${base}games/tiny-game/1.0.0/assets/0/arena.spz`);
    expect(data.assets.assets[0].collider?.src).toBe(
      `${base}games/tiny-game/2.0.0/assets/1/collider.glb`,
    );
    const guest = bundleGuest(data.bundleUrl, data.manifest);
    expect(guest.guestModuleUrl).toBe(`${base}games/tiny-game/1.0.0/guest/game.js`);
    expect(new TextDecoder().decode(await guest.getCoreBytes('core.wasm'))).toBe('wasm');
    await expect(guest.getCoreBytes('../../other/core.wasm')).rejects.toThrow('escapes bundle');
  } finally {
    get.mockRestore();
  }
});
