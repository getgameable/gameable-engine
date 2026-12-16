import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomConnection } from '../client/RoomConnection.js';
import { chooseRoom } from './chooseRoom.js';
import { roomsEndpoint } from './roomsEndpoint.js';
import { roomMode } from './roomMode.js';

const PLAY = 'https://play.example';
const CDN = 'https://cdn.example';
const fragment = () =>
  new URLSearchParams({
    'gameable-parent': PLAY,
    'gameable-rooms': `${PLAY}/custom/rooms/`,
    'gameable-game': 'published-race',
    'gameable-version': '1.2.3+site',
  });

/**
 * @param params Fragment settings.
 * @param framed Whether this is an iframe.
 * @returns Its address.
 */
function page(params = fragment(), framed = true): string {
  const href = `${CDN}/games/published-race/1.2.3/site/index.html#${params}`;
  const win = { parent: {} };
  if (!framed) win.parent = win;
  vi.stubGlobal('window', win);
  vi.stubGlobal('location', new URL(href));
  return href;
}

afterEach(() => vi.unstubAllGlobals());

describe('published site room settings', () => {
  it('uses the absolute fragment endpoint only in a frame with a named different parent', () => {
    expect(roomsEndpoint(page())).toBe(`${PLAY.replace('https:', 'wss:')}/custom/rooms/`);
    expect(roomsEndpoint(page(fragment(), false))).toBe(
      `${CDN.replace('https:', 'wss:')}/services/rooms/`,
    );
    for (const parent of ['', CDN, 'not a url']) {
      const params = fragment();
      params.set('gameable-parent', parent);
      expect(roomsEndpoint(page(params))).toBe('wss://cdn.example/services/rooms/');
    }
  });

  it.each(['gameable-rooms', 'gameable-game', 'gameable-version'])(
    'ignores incomplete settings without %s',
    (key) => {
      const params = fragment();
      params.delete(key);
      expect(roomsEndpoint(page(params))).toBe('wss://cdn.example/services/rooms/');
    },
  );

  it.each(['relative/rooms', 'javascript:alert(1)', 'https://user:password@rooms.example/'])(
    'ignores invalid rooms URL %s',
    (url) => {
      const params = fragment();
      params.set('gameable-rooms', url);
      expect(roomsEndpoint(page(params))).toBe('wss://cdn.example/services/rooms/');
    },
  );

  it.each(['?room=quick', '?room=new', '?room=ABCD'])(
    'pins matchmaking to the published identity: %s',
    async (query) => {
      page();
      const startSolo = vi.fn();
      const chosen = await chooseRoom(roomMode(query), { game: 'template-race', startSolo });
      expect(chosen.multiplayer).toMatchObject({ game: 'published-race', version: '1.2.3+site' });
      expect(startSolo).not.toHaveBeenCalled();
    },
  );

  it('keeps solo on the page authority, even with published settings', async () => {
    page();
    const connection = {} as RoomConnection;
    const chosen = await chooseRoom(
      { kind: 'solo' },
      { game: 'template-race', startSolo: () => Promise.resolve({ connection }) },
    );
    expect(chosen.multiplayer).toEqual({ connection });
  });

  it('keeps catalog matchmaking and the page endpoint without the fragment', async () => {
    const href = page(new URLSearchParams());
    const chosen = await chooseRoom(
      { kind: 'quick' },
      { game: 'template-race', startSolo: vi.fn() },
    );
    expect(chosen.multiplayer).toEqual({ game: 'template-race', newRoom: false });
    expect(roomsEndpoint(href)).toBe('wss://cdn.example/services/rooms/');
    expect(roomsEndpoint('http://localhost:5173/?rooms=http://localhost:8790')).toBe(
      'ws://localhost:8790/',
    );
    expect(roomsEndpoint('https://play.example/?rooms=https://elsewhere.example/')).toBe(
      'wss://play.example/services/rooms/',
    );
  });
});

it('joins a fragment invite before starting a solo authority, with normalized room code', async () => {
  const params = fragment();
  params.set('gameable-room', 'yefv');
  page(params);
  expect(roomMode('')).toEqual({ kind: 'join', code: 'YEFV' });
  const startSolo = vi.fn();
  const chosen = await chooseRoom({ kind: 'solo' }, { game: 'template-race', startSolo });
  expect(chosen.mode).toEqual({ kind: 'join', code: 'YEFV' });
  expect(chosen.multiplayer).toMatchObject({
    room: 'YEFV',
    game: 'published-race',
    version: '1.2.3+site',
  });
  expect(startSolo).not.toHaveBeenCalled();
  // An explicit page choice takes precedence over the invite fallback.
  expect(roomMode('?room=new')).toEqual({ kind: 'new' });
  expect(
    (await chooseRoom({ kind: 'join', code: 'ABCD' }, { game: 'race', startSolo })).multiplayer
      .room,
  ).toBe('ABCD');
  page(params, false);
  expect(roomMode('')).toEqual({ kind: 'solo' });
  params.set('gameable-room', '../invalid');
  page(params);
  expect(roomMode('')).toEqual({ kind: 'solo' });
});
