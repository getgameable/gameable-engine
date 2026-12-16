import type { GameContext } from '../../defineGame';
import type { Vec3 } from '../../types';
import { navigationOf, navigationReady } from '../../actors/premade/framework/navigation';
import { pathReachesTarget } from '../../actors/premade/framework/navPathQuery';

/**
 * Caller-owned path preview, with world-space endpoint and budget marker.
 *
 * @example const result: PathPreview = { count: 0, length: 0, reachable: false, endX: 0, endZ: 0, budgetX: 0, budgetZ: 0, withinBudget: false };
 */
export interface PathPreview {
  count: number;
  length: number;
  reachable: boolean;
  endX: number;
  endZ: number;
  budgetX: number;
  budgetZ: number;
  withinBudget: boolean;
}

/**
 * Total three-dimensional distance of count packed XYZ points.
 *
 * @param path Packed XYZ path buffer.
 * @param count Number of points to measure.
 * @returns Total segment length in metres.
 * @example const length = pathLength(new Float32Array([0, 0, 0, 3, 0, 4]), 2);
 */
export function pathLength(path: Float32Array, count: number): number {
  let length = 0;
  count = Math.min(Math.max(0, Math.floor(count)), Math.floor(path.length / 3));
  for (let i = 3; i < count * 3; i += 3)
    length += Math.hypot(
      path[i] - path[i - 3],
      path[i + 1] - path[i - 2],
      path[i + 2] - path[i - 1],
    );
  return length;
}

/**
 * Write the point at clamped distance d; an empty path writes the origin.
 *
 * @param path Packed XYZ path buffer.
 * @param count Number of path points.
 * @param d Distance in metres from the first point.
 * @param out Caller-owned result vector.
 * @returns The supplied result vector.
 * @example pointAlongPath(path, count, 2, marker);
 */
export function pointAlongPath(path: Float32Array, count: number, d: number, out: Vec3): Vec3 {
  count = Math.min(Math.max(0, Math.floor(count)), Math.floor(path.length / 3));
  out.x = count ? path[0] : 0;
  out.y = count ? path[1] : 0;
  out.z = count ? path[2] : 0;
  d = Math.max(0, d);
  for (let i = 3; i < count * 3; i += 3) {
    const dx = path[i] - out.x,
      dy = path[i + 1] - out.y,
      dz = path[i + 2] - out.z;
    const length = Math.hypot(dx, dy, dz);
    if (d < length) {
      const t = d / length;
      out.x += dx * t;
      out.y += dy * t;
      out.z += dz * t;
      return out;
    }
    out.x = path[i];
    out.y = path[i + 1];
    out.z = path[i + 2];
    d -= length;
  }
  return out;
}

const marker = { x: 0, y: 0, z: 0 };
/**
 * Query navigation into caller-owned storage, or a straight segment without bounds.
 * Unready navigation, unreachable goals and truncated paths report reachable=false.
 * Budgets are metres (negative budgets clamp to zero); no query allocations.
 *
 * @param _ctx Current game context.
 * @param from World-space starting point.
 * @param to World-space destination.
 * @param out Caller-owned packed XYZ path storage.
 * @param result Caller-owned preview result.
 * @param opts Preview options.
 * @param opts.budget Movement budget in metres (default Infinity).
 * @returns The supplied preview result.
 * @example previewPath(ctx, start, goal, path, result, { budget: 5 });
 */
export function previewPath(
  _ctx: GameContext,
  from: Vec3,
  to: Vec3,
  out: Float32Array,
  result: PathPreview,
  opts?: { budget?: number },
): PathPreview {
  const grid = navigationOf();
  let count = 0,
    reachable = false;
  if (grid && navigationReady()) {
    count = grid.findPath(from.x, from.z, to.x, to.z, out);
    reachable = pathReachesTarget(grid, out, count, to, 0);
  } else if (!grid && out.length >= 6) {
    out[0] = from.x;
    out[1] = from.y;
    out[2] = from.z;
    out[3] = to.x;
    out[4] = to.y;
    out[5] = to.z;
    count = 2;
    reachable = true;
  }
  const budget = Math.max(0, opts?.budget ?? Infinity);
  result.count = count;
  result.length = pathLength(out, count);
  result.reachable = reachable;
  const end = (count - 1) * 3;
  result.endX = count ? out[end] : from.x;
  result.endZ = count ? out[end + 2] : from.z;
  pointAlongPath(out, count, budget, marker);
  result.budgetX = count ? marker.x : from.x;
  result.budgetZ = count ? marker.z : from.z;
  result.withinBudget = reachable && result.length <= budget;
  return result;
}
