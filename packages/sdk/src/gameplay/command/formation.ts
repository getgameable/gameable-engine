import type { Vec3 } from '../../types';
import type { GameContext } from '../../defineGame';
import { simpleMoveTo } from './moves';

/**
 * Write a centred grid slot, front (+Z) row first, rotated about +Y by yaw radians.
 * Rows contain ceil(sqrt(n)) slots; the final partial row is centred separately.
 * Invalid indices and empty formations write zero. No allocations.
 *
 * @param i Zero-based slot index.
 * @param n Number of formation members.
 * @param spacing Distance between slots in metres.
 * @param yaw Facing in radians about +Y.
 * @param out Caller-owned offset vector.
 * @returns The supplied offset vector.
 * @example formationSlot(0, 4, 2, 0, offset);
 */
export function formationSlot(i: number, n: number, spacing: number, yaw: number, out: Vec3): Vec3 {
  out.x = out.y = out.z = 0;
  if (i < 0 || i >= n || !Number.isInteger(i) || !Number.isInteger(n)) return out;
  const columns = Math.ceil(Math.sqrt(n)),
    rows = Math.ceil(n / columns);
  const row = Math.floor(i / columns),
    width = Math.min(columns, n - row * columns);
  const x = ((i % columns) - (width - 1) / 2) * spacing;
  const z = ((rows - 1) / 2 - row) * spacing;
  const sin = Math.sin(yaw),
    cos = Math.cos(yaw);
  out.x = x * cos + z * sin;
  out.z = z * cos - x * sin;
  return out;
}
const destination = { x: 0, y: 0, z: 0 };
const moveOptions = { acceptanceRadius: 0.1 };
/**
 * Order selected pawns to a world-aligned grid around target (default spacing 1.5m).
 * Targets are copied into each pawn's request; the supplied selection is not retained.
 *
 * @param ctx Current game context.
 * @param pawns Selected character actor root entities.
 * @param target World-space formation centre.
 * @param opts Formation and arrival options.
 * @param opts.spacing Distance between slots in metres (default 1.5).
 * @param opts.acceptanceRadius Arrival distance in metres (default 0.1).
 * @example orderMove(ctx, selected.entities, goal, { spacing: 2 });
 */
export function orderMove(
  ctx: GameContext,
  pawns: readonly number[],
  target: Vec3,
  opts?: { spacing?: number; acceptanceRadius?: number },
): void {
  moveOptions.acceptanceRadius = opts?.acceptanceRadius ?? 0.1;
  for (let i = 0; i < pawns.length; i++) {
    formationSlot(i, pawns.length, opts?.spacing ?? 1.5, 0, destination);
    destination.x += target.x;
    destination.y += target.y;
    destination.z += target.z;
    simpleMoveTo(ctx, pawns[i], destination, moveOptions);
  }
}
