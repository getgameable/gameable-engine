import type { GameContext } from '../../../defineGame';
import type { NavGrid } from '../../../nav/types';
import type { ActorHandle } from '../../types';
import { aiState, type AIState, type AITarget } from './aiState';
import { pathReachesTarget } from './navPathQuery';
import type { NavigationLinkReached } from './AIController';
import { navigationOf, navigationReady } from './navigation';

const buffers = new WeakMap<
  ActorHandle,
  {
    path: Float32Array;
    grid: NavGrid | null;
    restored: boolean;
    flags: Uint8Array;
    revision: number;
    event: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } };
  }
>();

/**
 * Allocate query storage only on spawn/restore; the serialized path remains JSON-safe.
 *
 * @param ai Actor that owns the saved request and query scratch.
 * @param restored Whether buffers are being rebuilt after snapshot restore.
 * @example preparePath(ai);
 */
export function preparePath(ai: ActorHandle, restored = false): void {
  if (!restored || !ai.state.navPathFlags) ai.state.navPathFlags = new Array<number>(256).fill(0);
  buffers.set(ai, {
    path: new Float32Array(768),
    flags: new Uint8Array(256),
    revision: navigationOf()?.revision ?? -1,
    event: { from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 } },
    grid: navigationOf(),
    restored,
  });
}

/**
 * Select the next waypoint into caller-owned scratch; false means no usable path.
 * Actor targets replan only after both half a second and sufficient target displacement.
 *
 * @param ai Actor that owns the saved request and query scratch.
 * @param pawn Actor following the request.
 * @param ctx Current frame context.
 * @param out Caller-owned next waypoint.
 * @param state Saved request; defaults to the AI controller request.
 * @param tolerance Waypoint arrival tolerance in metres.
 * @param exactEndpoint Steer directly to the requested goal from the final visible waypoint.
 * @returns Whether a usable route exists.
 * @example const reachable = pathTarget(ai, pawn, ctx, scratch);
 */
export function pathTarget(
  ai: ActorHandle,
  pawn: ActorHandle,
  ctx: GameContext,
  out: AITarget,
  state: AIState = aiState(ai),
  tolerance = pawn.state.floatingMovement ? 0.1 : 1e-5,
  exactEndpoint = false,
): boolean {
  const grid = navigationOf();
  out.x = state.target.x;
  out.y = state.target.y;
  out.z = state.target.z;
  if (!grid) return true;
  if (!navigationReady()) {
    out.x = pawn.position.x;
    out.y = pawn.position.y;
    out.z = pawn.position.z;
    return true;
  }
  const buffer = buffers.get(ai);
  if (!buffer) throw new Error('AI navigation path storage was not prepared');
  if (buffer.restored) {
    buffer.grid = grid;
    buffer.revision = grid.revision;
    buffer.restored = false;
  }
  const flags = ai.state.navPathFlags as number[];
  state.pathTime += ctx.dt;
  const moved = Math.hypot(state.target.x - state.pathEndX, state.target.z - state.pathEndZ);
  const p = pawn.position;
  const next = Math.min(state.pathIndex, state.pathCount - 1) * 3;
  const obstructed =
    state.pathCount > 0 && !grid.lineOfSight(p.x, p.z, state.path[next], state.path[next + 2]);
  if (
    buffer.grid !== grid ||
    buffer.revision !== grid.revision ||
    !state.pathCount ||
    obstructed ||
    (state.pathTime >= 0.5 && (!state.target.entity || moved > state.radius))
  ) {
    buffer.grid = grid;
    buffer.revision = grid.revision;
    state.pathTime = 0;
    state.pathCount = grid.findPath(
      p.x,
      p.z,
      state.target.x,
      state.target.z,
      buffer.path,
      buffer.flags,
    );
    state.pathIndex =
      state.pathCount > 1 && grid.lineOfSight(p.x, p.z, buffer.path[3], buffer.path[5]) ? 1 : 0;
    if (!pathReachesTarget(grid, buffer.path, state.pathCount, state.target, state.radius))
      return false;
    const end = (state.pathCount - 1) * 3;
    state.pathEndX = buffer.path[end];
    state.pathEndZ = buffer.path[end + 2];
    for (let i = 0; i < state.pathCount; i++) flags[i] = buffer.flags[i];
    for (let i = 0; i < state.pathCount * 3; i++) state.path[i] = buffer.path[i];
  }
  while (state.pathIndex < state.pathCount) {
    const i = state.pathIndex * 3;
    const p = pawn.position;
    if (Math.hypot(state.path[i] - p.x, state.path[i + 2] - p.z) > tolerance) break;
    if (flags[state.pathIndex] === 1 && state.pathIndex + 1 < state.pathCount) {
      const event = buffer.event;
      event.from.x = state.path[i];
      event.from.y = state.path[i + 1];
      event.from.z = state.path[i + 2];
      event.to.x = state.path[i + 3];
      event.to.y = state.path[i + 4];
      event.to.z = state.path[i + 5];
      pawn.setPosition(ctx, event.to);
      state.pathIndex += 2;
      (
        ai.class.spec as { onNavigationLinkReached?: NavigationLinkReached }
      ).onNavigationLinkReached?.(ai, event, ctx);
      // End this movement step at the landing point. A callback may stop or replace
      // the request; next frame follows that request with no stale steering impulse.
      out.x = event.to.x;
      out.y = event.to.y;
      out.z = event.to.z;
      return true;
    }
    if (
      state.pathIndex + 1 < state.pathCount &&
      !grid.lineOfSight(p.x, p.z, state.path[i + 3], state.path[i + 5])
    )
      break;
    state.pathIndex++;
  }
  if (
    exactEndpoint &&
    state.pathIndex >= state.pathCount - 1 &&
    grid.lineOfSight(pawn.position.x, pawn.position.z, out.x, out.z)
  )
    return true;
  if (state.pathIndex < state.pathCount) {
    const i = state.pathIndex * 3;
    out.x = state.path[i];
    out.y = state.path[i + 1];
    out.z = state.path[i + 2];
  } else if (!grid.lineOfSight(p.x, p.z, out.x, out.z)) return false;
  return true;
}
