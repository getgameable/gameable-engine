import {
  respawnPlayer,
  launchCharacter,
  stopMovementImmediately,
  type GameContext,
} from 'gameable';
import { round } from './state';
const still = { x: 0, y: 0, z: 0 };
/** Lose one life and return to the last checkpoint with contact immunity.
 * @example hurt(ctx);
 */
export function hurt(ctx: GameContext): void {
  if (round.immune > 0 || round.won || round.lives <= 0) return;
  round.lives--;
  round.immune = 1.5;
  round.jumps = 0;
  if (round.lives > 0) respawnPlayer(ctx, ctx.player);
  stopMovementImmediately(ctx.player);
  launchCharacter(ctx.player, still, true, true);
}
