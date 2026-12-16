import { services } from './services';
import type { GameContext } from '../../../defineGame';

/** Checkpoints share the world group's store, which `respawnPlayer` and KillHeight honour. */
export { respawnPointOf, setRespawnPoint } from '../world/respawnPlayer';

/**
 * Initialize respawn services from actor construction.
 *
 * @param ctx Current guest context.
 * @example prepareRespawn(ctx);
 */
export function prepareRespawn(ctx: GameContext): void {
  services(ctx);
}
