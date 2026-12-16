import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics } from '@gameable/physics-jolt';
import {
  createSandbox,
  createServerAdapter,
  createServerHost,
  applyOutput,
} from '@gameable/wasm-host/server';
import { createFrameInput, createGameConfig } from '@gameable/test-harness';
import { bundleCommand } from '../../../packages/cli/src/commands/bundle';
import { HttpBundleResolver } from '../../../packages/cli/src/serve/bundleResolver';
import { buildPlayer } from '../scripts/build.mjs';
import { bootPinnedPlayer } from './frameBoot';
import { resolveBundle } from './loader';
import { bundleGuest, loadPlayerData, settingsPlan } from './settings';
import { installRuntimeGame } from '../../../packages/cli/src/testing/installRuntimeGame';

it('builds a runtime and tiny-game bundle, resolves over HTTP and boots the downloaded guest with settings physics', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gameable-player-'));
  const storage = join(root, 'storage');
  const repository = fileURLToPath(new URL('../../../', import.meta.url));
  const game = await mkdtemp(join(repository, '.storage-game-'));
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname);
    requests.push(path);
    const target = resolve(storage, `.${path}`);
    if (!target.startsWith(storage + sep)) {
      res.writeHead(403).end();
      return;
    }
    void readFile(target)
      .then((bytes) => {
        res.setHeader(
          'Content-Type',
          path.endsWith('.wasm')
            ? 'application/wasm'
            : path.endsWith('.js')
              ? 'text/javascript'
              : 'application/json',
        );
        res.end(bytes);
      })
      .catch(() => res.writeHead(404).end());
  });
  try {
    const runtime = await buildPlayer(storage);
    const fixture = fileURLToPath(new URL('../../../fixtures/tiny-game', import.meta.url));
    await installRuntimeGame(game, fixture, runtime.composition);
    expect(
      await bundleCommand(['--id', 'tiny-game', '--version', '1.0.0', '--out', storage], game),
    ).toBe(0);
    const builtManifest = JSON.parse(
      await readFile(join(storage, 'games/tiny-game/1.0.0/manifest.json'), 'utf8'),
    ) as { engine: { compositionId: string } };
    expect(builtManifest.engine.compositionId).toBe(runtime.engineDir.split(/[\\/]/).at(-1));
    await mkdir(join(storage, 'games/tiny-game'), { recursive: true });
    await writeFile(join(storage, 'games/tiny-game/live.json'), '{"version":"1.0.0"}');
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No HTTP address');
    const base = `http://127.0.0.1:${address.port}/`;
    const { playerUrl } = await resolveBundle(base, 'tiny-game');
    const frame = new URL('frame.html', playerUrl);
    frame.hash = new URLSearchParams({
      game: 'tiny-game',
      version: '1.0.0',
      mode: 'solo',
    }).toString();
    expect((await fetch(frame)).ok).toBe(true);
    expect((await fetch(new URL('frame.js', frame))).ok).toBe(true);
    expect((await fetch(new URL('frame.css', frame))).ok).toBe(true);
    await bootPinnedPlayer({
      frameHref: frame.href,
      mount: {} as HTMLElement,
      importPlayer: async (url) => {
        // Renderer cannot boot in Node. Verify the actual published runtime, then
        // run the same settings/guest acquisition with real headless host modules.
        const response = await fetch(url);
        expect(response.ok).toBe(true);
        expect((await response.text()).length).toBeGreaterThan(1000);
        expect(url).toBe(`${base}engine/${runtime.composition.compositionId}/player.js`);
        return {
          start: async (options) => {
            expect(options.mode).toBe('solo');
            const data = await loadPlayerData(base, options.gameId, options.manifest);
            expect(settingsPlan(data.settings, 'solo').physics).toBe(true);
            expect(data.assets.baseUrl).toBe(`${base}games/tiny-game/1.0.0/`);
            const browserGuest = bundleGuest(data.bundleUrl, data.manifest);
            const cache = await new HttpBundleResolver(base, join(root, 'cache')).fetchBundle(
              'tiny-game',
              data.manifest.version,
            );
            const engine = await createHeadlessEngine({
              manifest: data.assets,
              modules: [physics(data.settings.physics)],
            });
            const adapter = createServerAdapter(engine.get('physics'));
            const sandbox = await createSandbox({
              mode: 'wasm',
              guestModuleUrl: pathToFileURL(join(cache, data.manifest.guest.entry)).href,
              getCoreModule: browserGuest.getCoreModule,
              getCoreBytes: browserGuest.getCoreBytes,
              host: createServerHost(engine.get('physics'), engine.assets, adapter),
            });
            try {
              sandbox.init(createGameConfig({}));
              const output = sandbox.tick(createFrameInput({ frame: 0 }));
              expect(sandbox.dead).toBe(false);
              expect(output.commands.filter((c) => c.tag === 'spawn')).toHaveLength(4);
              applyOutput(adapter, output);
              expect(engine.modules.get('physics')).toBeDefined();
              engine.step(0);
              engine.step(1000 / 60);
            } finally {
              sandbox.shutdown();
              await engine.dispose();
            }
            return { dispose: () => undefined };
          },
        };
      },
    });
    expect(requests.some((path) => path.endsWith('.wasm'))).toBe(true);
    const version = (await (
      await fetch(`${base}engine/${runtime.composition.compositionId}/composition.json`)
    ).json()) as { compositionId: string };
    expect(version.compositionId).toBe(runtime.composition.compositionId);
    // No collider/visual decoding here: fixture assets are LFS pointers in CI.
    // Browser coverage must still verify WebGPU, input/audio, feature rendering,
    // level decoding, online matchmaking and teardown in a real canvas.
  } finally {
    server.closeAllConnections();
    if (server.listening)
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    await rm(root, { recursive: true, force: true });
    await rm(game, { recursive: true, force: true });
  }
}, 600_000);
