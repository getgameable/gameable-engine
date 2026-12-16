import type { GameContext } from '../../../defineGame';
import { getMaxEntities } from '../../../ecs';
import type { Vec3 } from '../../../types';
import type { ActorHandle } from '../../types';

const KEY = 'vehicle:grip';
interface Grip {
  sources: (string | number | null)[];
  scales: number[];
  until: number[];
}
/**
 * Prepare snapshot-safe, reusable source slots at chassis creation.
 *
 * @param pawn Vehicle pawn.
 */
export function prepareVehicleGrip(pawn: ActorHandle): void {
  const count = getMaxEntities();
  pawn.state[KEY] = {
    sources: new Array<string | number | null>(count).fill(null),
    scales: new Array<number>(count).fill(1),
    until: new Array<number>(count).fill(0),
  } satisfies Grip;
}
/**
 * Read and expire sources without allocating; called by the movement component.
 *
 * @param ctx Frame context.
 * @param pawn Vehicle pawn.
 * @returns Minimum unexpired grip multiplier.
 */
export function effectiveVehicleGrip(ctx: GameContext, pawn: ActorHandle): number {
  const state = pawn.state[KEY] as Grip | undefined;
  let scale = 1;
  if (state)
    for (let i = 0; i < state.sources.length; i++) {
      if (state.sources[i] === null) continue;
      if (state.until[i] <= ctx.elapsed) state.sources[i] = null;
      else scale = Math.min(scale, state.scales[i]);
    }
  return scale;
}
/**
 * Apply a world-space impulse at a world-space chassis point, imparting linear motion and spin.
 * Authority/solo only; dead actors and non-vehicles are ignored. No damage is applied.
 *
 * @param ctx Frame context.
 * @param pawn Vehicle pawn.
 * @param impulse Newton-seconds along world axes.
 * @param point World application point; offset it from the centre to impart spin.
 * @example applyVehicleImpulse(ctx, car, { x: 2000, y: 0, z: -4000 }, hit.point);
 */
export function applyVehicleImpulse(
  ctx: GameContext,
  pawn: ActorHandle,
  impulse: Vec3,
  point: Vec3,
): void {
  if (ctx.net.role === 'client' || !pawn.alive || !pawn.state[KEY]) return;
  if (
    !Number.isFinite(impulse.x) ||
    !Number.isFinite(impulse.y) ||
    !Number.isFinite(impulse.z) ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(point.z)
  )
    throw new Error('Vehicle impulse and point must be finite');
  ctx.physics.applyImpulse(pawn.entity, impulse.x, impulse.y, impulse.z, point.x, point.y, point.z);
}
/**
 * Set/refresh one grip source until absolute simulated seconds (`ctx.elapsed`).
 * Scales are clamped to [0,1]; concurrent sources combine by minimum. Expired sources
 * are reusable. Each chassis preallocates world.maxEntities source slots at creation.
 * Authority/solo only; reset and respawn clear every source.
 *
 * @param ctx Frame context.
 * @param pawn Vehicle pawn.
 * @param sourceId Stable identifier unique to the effect source.
 * @param scale Grip multiplier.
 * @param until Absolute expiry in simulated seconds.
 * @example setVehicleGrip(ctx, car, 'rocket', 0.3, ctx.elapsed + 0.6);
 */
export function setVehicleGrip(
  ctx: GameContext,
  pawn: ActorHandle,
  sourceId: string | number,
  scale: number,
  until: number,
): void {
  if (ctx.net.role === 'client' || !pawn.alive) return;
  const state = pawn.state[KEY] as Grip | undefined;
  if (!state) return;
  if (
    !Number.isFinite(scale) ||
    !Number.isFinite(until) ||
    (typeof sourceId === 'number' && !Number.isFinite(sourceId))
  )
    throw new Error('Vehicle grip source, scale and expiry must be finite');
  effectiveVehicleGrip(ctx, pawn);
  let free = -1;
  for (let i = 0; i < state.sources.length; i++) {
    if (state.sources[i] === sourceId) {
      free = i;
      break;
    }
    if (free < 0 && state.sources[i] === null) free = i;
  }
  if (free < 0) throw new Error('Vehicle grip source capacity exceeded');
  state.sources[free] = until > ctx.elapsed ? sourceId : null;
  state.scales[free] = Math.max(0, Math.min(1, scale));
  state.until[free] = until;
}
/**
 * Remove one grip source, or all sources when sourceId is omitted. Authority/solo only.
 *
 * @param ctx Frame context.
 * @param pawn Vehicle pawn.
 * @param sourceId Source to clear; omit to clear all.
 * @example clearVehicleGrip(ctx, car, 'rocket');
 */
export function clearVehicleGrip(
  ctx: GameContext,
  pawn: ActorHandle,
  sourceId?: string | number,
): void {
  if (ctx.net.role === 'client' || !pawn.alive) return;
  const state = pawn.state[KEY] as Grip | undefined;
  if (!state) return;
  for (let i = 0; i < state.sources.length; i++)
    if (sourceId === undefined || state.sources[i] === sourceId) state.sources[i] = null;
}
