import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, expect, it } from 'vitest';
import { createColyseusConnection } from '@gameable/rooms/client';
import { parseServerText } from '@gameable/net';
import { createMatchModel } from 'gameable/presentation';
import raceSettings from '../../race-modular/settings.json';
import { installRuntimeGame } from '../../../packages/cli/src/testing/installRuntimeGame';
import { bundleCommand } from '../../../packages/cli/src/commands/bundle';
import { resolveServeOptions } from '../../../packages/cli/src/serve/options';
import { startServe } from '../../../packages/cli/src/serve/startServe';
import { TestReplica } from '../../../packages/rooms/src/server/testing/TestReplica';
import { waitFor } from '../../../packages/rooms/src/server/testing/testServer';
import { buildPlayer } from '../scripts/build.mjs';
import { resolveBundle } from './loader';
import { loadPlayerData, onlineRoomOptions, settingsPlan } from './settings';

it.runIf(process.env.GAMEABLE_BOUNDARY === '1')(
  'runs the compiled modular race through the resolver and worker with twelve seats, late join, rejoin and carry',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'online-bundles-'));
    const storage = join(root, 'storage');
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
        upstream.write(
          `${req.method} ${req.url!.slice(prefix.length)} HTTP/${req.httpVersion}\r\n`,
        );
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
      // Keep source identical; shorten only authored round timings and put one seat
      // on a carrier so the network assertion needs no debug import or teleport.
      const fixture = await mkdtemp(fileURLToPath(new URL('../../.race-online-', import.meta.url)));
      try {
        await installRuntimeGame(
          fixture,
          fileURLToPath(new URL('../../race-modular', import.meta.url)),
          runtime.composition,
        );
        const settings = structuredClone(raceSettings);
        Object.assign(settings.gameplay.match, {
          loadingSeconds: 10,
          limitSeconds: 15,
          resultsSeconds: 1,
        });
        settings.gameplay.spawns[0] = [0, 3.15, -34.5];
        await writeFile(join(fixture, 'settings.json'), JSON.stringify(settings));
        expect(
          await bundleCommand(
            ['--id', 'race', '--slug', 'race', '--version', '1.0.0', '--out', storage],
            fixture,
          ),
        ).toBe(0);
      } finally {
        await rm(fixture, { recursive: true, force: true });
      }
      await writeFile(join(storage, 'games/race/live.json'), '{"version":"1.0.0"}');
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
            '--trust-proxy',
            '1',
            '--origins',
            base.slice(0, -1),
          ],
          root,
          {},
        ),
      );
      expect(requests).toEqual([]); // Storage is loaded on first join.
      const replicas: TestReplica[] = [];
      const models: ReturnType<typeof createMatchModel>[] = [];
      async function joinSeat(name: string, room?: string) {
        const resolved = await resolveBundle(base, 'race');
        assert(resolved.kind === 'bundle');
        expect(resolved.manifest.slug).toBe('race');
        expect(resolved.manifest.version).toBe('1.0.0');
        const data = await loadPlayerData(base, 'race', resolved.manifest);
        expect(settingsPlan(data.settings, 'online').multiplayer).toBe(true);
        expect(data.settings.maxPlayers).toBe(12);
        const intent = onlineRoomOptions(data.manifest, {
          roomsUrl: new URL(prefix, base).href,
          ...(room ? { roomCode: room } : {}),
        });
        const link = createColyseusConnection({
          ...intent,
          url: intent.url!,
          headers: { origin: base.slice(0, -1), 'x-forwarded-for': `192.0.2.${links.length + 1}` },
          storage: null,
          deviceStorage: null,
          locks: null,
        });
        links.push(link);
        const replica = new TestReplica();
        const model = createMatchModel('race');
        replicas.push(replica);
        models.push(model);
        link.join(
          { name, ...(room ? { room } : {}) },
          {
            onText(text) {
              const frame = parseServerText(text);
              if (frame?.t === 'welcome') replica.welcome(text);
              else replica.text(text);
              if (frame?.t === 'cmd')
                for (const command of frame.commands)
                  if (command.tag === 'set-player-hud' && command.val.player === replica.player)
                    model.set(command.val.hud);
            },
            onRows: (bytes) => replica.rows(bytes),
            onState: () => undefined,
          },
        );
        await waitFor(() => link.state === 'open' || link.state === 'closed', name, 30_000);
        expect(link.state).toBe('open');
        await waitFor(
          () => model.current !== null && replica.entity > 0,
          `${name} HUD/spawn`,
          30_000,
        );
        return link;
      }
      const first = await joinSeat('Racer 0');
      const code = first.room!;
      for (let i = 1; i < 12; i++) await joinSeat(`Racer ${i}`, code);
      await waitFor(() => models[0].current?.roster.length === 12, 'twelve seats');
      expect(new Set(replicas.map((replica) => replica.player)).size).toBe(12);
      expect(new Set(replicas.map((replica) => replica.entity)).size).toBe(12);
      expect(links.every((link) => link.room === code)).toBe(true);
      // Capacity is enforced by the bundle's settings in the real worker room.
      const full = createColyseusConnection({
        game: 'race',
        version: '1.0.0',
        url: new URL(prefix, base).href,
        headers: { origin: base.slice(0, -1), 'x-forwarded-for': `192.0.2.${links.length + 1}` },
        storage: null,
        deviceStorage: null,
        locks: null,
      });
      links.push(full);
      full.join({ name: 'Overflow', room: code }, { onText() {}, onRows() {}, onState() {} });
      await waitFor(() => full.state === 'closed', 'capacity refused');
      const send = (index: number, name: string, payload: unknown = null) =>
        links[index].sendText(JSON.stringify({ t: 'msg', name, payload }));
      for (let i = 0; i < 12; i++) send(i, 'race-ready');
      await waitFor(() => models[0].current?.phase === 'loading', 'ready barrier');
      const round = models[0].current!.round;
      for (let i = 0; i < 12; i++) send(i, 'race-loaded', { round });
      await waitFor(() => models[0].current?.phase === 'countdown', 'loaded barrier');
      await waitFor(() => models[0].current?.phase === 'racing', 'match starts');
      expect(models[0].current!.roster.filter((seat) => !seat.spectator)).toHaveLength(12);
      links[11].leave();
      await waitFor(() => models[0].current?.roster.length === 11, 'seat vacated');
      const late = await joinSeat('Late spectator', code);
      const lateIndex = models.length - 1;
      await waitFor(
        () =>
          models[lateIndex].current?.roster.some(
            (seat) => seat.seat === replicas[lateIndex].player && seat.spectator,
          ) === true,
        'late join spectates',
      );
      expect(late.room).toBe(code);
      // Reconnect the actual socket; a welcome must retain the authority seat/entity.
      const identity = [replicas[0].player, replicas[0].entity];
      const welcomes = replicas[0].welcomes;
      first.reconnect('race-test');
      await waitFor(
        () => replicas[0].welcomes > welcomes && first.state === 'open',
        'seat rejoin',
        30_000,
      );
      expect([replicas[0].player, replicas[0].entity]).toEqual(identity);
      const player = replicas[0].entity;
      const carrier = [...replicas[0].names].find(([, name]) => name === 'obstacle-1')?.[0];
      expect(carrier).toBeDefined();
      await waitFor(
        () => replicas[0].rowEntities.has(player) && replicas[0].rowEntities.has(carrier!),
        'carry rows',
      );
      const x = replicas[0].seen(player)[0];
      const platformX = replicas[0].seen(carrier!)[0];
      await waitFor(
        () => Math.abs(replicas[0].seen(carrier!)[0] - platformX) > 0.3,
        'moving carrier',
      );
      const shift = replicas[0].seen(carrier!)[0] - platformX;
      expect(replicas[0].seen(player)[0] - x).toBeCloseTo(shift, 1);
      expect(replicas[0].seen(player)[2]).toBeCloseTo(-34.5, 1);
      await waitFor(() => models[0].current?.phase === 'results', 'match results', 30_000);
      await waitFor(() => models[0].current?.phase === 'lobby', 'next lobby', 10_000);
      expect(models[0].current!.round).toBe(round);
      expect(models[0].current!.roster).toHaveLength(12);
      expect(replicas.every((replica) => replica.errors.length === 0)).toBe(true);
      expect(requests).toContain('/games/race/1.0.0/manifest.json');
      expect(requests.some((path) => path.endsWith('.wasm'))).toBe(true);
      expect(requests.some((path) => path.startsWith(`${prefix}/matchmake/`))).toBe(true);
    } finally {
      for (const link of links) link.leave();
      await rooms?.close();
      server.closeAllConnections();
      if (server.listening) await new Promise<void>((done) => server.close(() => done()));
      await rm(root, { recursive: true, force: true });
    }
  },
  600_000,
);
