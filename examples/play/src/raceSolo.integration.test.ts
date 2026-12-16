import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { createNetClient } from 'gameable/net/client';
import { startPlaySolo } from 'gameable/net/solo';
import { createMatchModel, matchView, createSessionLifetime } from 'gameable/presentation';
import { installRuntimeGame } from '../../../packages/cli/src/testing/installRuntimeGame';
import { bundleCommand } from '../../../packages/cli/src/commands/bundle';
import { bundleGuest, loadPlayerData, settingsPlan } from './settings';

it.runIf(process.env.GAMEABLE_BOUNDARY === '1')(
  'bundles the script-only race and runs the generic player solo settings/guest/HUD path',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'race-player-'));
    const game = await mkdtemp(fileURLToPath(new URL('../../.race-player-', import.meta.url)));
    const server = createServer((req, res) => {
      const path = resolve(root, `.${new URL(req.url!, 'http://localhost').pathname}`);
      if (!path.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      void readFile(path)
        .then((bytes) => res.end(bytes))
        .catch(() => res.writeHead(404).end());
    });
    let solo: Awaited<ReturnType<typeof startPlaySolo>> | undefined;
    let net: ReturnType<typeof createNetClient> | undefined;
    let session: ReturnType<typeof createSessionLifetime> | undefined;
    try {
      const fixture = fileURLToPath(new URL('../../race-modular', import.meta.url));
      await installRuntimeGame(game, fixture);
      expect(
        await bundleCommand(['--id', 'race-modular', '--version', '1.0.0', '--out', root], game),
      ).toBe(0);
      const bundleDir = join(root, 'games/race-modular/1.0.0');
      const manifest: unknown = JSON.parse(
        await readFile(join(bundleDir, 'manifest.json'), 'utf8'),
      );
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing test HTTP address');
      const base = `http://127.0.0.1:${address.port}/`;
      const data = await loadPlayerData(base, 'race-modular', manifest);
      const plan = settingsPlan(data.settings, 'solo');
      const browserGuest = bundleGuest(data.bundleUrl, data.manifest);
      // Node cannot import http: JS. Import the identical inventoried local entry;
      // fetch and compile its core wasm with the generic browser loader.
      solo = await startPlaySolo({
        guest: {
          ...browserGuest,
          guestModuleUrl: pathToFileURL(join(bundleDir, data.manifest.guest.entry)).href,
        },
        definition: plan.definition,
        manifest: data.assets,
        physicsOptions: data.settings.physics,
      });
      net = createNetClient(solo.connection, {
        name: 'Solo',
        maxPlayers: data.settings.maxPlayers,
      });
      const store = createMatchModel(data.settings.ui!.hud!.source);
      session = createSessionLifetime({
        timeoutSeconds: 90,
        character: () => 'failed',
        send: (name, payload) => net!.send(name, payload),
      });
      net.start();
      await wait(0);
      const phases = new Set<string>();
      const views: string[] = [];
      let readied = false;
      for (let frame = 0; frame < 12_500; frame++) {
        solo.step(1);
        await wait(0);
        net.drainCommands((command) => {
          if (command.tag === 'set-player-hud' && command.val.player === net!.localPlayer)
            store.set(command.val.hud);
        });
        // Drain rows even though this test has no GPU drawing sink.
        net.drainRows({
          position: new Float32Array(3),
          rotation: new Float32Array(4),
          scale: new Float32Array(3),
          row() {},
        });
        session.frame(store.current);
        if (!store.current) continue;
        phases.add(store.current.phase);
        const view = matchView(store.current, data.settings.ui!.hud!);
        if (!views.includes(view.rows[0])) views.push(view.rows[0]);
        if (!readied && store.current.phase === 'lobby') {
          session.ready();
          readied = true;
        }
        if (store.current.phase === 'results') break;
      }
      expect(net.state).toBe('joined');
      expect([...phases]).toEqual(['lobby', 'loading', 'countdown', 'racing', 'results']);
      expect(views).toContain('Racing');
      expect(views).toContain('Results');
      expect(solo.game!.sandbox.dead).toBe(false);
      expect(store.current!.roster).toHaveLength(1);
      expect(store.current!.roster[0].spectator).toBe(false);
    } finally {
      session?.dispose();
      net?.leave();
      await solo?.stop();
      await new Promise<void>((done) => server.close(() => done()));
      await rm(root, { recursive: true, force: true });
      await rm(game, { recursive: true, force: true });
    }
  },
  600_000,
);
