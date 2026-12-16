import type { GameContext } from '../../../defineGame';
import type { RaceProgress } from '../../../gameplay/circuit/types';
import { actors } from '../../query';
import { resetVehicle, vehicleMovementOf } from '../components/vehicleMovement';

/**
 * Reset an existing vehicle after circuit placement; preserve lap state and occupancy fallback pose.
 *
 * @param ctx Frame context.
 * @param racer Borrowed race progress.
 * @example resetCircuitVehicle(ctx, racer);
 */
export function resetCircuitVehicle(ctx: GameContext, racer: Readonly<RaceProgress>): void {
  const pawn = actors.of(racer.entity);
  if (!pawn || !vehicleMovementOf(pawn)) return;
  resetVehicle(ctx, pawn, pawn.position, 2 * Math.atan2(pawn.rotation.y, pawn.rotation.w));
}
