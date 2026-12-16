import { createGameConfig, createMockHost, simulate } from '@gameable/test-harness';
import type { GameSpec, GameContext } from '../../../defineGame';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { prefab } from '../../../prefab';
import { configureGameplayActors } from './services';
import type { Inventory } from '../../../gameplay/inventory';

export const origin = { x: 0, y: 0, z: 0 };
/**
 * Drive all actor actions from init or a fixed-step system.
 *
 * @param spec Game hooks and systems.
 * @param options Component or service configuration.
 * @param options.inventory Shared inventory whose owners are player seats.
 * @param options.host Mock host configuration.
 * @param options.authority Run a two-seat authority.
 * @param options.client Run with client authority rules.
 * @param options.player Whether to spawn a solo player.
 * @returns An initialized guest, mock host, context and simulation driver.
 * @example const env = boot({}); env.run(2);
 */
export function boot(
  spec: GameSpec,
  options: {
    inventory?: Inventory;
    host?: Parameters<typeof createMockHost>[0];
    client?: boolean;
    authority?: boolean;
    player?: boolean;
  } = {},
) {
  let context!: GameContext;
  const host = createMockHost(options.host);
  const guest = createGuest(
    host,
    defineGame({
      ...spec,
      world: { maxEntities: 128, ...spec.world },
      player:
        options.player === false ? undefined : (spec.player ?? { prefab: prefab({ health: 100 }) }),
      init(ctx) {
        context = ctx;
        configureGameplayActors(ctx, { inventory: options.inventory });
        spec.init?.(ctx);
      },
    }),
  );
  guest.init(
    createGameConfig({
      options: options.authority
        ? JSON.stringify({ net: { role: 'authority', maxPlayers: 2 } })
        : options.client
          ? JSON.stringify({ net: { role: 'client', localPlayer: 0, maxPlayers: 2 } })
          : undefined,
    }),
  );
  return {
    guest,
    host,
    get ctx() {
      return context;
    },
    run(frames = 1) {
      return simulate(guest, { frames });
    },
  };
}
