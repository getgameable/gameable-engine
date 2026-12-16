import { addEntity, entityExists, removeEntity, getMaxEntities } from '../ecs';
import { spawnReserved } from '../prefab';
import { reserveSpawn, bindSpawn, cancelSpawn } from '../spawnBudget';
import { requireRuntime } from '../state';
import { finishDestroy } from './lifecycle';
import type { GameContext } from '../defineGame';
import { secondsToSteps } from '../gameplay/steps';
import { addAttachment, stepActorAttachments } from './attachment';
import { LiveActor } from './handle';
import { actorState } from './state';
import type { ActorClass, ActorHandle, ActorSpawnOptions } from './types';

/**
 * Spawn every component, apply overrides, then run construct on authority/solo.
 * beginPlay waits for the next actor step, including spawns inside a hook.
 *
 * @param ctx Current game context.
 * @param cls Registered actor class.
 * @param opts Local transform or spawn options.
 * @returns The new actor handle, or an inert handle when a spawn budget limit is reached.
 * @throws {unknown} The original construction or validation error after rolling back the actor.
 * @example const crate = spawnActor(ctx, Crate, { position: { x: 0, y: 2, z: 0 }, yaw: 90 });
 */
export function spawnActor<P extends object>(
  ctx: GameContext,
  cls: ActorClass<P>,
  opts: ActorSpawnOptions<P>,
): ActorHandle<P> {
  if (!reserveSpawn()) return inertActor(cls, opts);
  return constructActor(ctx, cls, opts);
}

/**
 * Try to spawn an actor atomically within the guest's per-step and live limits.
 *
 * @param ctx Current game context.
 * @param cls Registered actor class.
 * @param opts Instance transform and overrides.
 * @returns The new handle, or null when allocation or construction fails or a limit is reached.
 * @example const crate = trySpawnActor(ctx, Crate, { position: { x: 0, y: 2, z: 0 } });
 */
export function trySpawnActor<P extends object>(
  ctx: GameContext,
  cls: ActorClass<P>,
  opts: ActorSpawnOptions<P>,
): ActorHandle<P> | null {
  if (!reserveSpawn()) return null;
  try {
    return constructActor(ctx, cls, opts);
  } catch (error) {
    requireRuntime().host.log(
      'warn',
      `GAMEABLE_SPAWN_FAILED: ${cls.name}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

/**
 * Construct an actor using an already reserved spawn allowance, rolling back on failure.
 *
 * @param ctx Current game context.
 * @param cls Registered actor class.
 * @param opts Instance transform and overrides.
 * @returns The constructed actor.
 */
function constructActor<P extends object>(
  ctx: GameContext,
  cls: ActorClass<P>,
  opts: ActorSpawnOptions<P>,
): LiveActor<P> {
  const state = actorState();
  const name = opts.name ?? cls.name[0].toLowerCase() + cls.name.slice(1);
  const allocated: number[] = [];
  const populated = new Set<number>();
  let bound = false;
  let root = 0;
  let actor: LiveActor<P> | undefined;
  try {
    const angle = ((opts.yaw ?? 0) * Math.PI) / 360;
    const rotation = opts.rotation ?? { x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) };
    const components: Record<string, number> = Object.create(null) as Record<string, number>;
    const props = Object.assign(
      JSON.parse(JSON.stringify(cls.spec.props ?? {})) as Record<string, unknown>,
      opts.props,
    );
    const shapes: Record<string, readonly number[]> = {};
    // Reserve every ECS slot before any prefab or component construction runs.
    for (const key of cls.order) {
      const entity = addEntity(ctx.world);
      allocated.push(entity);
      if (entity >= getMaxEntities()) throw new Error('Entity capacity exceeded');
      components[key] = entity;
    }
    root = components.root;
    bindSpawn(root);
    bound = true;
    const configured = cls.spec.configureComponents?.(props as P);
    for (const key of cls.order) {
      const c = cls.spec.components[key];
      const dims = c.dimensions
        ? c.dimensions.flatMap((name) => props[name] as number | number[])
        : c.dims;
      if (dims?.some((v) => !Number.isFinite(v) || v < 0))
        throw new Error('Invalid actor dimensions');
      if (dims) shapes[key] = dims;
      const base = cls.prefabs[key];
      // Prop-driven dimensions size the body first; configureComponents overrides last.
      const sized =
        base.body && dims
          ? { ...base, body: { ...base.body, dims } }
          : base.placeholder && dims
            ? { ...base, placeholder: { ...base.placeholder, dims } }
            : base;
      const override = configured?.[key];
      const placed = override ? { ...sized, ...override } : sized;
      // The root takes the instance scale; the other components inherit it through their attachment.
      populated.add(components[key]);
      spawnReserved(
        {
          ...placed,
          ...(key === 'root' && opts.scale ? { scale: opts.scale } : {}),
          name: key === 'root' ? name : `${name}.${key}`,
        },
        opts.position,
        rotation,
        components[key],
      );
    }
    actor = new LiveActor(components.root, cls, opts, components);
    Object.assign(actor.shapes, shapes);
    actor.id = state.nextId++;
    actor.remaining =
      (cls.spec.lifeSpan ?? 0) > 0 ? secondsToSteps(cls.spec.lifeSpan ?? 0, ctx.dt) : 0;
    state.list.push(actor);
    let members = state.classQueries.get(cls);
    if (!members) {
      members = [];
      state.classQueries.set(cls, members);
    }
    members.push(actor);
    for (const key of cls.order) {
      const e = components[key];
      state.byEntity.set(e, actor);
      if (key !== 'root') {
        const c = cls.spec.components[key];
        const scale = configured?.[key]?.scale as readonly (number | undefined)[] | undefined;
        addAttachment(state, e, components[c.attach ?? 'root'], {
          ...c,
          scale: scale
            ? [scale[0] ?? 1, scale[1] ?? scale[0] ?? 1, scale[2] ?? scale[0] ?? 1]
            : c.scale,
        });
      }
      if (cls.prefabs[key].body?.flags?.sensor === true) {
        const v = state.triggers.addSphere(0, 0, 0, 0);
        state.volumes[v] = e;
      }
    }
    if (cls.spec.overlaps) {
      state.triggers.watch(actor.entity);
      state.watch[actor.entity] = 1;
    }
    stepActorAttachments();
    if (ctx.net.role !== 'client') {
      for (const key of cls.order) cls.spec.components[key].create?.(actor, ctx, key);
      cls.spec.construct?.(actor, ctx);
    }
    actor.rememberTransform();
    return actor;
  } catch (error) {
    if (actor) {
      // Lifecycle cleanup runs every component destroy hook and removes all entities,
      // even when a destroy hook itself fails.
      try {
        finishDestroy(ctx, actor, false);
      } catch {
        /* Preserve the construction cause. */
      }
      const slot = state.list.indexOf(actor);
      if (slot >= 0) state.list.splice(slot, 1);
      const members = state.classQueries.get(cls);
      const member = members?.indexOf(actor) ?? -1;
      if (members && member >= 0) members.splice(member, 1);
    }
    for (const entity of allocated) {
      if (!entityExists(ctx.world, entity)) continue;
      if (populated.has(entity) || (bound && entity === root)) ctx.despawn(entity);
      else removeEntity(ctx.world, entity);
    }
    if (!bound) cancelSpawn();
    throw error;
  }
}

/**
 * Build a handle without allocating any ECS or host resources.
 *
 * @param cls Requested actor class.
 * @param opts Requested instance options.
 * @returns A permanently unusable handle.
 */
function inertActor<P extends object>(
  cls: ActorClass<P>,
  opts: ActorSpawnOptions<P>,
): LiveActor<P> {
  const actor = new LiveActor(0, cls, opts, Object.create(null) as Record<string, number>);
  actor.alive = false;
  return actor;
}
