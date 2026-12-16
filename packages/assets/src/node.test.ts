import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { resolvePackagedAssetPath } from './node.js';

/** A game directory inside this repository: its node_modules see the asset packages. */
const GAME = fileURLToPath(new URL('../../../templates/race', import.meta.url));

/**
 * A game as `npm install` leaves it: only the published `gameable` package,
 * which ships both packs in its one `assets/` folder, and no `@gameable/*`.
 */
function npmInstalledGame(): string {
  const game = mkdtempSync(join(tmpdir(), 'gameable-npm-game-'));
  const pkg = join(game, 'node_modules', 'gameable');
  mkdirSync(join(pkg, 'assets'), { recursive: true });
  writeFileSync(join(game, 'package.json'), JSON.stringify({ name: 'collect', type: 'module' }));
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({ name: 'gameable', type: 'module', exports: { './assets/*': './assets/*' } }),
  );
  writeFileSync(join(pkg, 'assets', 'arena.collider.bin'), '');
  writeFileSync(join(pkg, 'assets', 'aosrig_v0.glb'), '');
  return game;
}

describe('resolvePackagedAssetPath', () => {
  it('resolves @placeholder/ and @aosrig/ to files inside the installed packages', () => {
    const collider = resolvePackagedAssetPath('@placeholder/arena.collider.bin', GAME);
    expect(collider.replaceAll('\\', '/')).toMatch(/\/assets\/arena\.collider\.bin$/);
    expect(existsSync(collider)).toBe(true);
    const rig = resolvePackagedAssetPath('@aosrig/aosrig_v0.glb', GAME);
    expect(rig.replaceAll('\\', '/')).toMatch(/\/assets\/aosrig_v0\.glb$/);
    expect(existsSync(rig)).toBe(true);
  });

  it("resolves them from the published gameable package's assets/ in an npm-installed game", () => {
    const game = npmInstalledGame();
    try {
      const at = (src: string) => resolvePackagedAssetPath(src, game).replaceAll('\\', '/');
      expect(at('@placeholder/arena.collider.bin')).toMatch(/\/node_modules\/gameable\/assets\/arena\.collider\.bin$/);
      expect(at('@aosrig/aosrig_v0.glb')).toMatch(/\/node_modules\/gameable\/assets\/aosrig_v0\.glb$/);
      expect(() => at('@placeholder/nope.bin')).toThrow(/gameable\/assets\/nope\.bin or @gameable\/assets-placeholder/);
    } finally {
      rmSync(game, { recursive: true, force: true });
    }
  });

  it("resolves any other relative src into the game's public/ folder, as the page serves it", () => {
    const at = resolvePackagedAssetPath('/models/hero.glb', GAME).replaceAll('\\', '/');
    expect(at).toBe(`${GAME.replaceAll('\\', '/')}/public/models/hero.glb`);
    expect(resolvePackagedAssetPath('levels/a.bin', GAME).replaceAll('\\', '/')).toMatch(/\/public\/levels\/a\.bin$/);
  });

  it('refuses a packaged file that does not exist, and an absolute URL', () => {
    expect(() => resolvePackagedAssetPath('@placeholder/nope.bin', GAME)).toThrow(/@placeholder\/nope\.bin/);
    expect(() => resolvePackagedAssetPath('https://cdn.example/a.bin', GAME)).toThrow(/not a file/);
  });
});
