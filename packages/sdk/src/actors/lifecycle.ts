import { releaseSpawn } from '../spawnBudget';
import { LiveActor } from './handle';
import type { GameContext } from '../defineGame';
import {
  Player,
  Transform,
  commitRemovals,
  registerQuery,
  entityExists,
  hasComponent,
} from '../ecs';
import { stepActorAttachments } from './attachment';
import { beforeActorSteps, afterActorSteps, afterAttachmentSteps } from './stepHooks';
import { noteDamage } from './damageAttribution';
import { actorState, type AnyActor } from './state';
import { guardActorCallback, finishActorTick } from './actorGuard';
import type { ActorHandle, DamageInfo, EndPlayReason } from './types';

const EMPTY_DAMAGE_INFO: DamageInfo = Object.freeze({});
const PLAYER_TERMS = [Player, Transform];
/**
 * Queue destruction inside an actor step, or complete it immediately outside one.
 *
 * @param ctx Current game context.
 * @param handle Actor to destroy.
 * @param reason Reason passed to endPlay.
 * @example destroyActor(ctx, actor, 'levelUnload');
 */
export function destroyActor(
  ctx: GameContext,
  handle: ActorHandle,
  reason: EndPlayReason = 'destroyed',
): void {
  const state = actorState();
  const actor = state.byEntity.get(handle.entity);
  if (actor !== handle || !actor.alive || actor.pending) return;
  actor.rememberTransform();
  actor.pending = reason;
  if (!state.stepping) finishDestroy(ctx, actor);
}
/**
 * Complete one actor destruction, guarding reentrant endPlay calls.
 *
 * @param ctx Current game context.
 * @param actor Actor runtime record.
 * @param notifyEndPlay Whether to notify gameplay; false when construction failed.
 * @example finishDestroy(ctx, actor);
 */
export function finishDestroy(ctx: GameContext, actor: AnyActor, notifyEndPlay = true): void {
  if (!actor.alive) return;
  const state = actorState();
  let componentError: Error | undefined;
  actor.rememberTransform();
  actor.alive = false;
  releaseSpawn(actor.entity);
  try {
    if (notifyEndPlay && ctx.net.role !== 'client')
      actor.class.spec.endPlay?.(actor, ctx, actor.pending ?? 'destroyed');
  } finally {
    if (state.watch[actor.entity]) {
      state.triggers.unwatch(actor.entity, ctx.net.role === 'client' ? undefined : ctx);
      state.watch[actor.entity] = 0;
    }
    for (let v = 0; v < state.volumes.length; v++) {
      if (state.byEntity.get(state.volumes[v]) !== actor) continue;
      state.triggers.remove(v);
      state.volumes[v] = 0;
    }
    // Detach surviving child actors, preserving their last world transform.
    state.links.forEach((link) => {
      if (state.byEntity.get(link.parent) === actor) state.links.delete(link.entity);
    });
    if (ctx.net.role !== 'client') {
      for (const key of actor.class.order) {
        try {
          actor.class.spec.components[key].destroy?.(actor, ctx, key);
        } catch (error) {
          componentError ??= error instanceof Error ? error : new Error(String(error));
        }
      }
    }
    for (const key of actor.class.order) {
      const e = actor.components[key];
      state.links.delete(e);
      state.byEntity.delete(e);
      ctx.despawn(e);
    }
    state.damage.forget(actor.entity);
    const slot = state.list.indexOf(actor);
    if (!state.stepping && slot >= 0) state.list.splice(slot, 1);
  }
  if (componentError) throw componentError;
}
/**
 * Actor lifecycle in fixed spawn order, before the game's own systems.
 *
 * @param ctx Current game context.
 * @example stepActors(ctx);
 */
export function stepActors(ctx: GameContext): void {
  const state = actorState(false);
  if (!state || state.list.length === 0) return;
  state.stepping = true;
  state.limit = state.list.length;
  const client = ctx.net.role === 'client';
  try {
    for (let i = 0; i < state.limit; i++) {
      const a = state.list[i];
      if (!actorCanTick(a)) continue;
      a.threwThisTick = false;
      if (a.begun) continue;
      a.begun = true;
      if (!client) guardActorCallback(a, ctx, 'beginPlay');
    }
    if (!client) for (let i = 0; i < beforeActorSteps.length; i++) beforeActorSteps[i](ctx);
    for (let i = 0; i < state.limit; i++) {
      const a = state.list[i];
      if (!actorCanTick(a)) continue;
      if (client) guardActorCallback(a, ctx, 'clientTick');
      else {
        for (let k = 0; k < a.class.order.length && actorCanTick(a); k++) {
          const key = a.class.order[k];
          guardActorCallback(a, ctx, 'step', key);
        }
        if (actorCanTick(a)) guardActorCallback(a, ctx, 'tick');
      }
      finishActorTick(a);
    }
    if (!client) {
      // Recompose before overlap tests so tick-authored moves affect this step.
      stepActorAttachments();
      for (let i = 0; i < afterAttachmentSteps.length; i++) afterAttachmentSteps[i](ctx);
      if (!state.playerQuery) state.playerQuery = registerQuery(ctx.world, PLAYER_TERMS);
      commitRemovals(ctx.world);
      // Player entities may leave without going through destroyActor.
      for (let e = 1; e < state.watch.length; e++) {
        if (!state.watch[e]) continue;
        const actor = state.byEntity.get(e);
        if (
          !entityExists(ctx.world, e) ||
          (!actor?.class.spec.overlaps && !isPlayerEntity(ctx, e))
        ) {
          state.triggers.unwatch(e, ctx);
          state.watch[e] = 0;
        }
      }
      const players = state.playerQuery.dense;
      for (let i = 0; i < players.length; i++) {
        const e = players[i];
        if (!state.watch[e]) {
          state.triggers.watch(e);
          state.watch[e] = 1;
        }
      }
      // Declared players participate without changing their prefab's ECS tags.
      watchPlayer(ctx.player, state, ctx);
      for (let i = 0; i < ctx.players.list.length; i++)
        watchPlayer(ctx.players.list[i].entity, state, ctx);
      state.triggers.step(ctx);
      for (let c = 0; c < ctx.contacts.length; c++) {
        const contact = ctx.contacts[c];
        if (contact.phase === 'end' && !contact.overlap) continue;
        for (let side = 0; side < 2; side++) {
          const e = side === 0 ? contact.entityA : contact.entityB;
          const other = side === 0 ? contact.entityB : contact.entityA;
          const a = state.byEntity.get(e);
          if (!a?.alive || !a.begun || a.pending) continue;
          if (contact.overlap) {
            const participant = state.byEntity.get(other) ?? other;
            if (contact.phase === 'begin') a.class.spec.onBeginOverlap?.(a, participant, ctx);
            else if (contact.phase === 'end') a.class.spec.onEndOverlap?.(a, participant, ctx);
            continue;
          }
          for (let k = 0; k < a.class.order.length; k++) {
            const key = a.class.order[k],
              shape = a.class.spec.components[key];
            if (
              a.components[key] === e &&
              a.class.prefabs[key].body !== undefined &&
              a.class.prefabs[key].body.flags?.sensor !== true &&
              shape.reportHits
            )
              a.class.spec.onHit?.(a, state.byEntity.get(other) ?? other, ctx, contact);
          }
        }
      }
      for (let i = 0; i < state.limit; i++) {
        const a = state.list[i];
        if (a.alive && !a.pending && a.remaining > 0 && --a.remaining === 0)
          destroyActor(ctx, a, 'lifeSpan');
      }
    }
  } finally {
    try {
      for (let i = 0; i < state.list.length; i++) {
        const a = state.list[i];
        if (a.alive && a.pending) finishDestroy(ctx, a);
      }
    } finally {
      state.stepping = false;
      let count = 0;
      for (let i = 0; i < state.list.length; i++)
        if (state.list[i].alive) state.list[count++] = state.list[i];
      state.list.length = count;
      for (let i = 0; i < afterActorSteps.length; i++) afterActorSteps[i](ctx);
    }
  }
}
/**
 * Notify a class of damage, then reduce Health through the gameplay damage part.
 * Zero health leaves the actor alive until its class decides to destroy it.
 *
 * @param ctx Current game context.
 * @param target Actor receiving damage.
 * @param amount Positive damage amount.
 * @param info Damage attribution.
 * @example applyDamage(ctx, target, 10, { instigator: attacker, type: 'fire' });
 */
export function applyDamage(
  ctx: GameContext,
  target: ActorHandle | number,
  amount: number,
  info: DamageInfo = EMPTY_DAMAGE_INFO,
): void {
  if (ctx.net.role === 'client' || !Number.isFinite(amount) || amount <= 0) return;
  const by = info.instigator?.entity ?? 0;
  if (typeof target === 'number') {
    if (actorState().damage.damage(ctx, target, amount, by) > 0) noteDamage(target, by);
    return;
  }
  if (!(target instanceof LiveActor) || !target.usable('applyDamage')) return;
  target.class.spec.onDamage?.(target, amount, info, ctx);
  if (isAlive(target) && actorState().damage.damage(ctx, target.entity, amount, by) > 0)
    noteDamage(target.entity, by);
}

/**
 * Read liveness after a user hook may have destroyed its target.
 *
 * @returns Whether the actor remains alive.
 *
 * @param target Actor receiving damage.
 */
function isAlive(target: ActorHandle): boolean {
  return target instanceof LiveActor && target.usable();
}

/**
 * Read pending destruction again after component hooks may have changed it.
 *
 * @param actor Actor instance.
 * @returns Whether the actor or player qualifies.
 */
function actorCanTick(actor: AnyActor): boolean {
  return actor.alive && !actor.pending && !actor.quarantined;
}

/**
 * @param ctx Current context.
 * @param entity Entity to classify.
 * @returns Whether it is a declared player or explicitly carries the Player tag.
 */
function isPlayerEntity(ctx: GameContext, entity: number): boolean {
  if (entity === ctx.player || hasComponent(ctx.world, entity, Player)) return true;
  for (let i = 0; i < ctx.players.list.length; i++)
    if (ctx.players.list[i].entity === entity) return true;
  return false;
}

/**
 * @param entity Declared player entity, or zero for an empty seat.
 * @param state Active actor tables.
 * @param ctx Current context.
 */
function watchPlayer(
  entity: number,
  state: NonNullable<ReturnType<typeof actorState>>,
  ctx: GameContext,
): void {
  if (entity && !state.watch[entity] && hasComponent(ctx.world, entity, Transform)) {
    state.triggers.watch(entity);
    state.watch[entity] = 1;
  }
}
