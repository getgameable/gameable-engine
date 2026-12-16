import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { createColyseusConnection } from '@gameable/rooms/client';
import { encodeInput, INPUT_FRAME_BYTES, parseServerText } from '@gameable/net';
import { createInputState } from '@gameable/test-harness';
import { bundleCommand } from '../../../packages/cli/src/commands/bundle';
import { resolveServeOptions } from '../../../packages/cli/src/serve/options';
import { startServe } from '../../../packages/cli/src/serve/startServe';
import { TestReplica } from '../../../packages/rooms/src/server/testing/TestReplica';
import { waitFor } from '../../../packages/rooms/src/server/testing/testServer';
import { buildPlayer } from '../scripts/build.mjs';
import { bootPinnedPlayer } from './frameBoot';
import { resolveBundle } from './loader';
import { loadPlayerData, onlineRoomOptions, settingsPlan } from './settings';
import { installRuntimeGame } from '../../../packages/cli/src/testing/installRuntimeGame';

it('joins a published multiplayer bundle through /services/rooms with pinned versions and identical entity rows', async () => {
  const root = await mkdtemp(join(tmpdir(), 'online-bundles-'));
  const storage = join(root, 'storage');
  const repository = fileURLToPath(new URL('../../../', import.meta.url));
  const games = await mkdtemp(join(repository, '.online-games-'));
  const requests: string[] = [];
  const links: ReturnType<typeof createColyseusConnection>[] = [];
  let rooms: Awaited<ReturnType<typeof startServe>> | undefined;
  const prefix = '/services/rooms';
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname;
    requests.push(path);
    if (path.startsWith(`${prefix}/`)) {
      const upstream = request(
        {
          host: '127.0.0.1',
          port: rooms!.port,
          method: req.method,
          path: req.url!.slice(prefix.length),
          headers: req.headers,
        },
        (reply) => {
          res.writeHead(reply.statusCode!, reply.headers);
          reply.pipe(res);
        },
      );
      upstream.on('error', () => res.writeHead(502).end());
      req.pipe(upstream);
      return;
    }
    const target = resolve(storage, `.${decodeURIComponent(path)}`);
    if (!target.startsWith(storage + sep)) {
      res.writeHead(403).end();
      return;
    }
    void readFile(target)
      .then((bytes) => res.end(bytes))
      .catch(() => res.writeHead(404).end());
  });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith(`${prefix}/`)) {
      socket.destroy();
      return;
    }
    const upstream = connect(rooms!.port, '127.0.0.1', () => {
      upstream.write(`${req.method} ${req.url!.slice(prefix.length)} HTTP/${req.httpVersion}\r\n`);
      for (let i = 0; i < req.rawHeaders.length; i += 2)
        upstream.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`);
      upstream.write('\r\n');
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  try {
    const runtime = await buildPlayer(storage);
    for (const game of ['tiny-game', 'arena-game']) {
      const fixture = fileURLToPath(new URL(`../../../fixtures/${game}`, import.meta.url));
      const gameDir = join(games, game);
      await installRuntimeGame(gameDir, fixture, runtime.composition);
      expect(
        await bundleCommand(['--id', game, '--version', '1.0.0', '--out', storage], gameDir),
      ).toBe(0);
      await mkdir(join(storage, 'games', game), { recursive: true });
      await writeFile(join(storage, 'games', game, 'live.json'), '{"version":"1.0.0"}');
    }
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No HTTP address');
    const base = `http://127.0.0.1:${address.port}/`;
    rooms = await startServe(
      resolveServeOptions(
        [
          '--bundles',
          base,
          '--bundle-cache',
          join(root, 'cache'),
          '--port',
          '0',
          '--origins',
          base.slice(0, -1),
        ],
        root,
        {},
      ),
    );
    expect(requests).toEqual([]); // Storage is loaded on first join.
    const replicas: TestReplica[] = [];
    for (let i = 0; i < 2; i++) {
      const { playerUrl } = await resolveBundle(base, 'arena-game');
      const frame = new URL('frame.html', playerUrl);
      frame.hash = new URLSearchParams({
        game: 'arena-game',
        version: '1.0.0',
        mode: 'online',
        rooms: new URL('/services/rooms', base).href,
      }).toString();
      await bootPinnedPlayer({
        frameHref: frame.href,
        mount: {} as HTMLElement,
        importPlayer: async (url) => {
          expect((await fetch(url)).ok).toBe(true);
          return {
            start: async (options) => {
              expect(options.mode).toBe('online');
              const data = await loadPlayerData(base, options.gameId, options.manifest);
              expect(settingsPlan(data.settings, options.mode).multiplayer).toBe(true);
              const intent = onlineRoomOptions(data.manifest, options);
              expect(intent.version).toBe('1.0.0');
              const link = createColyseusConnection({
                ...intent,
                url: intent.url!,
                headers: { origin: base.slice(0, -1) },
                storage: null,
                deviceStorage: null,
                locks: null,
              });
              links.push(link);
              const replica = new TestReplica();
              replicas.push(replica);
              link.join(
                { name: `Player ${i}` },
                {
                  onText: (text) =>
                    parseServerText(text)?.t === 'welcome'
                      ? replica.welcome(text)
                      : replica.text(text),
                  onRows: (bytes) => replica.rows(bytes),
                  onState: () => undefined,
                },
              );
              await waitFor(
                () => link.state === 'open' || link.state === 'closed',
                'bundle join',
                30_000,
              );
              expect(link.state).toBe('open');
              return { dispose: () => undefined };
            },
          };
        },
      });
    }
    expect(links[0].room).toBe(links[1].room);
    const [a, b] = replicas;
    await waitFor(() => a.entity > 0 && b.entity > 0, 'player spawn commands', 30_000);
    expect(a.entity).not.toBe(b.entity);
    expect(a.entity).toBeGreaterThan(0);
    expect(b.entity).toBeGreaterThan(0);
    const input = createInputState();
    const snapshot = {
      ...input.keys,
      mods: input.mods,
      mouse: input.mouse,
      focused: true,
      control: { yaw: 0, pitch: 0, moveX: 1, moveY: 0, spawn: 0 },
    };
    const packet = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
    let seq = 0;
    const send = () => {
      const length = encodeInput(packet, ++seq, snapshot);
      for (const link of links) link.sendInput(new Uint8Array(packet.buffer, 0, length));
    };
    const movement = setInterval(send, 30);
    try {
      await waitFor(
        () =>
          [a, b].every(
            (replica) => replica.rowEntities.has(a.entity) && replica.rowEntities.has(b.entity),
          ),
        'both players replicated',
        30_000,
      );
    } finally {
      clearInterval(movement);
      snapshot.control.moveX = 0;
      send();
    }
    await waitFor(
      () =>
        [a.entity, b.entity].every(
          (entity) => a.seen(entity)[0] > 0 && a.seen(entity)[0] === b.seen(entity)[0],
        ),
      'matching stopped positions',
      20_000,
    );
    expect([...a.rowEntities].sort()).toEqual([...b.rowEntities].sort());
    expect([...a.entities.entries()]).toEqual([...b.entities.entries()]);
    // Two loader reads plus publication checks during each matchmaking/admission.
    // Those checks honor unpublishing while the room still uses the pinned bundle.
    expect(requests.filter((path) => path.endsWith('/live.json'))).toHaveLength(6);
    expect(requests).toContain('/games/arena-game/1.0.0/manifest.json');
    expect(requests.some((path) => path.endsWith('.wasm'))).toBe(true);
    expect(requests.some((path) => path.startsWith('/services/rooms/matchmake/'))).toBe(true);
    const unknown = createColyseusConnection({
      game: 'arena-game',
      version: '9.9.9',
      url: new URL(prefix, base).href,
      headers: { origin: base.slice(0, -1) },
      storage: null,
      deviceStorage: null,
      locks: null,
    });
    links.push(unknown);
    unknown.join(
      { name: 'Unknown version' },
      { onText: () => undefined, onRows: () => undefined, onState: () => undefined },
    );
    await waitFor(() => unknown.state === 'closed', 'unknown bundle refused');
    expect(unknown.room).toBeNull();
    expect(requests).toContain('/games/arena-game/9.9.9/manifest.json');
    expect(links.slice(0, 2).every((link) => link.state === 'open')).toBe(true);
  } finally {
    for (const link of links) link.leave();
    await rooms?.close();
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    await rm(root, { recursive: true, force: true });
    await rm(games, { recursive: true, force: true });
  }
}, 600_000);
