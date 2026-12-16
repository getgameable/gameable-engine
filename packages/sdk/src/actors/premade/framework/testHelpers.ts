import { createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame, type GameSpec } from '../../../defineGame';
import { createGuest } from '../../../runtime';

/**
 * Boot a solo or authority guest without stepping it.
 *
 * @param spec
 * @param role
 * @example const { guest } = bootFramework({});
 */
export function bootFramework(spec: GameSpec, role: 'solo' | 'authority' | 'client' = 'solo') {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({ ...spec, world: { maxEntities: 128, ...spec.world } }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role, maxPlayers: 4 } }) }));
  return { guest, host };
}
/**
 * Shared origin for framework tests.
 *
 * @example spawnActor(ctx, GameMode, { position: origin });
 */
export const origin = Object.freeze({ x: 0, y: 0, z: 0 });
