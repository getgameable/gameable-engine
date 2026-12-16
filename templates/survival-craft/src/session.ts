/** Game-owned feature configuration and room catalog name for the packaged host. */
import type { FeatureTable } from 'gameable/core';
import { catalogName, type PageRoomOptions } from 'gameable/net/page';
import { characterFeature } from 'gameable/character/features';
import { vfxFeature } from 'gameable/vfx/features';
import { multiplayerFeature } from 'gameable/rooms/features';

// Read at build time: Vite inlines this one field, not the whole file.
import { name as packageName } from '../package.json';

/**
 * This game's name in the room server's catalog: `package.json`'s name
 * without its scope. `gameable serve` registers the game under the same rule
 * (`catalogName` in `gameable/net/page`), so rename the package, not this.
 */
export const GAME_NAME = catalogName(packageName);

/**
 * The features this page can load; the game's `features` pick from them. The
 * head offset is only used by the `?gnm=1` guide: a splat head has to be told
 * where the neck is, a skinned rig brings its own.
 *
 * @param multiplayer The room the page chose (`chooseRoom`), when multiplayer is on.
 * @returns The table for `resolveFeatures`.
 */
export function pageFeatures(multiplayer?: PageRoomOptions): FeatureTable {
  return {
    characters: characterFeature({ headOffset: [0, 0.78, 0] }),
    multiplayer: multiplayerFeature(multiplayer),
    vfx: vfxFeature(),
  };
}
