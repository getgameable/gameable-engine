import { vi as timeoutConfig } from 'vitest';

// Real server and worker startup competes with other test processes.
timeoutConfig.setConfig({ testTimeout: 20_000 });

import { PROTOCOL_VERSION } from '@gameable/net';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerSerializer } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import { WorkerRoomGame } from './WorkerRoomGame.js';
import { inventoryBundle } from '@gameable/bundle/node';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { SERIALIZER_ID } from '../../channels.js';
import { GameableClientSerializer } from '../../client/GameableClientSerializer.js';
import { TestSerializer } from '../testing/TestSerializer.js';
import { createColyseusConnection } from '../../client/ColyseusConnection.js';
import { SeatTokens } from '../../client/SeatTokens.js';
import { MemoryStorage } from '../../client/testing/wasmRoomServer.js';
import { listRooms } from '../../client/listRooms.js';
import { post, upgradeStatus } from '../testing/httpProbe.js';
import { stubGame } from '../testing/StubGame.js';
import { TestPlayer } from '../testing/TestPlayer.js';
import { OPEN_LIMITS, waitFor } from '../testing/testServer.js';
import type { GameableColyseusRoom } from '../GameableColyseusRoom.js';
import type { CatalogGame } from './RoomCatalog.js';
import { createRoomServer, type RoomServer } from './createRoomServer.js';

interface CliFixture {
  HttpBundleResolver: new (
    base: string,
    cache: string,
  ) => {
    resolveLive(gameId: string): Promise<string>;
    fetchBundle(gameId: string, version: string): Promise<string>;
  };
  resolveServeOptions(args: string[], cwd: string, env: Record<string, string>): object;
  loadBundleGame(directory: string, options: object, wasm: string): CatalogGame;
  startServe(options: object): Promise<{ port: number; close(): Promise<void> }>;
}
let cli: CliFixture;

const HEADERS = { origin: 'http://game.test' };
const root = mkdtempSync(join(tmpdir(), 'bundle-rooms-'));
const requests: string[] = [];
let live = '1.0.0';
let unpublished = false;
let fail = false;
let release: (() => void) | undefined;
let held = false;
let storage: HttpServer;
let base: string;
let server: RoomServer;
let endpoint: string;
let port: number;
const players: TestPlayer[] = [];

beforeAll(async () => {
  // Load the CLI adapter at runtime: rooms must not acquire a dependency on the CLI.
  const modules: unknown[] = await Promise.all(
    ['bundleResolver', 'builtGame', 'options', 'startServe'].map(
      (name) => import(new URL(`../../../../cli/src/serve/${name}.ts`, import.meta.url).href),
    ),
  );
  cli = Object.assign({}, ...modules) as CliFixture;
  const fixture = new URL('../../../../../fixtures/tiny-game/', import.meta.url);
  const builder = (await import(new URL('scripts/build.mjs', fixture).href)) as {
    buildTinyGame(options: { quiet: boolean; game: string; out: string }): { guestDir: string };
  };
  const { guestDir } = builder.buildTinyGame({
    quiet: true,
    game: 'twoSeats',
    out: join(root, 'build'),
  });
  for (const version of ['1.0.0', '2.0.0', '3.0.0']) {
    const directory = join(root, 'games/tiny-game', version);
    mkdirSync(directory, { recursive: true });
    cpSync(guestDir, join(directory, 'guest'), { recursive: true });
    if (version === '3.0.0')
      writeFileSync(
        join(directory, 'guest/game.js'),
        'export function instantiate() { throw new Error("broken guest boot"); }',
      );
    writeFileSync(
      join(directory, 'settings.json'),
      JSON.stringify({
        features: { multiplayer: { maxPlayers: 2, sendHz: version === '1.0.0' ? 10 : 30 } },
        world: {},
        physics: { gravity: [0, 0, 0] },
        maxPlayers: 2,
        sendHz: version === '1.0.0' ? 10 : 30,
      }),
    );
    writeFileSync(
      join(directory, 'assets.json'),
      JSON.stringify({
        version: 1,
        assets: ['arena', 'enemy-capsule', 'shot'].map((id) => ({
          id,
          type: 'gltf',
          src: `${id}.glb`,
        })),
      }),
    );
    writeFileSync(
      join(directory, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        gameId: 'tiny-game',
        version,
        slug: 'tiny-game',
        engine: { version: '0.1.0', guestContract: 'gameable:engine@0.2.0' },
        modules: [],
        guest: { entry: 'guest/game.js' },
        settings: 'settings.json',
        assets: 'assets.json',
        files: inventoryBundle(directory),
      }),
    );
  }
  storage = createServer((req, res) => {
    const path = decodeURIComponent(req.url ?? '/');
    requests.push(path);
    const respond = (): void => {
      if (path.endsWith('/live.json')) {
        res.end(
          JSON.stringify(
            unpublished ? { state: 'unpublished', reason: 'moderated' } : { version: live },
          ),
        );
        return;
      }
      try {
        if (fail) throw new Error('download unavailable');
        res.end(readFileSync(join(root, path)));
      } catch {
        res.writeHead(404).end();
      }
    };
    if (held && path.endsWith('/manifest.json')) release = respond;
    else respond();
  });
  await new Promise<void>((resolve) => storage.listen(0, '127.0.0.1', resolve));
  const address = storage.address();
  if (!address || typeof address === 'string') throw new Error('storage not listening');
  base = `http://127.0.0.1:${String(address.port)}`;
  const resolver = new cli.HttpBundleResolver(base, join(root, 'cache'));
  const options = cli.resolveServeOptions([], fileURLToPath(fixture), {});
  const wasm = createRequire(import.meta.url).resolve('jolt-physics/jolt-physics.wasm.wasm');
  server = createRoomServer({
    port: 0,
    origins: [HEADERS.origin],
    maxRooms: 3,
    limits: OPEN_LIMITS,
    games: { catalog: stubGame() },
    bundles: {
      resolveLive: (id) => resolver.resolveLive(id),
      loadGame: async (id, version) =>
        cli.loadBundleGame(await resolver.fetchBundle(id, version), options, wasm),
    },
  });
  port = await server.listen();
  endpoint = `ws://127.0.0.1:${String(port)}`;
}, 600_000);

afterAll(async () => {
  await Promise.all(players.map((player) => player.leave()));
  await server.close();
  await new Promise<void>((resolve) => {
    storage.close(() => {
      resolve();
    });
  });
  rmSync(root, { force: true, recursive: true });
}, 30_000);

it('fetches nothing at startup or for catalog rooms', async () => {
  expect(requests).toEqual([]);
  const catalog = await TestPlayer.create(endpoint, 'catalog', {}, HEADERS);
  await catalog.leave();
  await waitFor(() => server.registry.size === 0, 'catalog close');
  expect(requests).toEqual([]);
}, 30_000);

it('runs an explicitly pinned draft beside live with separate workers, settings and listings', async () => {
  const first = await TestPlayer.create(endpoint, 'tiny-game', {}, HEADERS);
  players.push(first);
  // The loader reads draft.json and passes its explicit version. Rooms must not
  // replace it with live.json, which still points at 1.0.0 here.
  writeFileSync(join(root, 'games/tiny-game/draft.json'), JSON.stringify({ version: '2.0.0' }));
  const second = await TestPlayer.joinOrCreate(
    endpoint,
    'tiny-game',
    { version: '2.0.0' },
    HEADERS,
  );
  live = '2.0.0';
  players.push(second);
  expect(first.room.roomId).not.toBe(second.room.roomId);
  const a = matchMaker.getLocalRoomById(first.room.roomId) as GameableColyseusRoom;
  const b = matchMaker.getLocalRoomById(second.room.roomId) as GameableColyseusRoom;
  expect(a.version).toBe('1.0.0');
  expect(b.version).toBe('2.0.0');
  expect(a.maxClients).toBe(2);
  expect(b.maxClients).toBe(2);
  expect(a.game).toBeInstanceOf(WorkerRoomGame);
  expect(b.game).toBeInstanceOf(WorkerRoomGame);
  const authorityA = a.game as WorkerRoomGame;
  const authorityB = b.game as WorkerRoomGame;
  expect(authorityA.threadId).toBeGreaterThan(0);
  expect(authorityB.threadId).toBeGreaterThan(0);
  expect(authorityA.threadId).not.toBe(authorityB.threadId);
  await waitFor(
    () => first.replica.counts.rows > 0 && second.replica.counts.rows > 0,
    'both guests stepping',
  );
  const quick = await TestPlayer.joinOrCreate(endpoint, 'tiny-game', { version: '1.0.0' }, HEADERS);
  expect(quick.room.roomId).toBe(first.room.roomId);
  await quick.leave();
  // Published site menus still pass their source template name. The framing
  // session must supply the same published identity as chooseRoom does.
  const fragment = new URLSearchParams({
    'gameable-parent': 'http://game.test',
    'gameable-rooms': endpoint,
    'gameable-game': 'tiny-game',
    'gameable-version': '2.0.0',
  });
  vi.stubGlobal('window', { parent: {} });
  vi.stubGlobal('location', new URL(`https://cdn.test/site/index.html#${fragment}`));
  const list = await listRooms('template-race', { url: endpoint, headers: HEADERS }).finally(() =>
    vi.unstubAllGlobals(),
  );
  expect(list.rooms).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: first.room.roomId, version: '1.0.0', maxPlayers: 2 }),
      expect.objectContaining({ code: second.room.roomId, version: '2.0.0', maxPlayers: 2 }),
    ]),
  );
  list.close();
  expect(requests.filter((path) => path.endsWith('/live.json'))).toHaveLength(6);
  const metadata = await matchMaker.query({ roomId: first.room.roomId });
  expect(metadata[0].metadata).toMatchObject({ gameId: 'tiny-game', version: '1.0.0' });
  await expect(
    TestPlayer.joinById(
      endpoint,
      first.room.roomId,
      { gameId: 'tiny-game', version: '2.0.0' },
      HEADERS,
    ),
  ).rejects.toThrow(/requires game version 1.0.0/);
  const pinned = await TestPlayer.joinById(
    endpoint,
    first.room.roomId,
    { gameId: 'tiny-game' },
    HEADERS,
  );
  expect(pinned.room.roomId).toBe(first.room.roomId);
  await pinned.leave();
  const byCode = await TestPlayer.join(endpoint, 'tiny-game', { code: first.room.roomId }, HEADERS);
  expect(byCode.room.roomId).toBe(first.room.roomId);
  await byCode.leave();
  expect(requests.filter((path) => path.endsWith('/live.json'))).toHaveLength(10);
}, 30_000);

it('checks game and version on resume before reserving a held seat', async () => {
  const first = players[0];
  const token = first.room.reconnectionToken.split(':')[1];
  first.room.connection.close(4010);
  await waitFor(() => first.leftWith !== null, 'drop');
  await waitFor(
    () => (matchMaker.getLocalRoomById(first.room.roomId) as GameableColyseusRoom).holdsSeat(token),
    'server holds dropped seat',
  );
  const mismatch = await post(port, `/matchmake/reconnect/${first.room.roomId}`, {
    origin: HEADERS.origin,
    body: { game: 'tiny-game', version: '2.0.0', reconnectionToken: token, v: PROTOCOL_VERSION },
  });
  expect(mismatch.body).toContain('requires game version 1.0.0');
  const wrongGame = await post(port, `/matchmake/reconnect/${first.room.roomId}`, {
    origin: HEADERS.origin,
    body: { game: 'other-game', version: '1.0.0', reconnectionToken: token, v: PROTOCOL_VERSION },
  });
  expect(wrongGame.body).toContain('not found');
  const memory = new MemoryStorage();
  new SeatTokens(endpoint, 'tiny-game@1.0.0', memory).save(first.room.roomId, {
    sessionId: first.room.sessionId,
    token: first.room.reconnectionToken,
  });
  registerSerializer(SERIALIZER_ID, GameableClientSerializer);
  const events = { onText: () => undefined, onRows: () => undefined, onState: () => undefined };
  const wrong = createColyseusConnection({
    url: endpoint,
    game: 'tiny-game',
    version: '2.0.0',
    storage: memory,
    headers: HEADERS,
  });
  wrong.join({ name: 'wrong', room: first.room.roomId }, events);
  await waitFor(() => wrong.state === 'closed', 'cross-version reload refused');
  const resumed = createColyseusConnection({
    url: endpoint,
    game: 'tiny-game',
    version: '1.0.0',
    storage: memory,
    headers: HEADERS,
  });
  resumed.join({ name: 'same', room: first.room.roomId }, events);
  await waitFor(() => resumed.state === 'open', 'versioned client resume');
  expect(resumed.colyseusRoom?.sessionId).toBe(first.room.sessionId);
  const sdk = resumed.colyseusRoom;
  if (sdk === null) throw new Error('no resumed SDK room');
  sdk.reconnection.enabled = false;
  const nextToken = sdk.reconnectionToken;
  sdk.connection.close(4010);
  await waitFor(() => resumed.state === 'closed', 'resumed client drop');
  registerSerializer(SERIALIZER_ID, TestSerializer);
  await waitFor(
    () =>
      (matchMaker.getLocalRoomById(first.room.roomId) as GameableColyseusRoom).holdsSeat(
        nextToken.split(':')[1],
      ),
    'server holds resumed seat',
  );
  await first.reconnect(nextToken);
  expect((matchMaker.getLocalRoomById(first.room.roomId) as GameableColyseusRoom).version).toBe(
    '1.0.0',
  );
}, 30_000);

it('counts a downloading room against capacity and releases failed download/boot claims', async () => {
  held = true;
  fail = true;
  const pending = TestPlayer.create(endpoint, 'tiny-game', { version: '4.0.0' }, HEADERS);
  const failure = expect(pending).rejects.toThrow(/Cannot open tiny-game@4.0.0.*404/);
  await waitFor(() => release !== undefined, 'blocked download');
  expect(server.registry.size).toBe(3);
  await expect(TestPlayer.create(endpoint, 'catalog', {}, HEADERS)).rejects.toThrow(/capacity/);
  held = false;
  release?.();
  release = undefined;
  await failure;
  expect(server.registry.size).toBe(2);
  fail = false;
  for (let i = 0; i < 2; i++) {
    await expect(
      TestPlayer.create(endpoint, 'tiny-game', { version: '3.0.0' }, HEADERS),
    ).rejects.toThrow(/broken guest boot/);
    expect(server.registry.size).toBe(2);
    expect(server.health().ok).toBe(true);
  }
  const good = await TestPlayer.create(endpoint, 'tiny-game', { version: '2.0.0' }, HEADERS);
  expect(server.registry.size).toBe(3);
  await good.leave();
  await waitFor(() => server.registry.size === 2, 'good close');
  expect(players[1].replica.counts.rows).toBeGreaterThan(0);
}, 30_000);

it('refuses unpublished games for new, pinned, cached and room-id joins', async () => {
  const room = players[1].room;
  const reserved = await post(port, `/matchmake/joinById/${room.roomId}`, {
    origin: HEADERS.origin,
    body: { gameId: 'tiny-game', version: '2.0.0', v: PROTOCOL_VERSION },
  });
  expect(reserved.status).toBe(200);
  const reservation = JSON.parse(reserved.body) as { sessionId: string };
  unpublished = true;
  const before = requests.filter((path) => !path.endsWith('/live.json')).length;
  try {
    for (const version of [undefined, '1.0.0', '2.0.0']) {
      await expect(
        TestPlayer.joinOrCreate(endpoint, 'tiny-game', { version }, HEADERS),
      ).rejects.toThrow(/unavailable/);
    }
    await expect(
      TestPlayer.joinById(
        endpoint,
        players[1].room.roomId,
        { gameId: 'tiny-game', version: '2.0.0' },
        HEADERS,
      ),
    ).rejects.toThrow(/unavailable/);
    await expect(
      TestPlayer.join(endpoint, 'tiny-game', { code: players[1].room.roomId }, HEADERS),
    ).rejects.toThrow(/unavailable/);
    const reconnect = await post(port, `/matchmake/reconnect/${room.roomId}`, {
      origin: HEADERS.origin,
      body: { reconnectionToken: room.reconnectionToken.split(':')[1], v: PROTOCOL_VERSION },
    });
    expect(reconnect.body).toContain('unavailable');
    const socket = new URL(room.connection.url ?? '');
    socket.searchParams.set('sessionId', reservation.sessionId);
    expect(await upgradeStatus(port, socket.pathname + socket.search, HEADERS.origin)).toBe(403);
    socket.searchParams.set('reconnectionToken', room.reconnectionToken.split(':')[1]);
    socket.searchParams.set('v', String(PROTOCOL_VERSION));
    expect(await upgradeStatus(port, socket.pathname + socket.search, HEADERS.origin)).toBe(403);
    expect(requests.filter((path) => !path.endsWith('/live.json')).length).toBe(before);
  } finally {
    unpublished = false;
  }
}, 30_000);

it('wires --bundles into the CLI without startup downloads', async () => {
  await Promise.all(players.map((player) => player.leave()));
  await server.close();
  const before = requests.length;
  const handle = await cli.startServe(
    cli.resolveServeOptions(
      [
        '--bundles',
        base,
        '--bundle-cache',
        join(root, 'cli-cache'),
        '--port',
        '0',
        '--origins',
        HEADERS.origin,
      ],
      root,
      {},
    ),
  );
  try {
    expect(requests.length).toBe(before);
    const player = await TestPlayer.create(
      `ws://127.0.0.1:${String(handle.port)}`,
      'tiny-game',
      { version: '2.0.0' },
      HEADERS,
    );
    await waitFor(() => player.replica.counts.rows > 0, 'CLI guest');
    await player.leave();
  } finally {
    await handle.close();
  }
  const catalog = join(root, 'catalog');
  const dist = join(catalog, 'tiny/dist');
  const original = join(root, 'games/tiny-game/1.0.0');
  cpSync(join(original, 'guest'), join(dist, 'guest'), { recursive: true });
  mkdirSync(join(dist, 'server'), { recursive: true });
  const settings = JSON.parse(readFileSync(join(original, 'settings.json'), 'utf8')) as object;
  writeFileSync(join(dist, 'server/game.json'), JSON.stringify({ ...settings, name: 'tiny-game' }));
  cpSync(join(original, 'assets.json'), join(dist, 'server/assets.json'));
  const mixed = await cli.startServe(
    cli.resolveServeOptions(
      [
        '--games',
        catalog,
        '--bundles',
        base,
        '--bundle-cache',
        join(root, 'mixed-cache'),
        '--port',
        '0',
        '--origins',
        HEADERS.origin,
      ],
      root,
      {},
    ),
  );
  const fetched = requests.length;
  try {
    const player = await TestPlayer.create(
      `ws://127.0.0.1:${String(mixed.port)}`,
      'tiny-game',
      {},
      HEADERS,
    );
    await waitFor(() => player.replica.counts.rows > 0, 'catalog guest alongside bundle storage');
    expect(requests.length).toBe(fetched);
    await player.leave();
  } finally {
    await mixed.close();
  }
}, 30_000);
