import { expect, it, vi } from 'vitest';
import { bootPinnedPlayer, type LoaderPlayer } from './frameBoot';
const manifest = {
  gameId: 'tiny-game',
  version: '1.0.0+one',
  slug: 'tiny',
  engine: { version: '0.1.0' },
};
it('boots the pinned version inside the storage frame without fetching live.json', async () => {
  const get = vi.fn<typeof fetch>().mockResolvedValue(Response.json(manifest));
  const dispose = vi.fn();
  const start = vi.fn().mockResolvedValue({ dispose });
  const importPlayer = vi.fn().mockResolvedValue({ start });
  const result = await bootPinnedPlayer({
    frameHref:
      'https://store.test/prefix/engine/abc/frame.html#game=tiny-game&version=1.0.0%2Bone&mode=online&room=ABCD&rooms=https%3A%2F%2Fplay.test%2Fservices%2Frooms',
    mount: {} as HTMLElement,
    get,
    importPlayer,
  });
  expect(get).toHaveBeenCalledOnce();
  expect((get.mock.calls[0][0] as URL).href).toBe(
    'https://store.test/prefix/games/tiny-game/1.0.0%2Bone/manifest.json',
  );
  expect(importPlayer).toHaveBeenCalledWith('https://store.test/prefix/engine/abc/player.js');
  expect(start).toHaveBeenCalledWith(
    expect.objectContaining({
      storageBase: 'https://store.test/prefix/',
      manifest,
      gameId: 'tiny-game',
      mode: 'online',
      roomCode: 'ABCD',
      roomsUrl: 'https://play.test/services/rooms',
    }),
  );
  expect(result.dispose).toBe(dispose);
});
it.each([
  'game=../bad&version=1.0.0&mode=solo',
  'game=tiny-game&version=../bad&mode=solo',
  'game=tiny-game&version=1.0.0&mode=bad',
])('rejects malformed frame identity before fetching: %s', async (hash) => {
  const get = vi.fn();
  await expect(
    bootPinnedPlayer({
      frameHref: `https://store.test/engine/abc/frame.html#${hash}`,
      mount: {} as HTMLElement,
      get,
    }),
  ).rejects.toThrow('Invalid frame');
  expect(get).not.toHaveBeenCalled();
});
it.each([404, { ...manifest, gameId: 'wrong-game' }, { ...manifest, version: '2.0.0' }])(
  'rejects unavailable or mismatched pinned manifest',
  async (response) => {
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        typeof response === 'number'
          ? new Response('', { status: response })
          : Response.json(response),
      );
    const importPlayer = vi.fn();
    await expect(
      bootPinnedPlayer({
        frameHref:
          'https://store.test/engine/abc/frame.html#game=tiny-game&version=1.0.0%2Bone&mode=solo',
        mount: {} as HTMLElement,
        get,
        importPlayer,
      }),
    ).rejects.toThrow();
    expect(importPlayer).not.toHaveBeenCalled();
  },
);

it('adapts the public page and delegates room updates and copy without exposing storage URLs', async () => {
  const loadCharacters = vi.fn().mockResolvedValue({ state: 'signed-out' });
  const openStudio = vi.fn();
  const onRoom = vi.fn();
  const copyLink = vi.fn().mockResolvedValue(undefined);
  const start = vi.fn<LoaderPlayer['start']>().mockResolvedValue({ dispose() {} });
  const params = new URLSearchParams({
    game: 'tiny-game',
    version: manifest.version,
    mode: 'online',
    parent: 'https://play.test',
    public: 'https://play.test/g/tiny-game/canonical?look=chosen',
    look: 'chosen',
  });
  await bootPinnedPlayer({
    frameHref: `https://store.test/engine/abc/frame.html#${params}`,
    mount: {} as HTMLElement,
    get: vi.fn().mockResolvedValue(Response.json(manifest)),
    importPlayer: () => Promise.resolve({ start }),
    onRoom,
    copyLink,
    loadCharacters,
    openStudio,
  });
  const options = start.mock.calls[0][0];
  expect(options.loadCharacters).toBe(loadCharacters);
  expect(options.openStudio).toBe(openStudio);
  expect(options.look).toBe('chosen');
  options.onRoom!('ABCD');
  expect(options.roomPage!.location.href).toBe(
    'https://play.test/g/tiny-game/canonical?look=chosen&room=ABCD',
  );
  await options.copyLink!(options.roomPage!.location.href);
  expect(copyLink).toHaveBeenCalledWith('ABCD');
  options.onRoom!(null);
  expect(options.roomPage!.location.href).toBe(
    'https://play.test/g/tiny-game/canonical?look=chosen',
  );
  expect(onRoom.mock.calls).toEqual([['ABCD'], [null]]);
});

it('rejects a public URL outside the exact parent origin before loading the player', async () => {
  const get = vi.fn();
  const params = new URLSearchParams({
    game: 'tiny-game',
    version: '1.0.0',
    mode: 'online',
    parent: 'https://play.test',
    public: 'https://evil.test/g/tiny-game/tiny',
  });
  await expect(
    bootPinnedPlayer({
      frameHref: `https://store.test/engine/abc/frame.html#${params}`,
      mount: {} as HTMLElement,
      get,
    }),
  ).rejects.toThrow('Unexpected public origin');
  expect(get).not.toHaveBeenCalled();
});
