import type { NavGrid } from '../../../nav/types';
import type { Vec3 } from '../../../types';

/**
 * Reject snapped unreachable goals and truncated paths consistently for moves and previews.
 *
 * @param grid Navigation grid that produced the path.
 * @param path Packed XYZ query result.
 * @param count Number of query points.
 * @param target Requested world-space destination.
 * @param radius Permitted arrival distance in metres.
 * @returns Whether the query reaches a walkable destination.
 * @example const reachable = pathReachesTarget(grid, path, count, target, 0.1);
 */
export function pathReachesTarget(
  grid: NavGrid,
  path: Float32Array,
  count: number,
  target: Vec3,
  radius: number,
): boolean {
  if (!count || !grid.isWalkable(target.x, target.z)) return false;
  const end = (count - 1) * 3;
  return (
    Math.hypot(path[end] - target.x, path[end + 2] - target.z) <=
    Math.max(radius, grid.cellSize * Math.SQRT2)
  );
}
