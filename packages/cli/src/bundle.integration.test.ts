import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

import { validateBundleDirectory } from '@gameable/bundle/node';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { createSandbox } from '@gameable/wasm-host';

import { installRuntimeGame } from './testing/installRuntimeGame.js';

import { main } from './cli.js';

it.runIf(process.env.GAMEABLE_BOUNDARY === '1')(
  'bundles tiny-game, relocates and boots its inventoried guest',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bundle-command-'));
    const fixture = fileURLToPath(new URL('../../../fixtures/tiny-game', import.meta.url));
    const game = mkdtempSync(fileURLToPath(new URL('../../../.bundle-game-', import.meta.url)));
    try {
      await installRuntimeGame(game, fixture);
      const args = ['bundle', '--id', 'tiny-game', '--version', '1.0.0', '--out', dir];
      expect(await main(args, game)).toBe(0);
      const original = join(dir, 'games/tiny-game/1.0.0');
      const before = readFileSync(join(original, 'manifest.json'), 'utf8');
      expect(await main(args, game)).toBe(1);
      expect(readFileSync(join(original, 'manifest.json'), 'utf8')).toBe(before);
      const bundle = join(dir, 'relocated');
      renameSync(original, bundle);
      const manifest = validateBundleDirectory(bundle);
      expect(manifest.engine).toEqual(
        JSON.parse(
          readFileSync(join(game, 'node_modules/gameable/runtime-composition.json'), 'utf8'),
        ),
      );
      expect(
        manifest.files
          .filter((f) => f.path.startsWith('guest/'))
          .map((f) => f.path.slice(6))
          .sort(),
      ).toEqual(
        readdirSync(join(bundle, 'guest'), { recursive: true, encoding: 'utf8' })
          .filter((path) => statSync(join(bundle, 'guest', path)).isFile())
          .map((path) => path.replaceAll('\\', '/'))
          .sort(),
      );
      const settings = JSON.parse(readFileSync(join(bundle, manifest.settings), 'utf8')) as {
        world: { maxEntities: number };
      };
      expect(settings.world.maxEntities).toBe(512);
      const assets = JSON.parse(readFileSync(join(bundle, manifest.assets), 'utf8')) as {
        baseUrl?: string;
        assets: { src: string; collider?: { src: string } }[];
      };
      expect(assets.baseUrl).toBeUndefined();
      expect(assets.assets.length).toBeGreaterThan(0);
      for (const asset of assets.assets) {
        expect(manifest.files.some((f) => f.path === asset.src)).toBe(true);
        if (asset.collider)
          expect(manifest.files.some((f) => f.path === asset.collider?.src)).toBe(true);
      }
      const sandbox = await createSandbox({
        mode: 'wasm',
        guestModuleUrl: pathToFileURL(join(bundle, manifest.guest.entry)).href,
        getCoreBytes: (path) =>
          Promise.resolve(new Uint8Array(readFileSync(join(bundle, 'guest', path)))),
        getCoreModule: async (path) =>
          WebAssembly.compile(readFileSync(join(bundle, 'guest', path))),
        host: createMockHost({ strictAssets: false }),
      });
      try {
        sandbox.init(createGameConfig({}));
        const output = sandbox.tick(createFrameInput({ frame: 0 }));
        expect(sandbox.dead).toBe(false);
        expect(output.commands.filter((c) => c.tag === 'spawn')).toHaveLength(4);
      } finally {
        sandbox.shutdown();
      }
      console.log(
        `tiny-game bundle: ${String(manifest.files.length)} hashed files; guest booted and emitted 4 spawns`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(game, { recursive: true, force: true });
    }
  },
  600_000,
);
