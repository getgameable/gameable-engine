/** Compatibility composition for applications using gameable/host/features. */
import type { FeatureTable } from '@gameable/core';
import { characterFeature, type CharacterFeatureOptions } from '@gameable/character/features';
import { multiplayerFeature, type MultiplayerFeatureOptions } from '@gameable/rooms/features';
import { vfxFeature, type VfxFeatureOptions } from '@gameable/vfx/features';

/**
 * Page-owned options for the compatibility feature table.
 *
 * @example
 * ```ts
 * import type { ClientFeatureOverrides } from 'gameable/host/features';
 * const options: ClientFeatureOverrides = { characters: { motion: false } };
 * console.log(options.characters?.motion);
 * ```
 */
export interface ClientFeatureOverrides {
  characters?: CharacterFeatureOptions;
  multiplayer?: MultiplayerFeatureOptions;
  vfx?: VfxFeatureOptions;
}

/**
 * Assemble the standard browser features at the umbrella's application boundary.
 *
 * @param overrides Page-owned feature options.
 * @returns Lazy character, multiplayer and vfx loaders.
 *
 * @example
 * ```ts
 * import { clientFeatures } from 'gameable/host/features';
 * const table = clientFeatures();
 * console.log(Object.keys(table));
 * ```
 */
export function clientFeatures(overrides: ClientFeatureOverrides = {}): FeatureTable {
  return {
    characters: characterFeature(overrides.characters),
    multiplayer: multiplayerFeature(overrides.multiplayer),
    vfx: vfxFeature(overrides.vfx),
  };
}

export { listPublicRooms } from '@gameable/rooms/features';
