import type { GameplayPart } from './steps';

/**
 * Module-import registrations shared by init and snapshot composition. Parts must
 * keep per-guest state themselves; registration survives init and Wizer snapshots.
 * Register dependencies first so restore runs in dependency order.
 *
 * @example registerGameplayPart('inventory', inventoryRuntime);
 */
export const gameplayParts = new Map<string, GameplayPart>();

/**
 * Register a named runtime part once when its module is imported.
 *
 * @param name Stable snapshot key, unique across libraries.
 * @param part Per-guest lifecycle implementation.
 * @example registerGameplayPart('inventory', inventoryRuntime);
 */
export function registerGameplayPart(name: string, part: GameplayPart): void {
  if (gameplayParts.has(name)) throw new Error(`Duplicate gameplay part: ${name}`);
  gameplayParts.set(name, part);
}
