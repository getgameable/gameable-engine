import type { AssetManifest } from '@gameable/assets';
import type { Engine } from '@gameable/core';

/**
 * Show the game's world splats (a `splat` asset tagged `world`, as the templates' arenas are).
 * A game's own page does this itself (`engine.get('splat').add('env.arena')`); a published game
 * runs on this player, whose page is not the game's, so the player does it for every game.
 * @example
 * await showWorldSplats(engine, { version: 1, assets: [{ id: 'env.arena', type: 'splat', src: 'arena.spz', tags: ['world'] }] });
 */
export async function showWorldSplats(engine: Engine, manifest: AssetManifest): Promise<string[]> {
  const ids = manifest.assets
    .filter((entry) => entry.type === 'splat' && entry.tags?.includes('world'))
    .map((entry) => entry.id);
  for (const id of ids) {
    await engine.assets.load(id);
    engine.get('splat').add(id);
  }
  return ids;
}
