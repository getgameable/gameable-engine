import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { createSandbox, type Sandbox } from 'gameable/host';
import { createMockHost, createGameConfig, createFrameInput } from 'gameable/test';
import { installRuntimeGame } from '../../../packages/cli/src/testing/installRuntimeGame';
import { bundleCommand } from '../../../packages/cli/src/commands/bundle';
import { bundleGuest, loadPlayerData, settingsPlan } from './settings';

it.runIf(process.env.GAMEABLE_BOUNDARY === '1')(
  'bundles blank without a page and boots the common player solo path',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'blank-player-'));
    const game = await mkdtemp(
      fileURLToPath(new URL('../../../templates/.blank-player-', import.meta.url)),
    );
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
    let sandbox: Sandbox | undefined;
    try {
      const fixture = fileURLToPath(new URL('../../../templates/blank', import.meta.url));
      await installRuntimeGame(game, fixture);
      expect(
        await bundleCommand(['--id', 'blank-game', '--version', '1.0.0', '--out', root], game),
      ).toBe(0);
      const bundleDir = join(root, 'games/blank-game/1.0.0');
      const manifest: unknown = JSON.parse(
        await readFile(join(bundleDir, 'manifest.json'), 'utf8'),
      );
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing HTTP address');
      const data = await loadPlayerData(
        `http://127.0.0.1:${address.port}/`,
        'blank-game',
        manifest,
      );
      const plan = settingsPlan(data.settings, 'solo');
      expect(data.assets.assets).toEqual([]);
      expect(data.manifest.files.some((file) => file.path.endsWith('.html'))).toBe(false);
      // Single-player games use the guest directly in the common player;
      // multiplayer games use startPlaySolo's in-page authority instead.
      expect(plan.multiplayer).toBe(false);
      sandbox = await createSandbox({
        mode: 'wasm',
        ...bundleGuest(data.bundleUrl, data.manifest),
        guestModuleUrl: pathToFileURL(join(bundleDir, data.manifest.guest.entry)).href,
        host: createMockHost(),
      });
      sandbox.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
      let title: unknown;
      for (let frame = 0; frame < 120; frame++) {
        const output = sandbox.tick(createFrameInput({ frame }));
        if (output.hud) title = JSON.parse(output.hud) as unknown;
      }
      expect(sandbox.dead).toBe(false);
      expect(title).toEqual({ text: { title: 'Blank game' } });
    } finally {
      sandbox?.shutdown();
      await new Promise<void>((done) => server.close(() => done()));
      await rm(root, { recursive: true, force: true });
      await rm(game, { recursive: true, force: true });
    }
  },
  600_000,
);
