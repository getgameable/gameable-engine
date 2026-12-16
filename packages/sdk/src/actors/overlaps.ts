import type { GameContext } from '../defineGame';
import { Transform as T } from '../ecs';
import { actorState, type ActorState } from './state';
import type { ActorHandle } from './types';

/**
 * Test a world point against a component in local space, including capsule caps.
 *
 * @param state Actor runtime tables.
 * @param volume Trigger volume index.
 * @param entity ECS entity id.
 * @param includeUnbegun Include markers created during init before their first actor step.
 * @returns Whether the point is inside the shape.
 * @example const inside = containsActorPoint(state, volume, entity);
 */
export function containsActorPoint(
  state: ActorState,
  volume: number,
  entity: number,
  includeUnbegun = false,
): boolean {
  const e = state.volumes[volume];
  const actor = state.byEntity.get(e);
  if (
    !actor?.alive ||
    (!includeUnbegun && !actor.begun) ||
    actor.pending ||
    actor.entity === entity
  )
    return false;
  const other = state.byEntity.get(entity);
  if (other && ((!includeUnbegun && !other.begun) || other.pending)) return false;
  let name = '';
  for (let i = 0; i < actor.class.order.length; i++) {
    const key = actor.class.order[i];
    if (actor.components[key] === e) {
      name = key;
      break;
    }
  }
  const shape = actor.class.spec.components[name];
  const dims = (actor.shapes[name] as readonly number[] | undefined) ?? shape.dims;
  if (!dims || !T.sx[e] || !T.sy[e] || !T.sz[e]) return false;
  // Inverse unit-quaternion rotation, followed by inverse scale.
  const dx = T.x[entity] - T.x[e],
    dy = T.y[entity] - T.y[e],
    dz = T.z[entity] - T.z[e];
  const qx = -T.qx[e],
    qy = -T.qy[e],
    qz = -T.qz[e],
    qw = T.qw[e];
  const tx = 2 * (qy * dz - qz * dy),
    ty = 2 * (qz * dx - qx * dz),
    tz = 2 * (qx * dy - qy * dx);
  const x = (dx + qw * tx + qy * tz - qz * ty) / T.sx[e];
  let y = (dy + qw * ty + qz * tx - qx * tz) / T.sy[e];
  const z = (dz + qw * tz + qx * ty - qy * tx) / T.sz[e];
  if (shape.kind === 'box')
    return Math.abs(x) <= dims[0] && Math.abs(y) <= dims[1] && Math.abs(z) <= dims[2];
  if (shape.kind === 'capsule') y -= Math.max(-dims[1], Math.min(dims[1], y));
  return x * x + y * y + z * z <= dims[0] * dims[0];
}
/**
 * Dispatch a trigger transition to its owning class in trigger order.
 *
 * @param state Actor runtime tables.
 * @param ctx Current game context.
 * @param volume Trigger volume index.
 * @param entity ECS entity id.
 * @param enter True for entry, false for exit.
 * @example overlapEvent(state, ctx, volume, entity, true);
 */
export function overlapEvent(
  state: ActorState,
  ctx: GameContext,
  volume: number,
  entity: number,
  enter: boolean,
): void {
  const actor = state.byEntity.get(state.volumes[volume]);
  if (!actor?.alive || !actor.begun) return;
  const other = state.byEntity.get(entity) ?? entity;
  if (enter) actor.class.spec.onBeginOverlap?.(actor, other, ctx);
  else actor.class.spec.onEndOverlap?.(actor, other, ctx);
}

/**
 * Test an entity point against an actor's overlap shapes, including rotation and scale.
 *
 * @param actor Volume actor.
 * @param entity Entity to test.
 * @returns True when any overlap shape contains the point.
 * @example const inside = actorContains(volume, ctx.player);
 */
export function actorContains(actor: ActorHandle, entity: number): boolean {
  const state = actorState(false);
  if (!state) return false;
  for (let v = 0; v < state.volumes.length; v++)
    if (
      state.byEntity.get(state.volumes[v]) === actor &&
      containsActorPoint(state, v, entity, true)
    )
      return true;
  return false;
}
