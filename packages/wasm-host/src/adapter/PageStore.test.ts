import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '@gameable/sdk';
import { PageStore } from './PageStore';
import { PlayerCommands, soloGameId } from './PlayerCommands';
import { memoryIndexedDB } from './pageStoreTesting';

afterEach(() => vi.unstubAllGlobals());

it('a solo page write survives a new page session', async () => {
  const idb = memoryIndexedDB();
  vi.stubGlobal('indexedDB', idb.factory);
  const first = new PlayerCommands({ gameId: 'orchard' }, vi.fn());
  await first.ready;
  first.methods.savePlayerData(0, '{"coins":7}');
  first.methods.saveGameData('{"round":3}');
  await first.store!.flushed();
  const events: GameEvent[] = [];
  const next = new PlayerCommands({ gameId: 'orchard' }, vi.fn(), events);
  await next.ready;
  expect(events).toContainEqual({ tag: 'game-data', val: { data: '{"round":3}' } });
  const joined = events.find((e) => e.tag === 'player-joined');
  expect(
    joined?.tag === 'player-joined' && (JSON.parse(joined.val.data!) as { doc: unknown }).doc,
  ).toEqual({ coins: 7 });
  const other = new PageStore('other', [], 0);
  await other.ready;
  expect(other.values.size).toBe(0);
});

it('quota error keeps the in-memory value and reports GAMEABLE_SAVE_FAILED', async () => {
  const idb = memoryIndexedDB();
  vi.stubGlobal('indexedDB', idb.factory);
  const dispatch = vi.fn<(event: { options: { detail: unknown } }) => void>();
  vi.stubGlobal('dispatchEvent', dispatch);
  vi.stubGlobal(
    'CustomEvent',
    class {
      constructor(
        readonly type: string,
        readonly options: unknown,
      ) {}
    },
  );
  const store = new PageStore('quota', [], 0);
  await store.ready;
  idb.quotaError();
  store.saveGame('{"coins":8}');
  await store.flushed();
  expect(store.values.get('#game')).toBe('{"coins":8}');
  expect(dispatch.mock.calls[0][0].options.detail).toMatchObject({
    code: 'GAMEABLE_SAVE_FAILED',
    severity: 'error',
    phase: 'runtime',
  });
  expect(idb.databases.get('gameable:quota')!.get('game')!.has('#game')).toBe(false);
});

it('keeps named migration backups and refuses to overwrite a newer stored version', async () => {
  const idb = memoryIndexedDB();
  vi.stubGlobal('indexedDB', idb.factory);
  const store = new PageStore('versions', [], 0);
  await store.ready;
  const old = { coins: 2 };
  store.saveGame(JSON.stringify({ schemaVersion: 2, payload: { coins: 4 }, backups: { v1: old } }));
  await store.flushed();
  const docs = idb.databases.get('gameable:versions')!.get('game')!;
  expect(JSON.parse(docs.get('#game.bak.v1')!)).toEqual(old);
  const newer = JSON.stringify({ schemaVersion: 3, payload: { coins: 20 } });
  store.saveGame(newer);
  await store.flushed();
  store.saveGame(JSON.stringify({ schemaVersion: 2, payload: {} }));
  await store.flushed();
  expect(idb.databases.get('gameable:versions')!.get('game')!.get('#game')).toBe(newer);
});

it('uses the play game identity, with pathname as the dev fallback', async () => {
  const idb = memoryIndexedDB();
  vi.stubGlobal('indexedDB', idb.factory);
  vi.stubGlobal('location', { search: '?game=stable-id&version=2.0.0', pathname: '/frame.html' });
  await new PlayerCommands({}, vi.fn()).ready;
  expect(idb.databases.has('gameable:stable-id')).toBe(true);
  vi.stubGlobal('location', {
    search: '?gameable-game=site-id',
    pathname: '/games/site-id/2/site/',
  });
  await new PlayerCommands({}, vi.fn()).ready;
  expect(idb.databases.has('gameable:site-id')).toBe(true);
  vi.stubGlobal('location', { search: '', pathname: '/dev/prototype' });
  await new PlayerCommands({}, vi.fn()).ready;
  expect(idb.databases.has('gameable:/dev/prototype')).toBe(true);
});

it('failed opens still deliver a solo seat and keep writes in memory', async () => {
  vi.stubGlobal('indexedDB', {
    open() {
      throw new Error('SecurityError');
    },
  });
  const events: GameEvent[] = [];
  const page = new PlayerCommands({ gameId: 'blocked' }, vi.fn(), events);
  await page.ready;
  expect(events[0].tag).toBe('player-joined');
  page.methods.savePlayerData(0, '{"coins":9}');
  await page.store!.flushed();
  expect(page.store!.values.get('0')).toBe('{"coins":9}');
});

it('treats legacy documents with a schemaVersion field and no payload as version 1', async () => {
  const idb = memoryIndexedDB();
  vi.stubGlobal('indexedDB', idb.factory);
  const store = new PageStore('legacy', [], 0);
  await store.ready;
  store.saveGame('{"schemaVersion":99,"coins":3}');
  await store.flushed();
  store.saveGame('{"coins":4}');
  await store.flushed();
  expect(idb.databases.get('gameable:legacy')!.get('game')!.get('#game')).toBe('{"coins":4}');
});

describe('soloGameId', () => {
  it('keeps one save namespace across published versions of a game', () => {
    const at = (pathname: string, search = '', hash = '') => soloGameId({ pathname, search, hash });
    expect(at('/games/abc-123/0.0.4/site/index.html')).toBe('abc-123');
    expect(at('/games/abc-123/0.0.9/site/')).toBe('abc-123');
    expect(at('/engine/f2/frame.html', '', '#game=abc-123&version=0.1.2')).toBe('abc-123');
    expect(at('/play', '?game=xyz')).toBe('xyz');
    expect(at('/game/index.html')).toBe('/game/index.html');
    expect(soloGameId(undefined)).toBe('/');
  });
});
