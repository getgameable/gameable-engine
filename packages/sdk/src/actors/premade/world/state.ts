import { entityRemoving } from '../../../gameplay/hooks';
import type { GameContext } from '../../../defineGame';
import { getMaxEntities } from '../../../ecs';
import type { ActorHandle, DamageInfo } from '../../types';
import type { Vec3 } from '../../../types';
import type { TriggerHandlers } from './onTrigger';
interface WorldState {
  spawnTag: string;
  capsuleRadius: number;
  capsuleHalfHeight: number;
  autoKillHeight: number | undefined;
  fellReported: Uint8Array;
  nonfiniteReported: Uint8Array;
  fallWarningFrame: Float64Array;
  noStartReported: boolean;
  damageInfo: Map<number, DamageInfo>;
  checkpoints: Map<number, { position: Vec3; yaw: number }>;
  timers: Map<number, Float64Array>;
  listeners: Map<string, (TriggerHandlers | undefined)[]>;
}
const states = new WeakMap<object, WorldState>();
/**
 * Per-run world actor bookkeeping. Created during init, never shared across guests.
 *
 * @param ctx Current context.
 * @returns World actor tables.
 * @example const state = worldState(ctx);
 */
export function worldState(ctx: Pick<GameContext, 'world'>): WorldState {
  let state = states.get(ctx.world);
  if (!state) {
    state = {
      spawnTag: '',
      capsuleRadius: 0.5,
      capsuleHalfHeight: 0.5,
      autoKillHeight: undefined,
      fellReported: new Uint8Array(getMaxEntities()),
      nonfiniteReported: new Uint8Array(getMaxEntities()),
      fallWarningFrame: new Float64Array(getMaxEntities()).fill(-1),
      noStartReported: false,
      damageInfo: new Map(),
      checkpoints: new Map(),
      timers: new Map(),
      listeners: new Map(),
    };
    states.set(ctx.world, state);
  }
  return state;
}
/**
 * Allocate a volume's interval counters during construction.
 *
 * @param ctx Current context.
 * @param actor Volume actor.
 * @example prepareTimers(ctx, self);
 */
export function prepareTimers(ctx: GameContext, actor: ActorHandle): void {
  const timers = new Float64Array(getMaxEntities());
  timers.fill(-1);
  worldState(ctx).timers.set(actor.entity, timers);
  worldState(ctx).damageInfo.set(actor.entity, { causer: actor });
}

/**
 * Forget checkpoint and interval membership before an entity id can be recycled.
 *
 * @param world Current ECS world.
 * @param entity Removed entity.
 * @example forgetWorldEntity(ctx.world, entity);
 */
export function forgetWorldEntity(world: object, entity: number): void {
  const state = states.get(world);
  if (!state) return;
  state.checkpoints.delete(entity);
  state.fellReported[entity] = 0;
  state.nonfiniteReported[entity] = 0;
  state.fallWarningFrame[entity] = -1;
  state.timers.delete(entity);
  state.damageInfo.delete(entity);
  for (const timers of state.timers.values()) timers[entity] = -1;
}

entityRemoving.push(forgetWorldEntity);
