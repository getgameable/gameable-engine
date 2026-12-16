import { LiveActor } from './handle';
import type { GameContext } from '../defineGame';
import { socketOf } from './stepHooks';
import { RigidBody, Transform as T } from '../ecs';
import { markMoved } from '../packing';
import { requireRuntime } from '../state';
import type { AttachmentOptions } from './components';
import { actorState, type ActorState } from './state';
import type { ActorHandle } from './types';

/**
 * Guest-side parent and local TRS; serialized by the actor part.
 *
 * @example const link: ActorAttachment = { entity: 2, parent: 1, position: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], stamp: 0 };
 */
export interface ActorAttachment {
  entity: number;
  parent: number;
  position: number[];
  rotation: number[];
  scale: number[];
  stamp: number;
}
/**
 * Build a relation during structural changes.
 *
 * @param state Actor runtime tables.
 * @param entity ECS entity id.
 * @param parent Parent actor or component entity.
 * @param opts Local transform or spawn options.
 * @example addAttachment(state, child, parent, { offset: [0, 1, 0] });
 */
export function addAttachment(
  state: ActorState,
  entity: number,
  parent: number,
  opts: AttachmentOptions = {},
): void {
  for (let p = parent; p; p = state.links.get(p)?.parent ?? 0) {
    if (p === entity) throw new Error('Actor attachment cycle');
  }
  const r = opts.rotation;
  state.links.set(entity, {
    entity,
    parent,
    position: [...(opts.offset ?? [0, 0, 0])],
    rotation: [r?.x ?? 0, r?.y ?? 0, r?.z ?? 0, r?.w ?? 1],
    scale: [...(opts.scale ?? [1, 1, 1])],
    stamp: 0,
  });
}
/**
 * Mark a changed transform and teleport its body using pooled commands.
 *
 * @param entity ECS entity id.
 * @example syncActorTransform(entity);
 */
export function syncActorTransform(entity: number): void {
  markMoved(entity);
  const body = RigidBody.handle[entity];
  if (body)
    requireRuntime().commands.setBodyTransform(
      body,
      T.x[entity],
      T.y[entity],
      T.z[entity],
      T.qx[entity],
      T.qy[entity],
      T.qz[entity],
      T.qw[entity],
      true,
    );
}
/**
 * Compose one parent world TRS with one local TRS, parent first.
 *
 * @param state Actor runtime tables.
 * @param link Parent and local transform relation.
 * @example updateAttachment(state, link);
 */
export function updateAttachment(state: ActorState, link: ActorAttachment): void {
  if (link.stamp === state.attachStamp) return;
  const upstream = state.links.get(link.parent);
  if (upstream) updateAttachment(state, upstream);
  const e = link.entity,
    p = link.parent;
  // A registered socket (a spring arm's end) replaces the parent's own frame for its children.
  const socket = socketOf(p);
  const px = socket ? socket[0] : T.x[p],
    py = socket ? socket[1] : T.y[p],
    pz = socket ? socket[2] : T.z[p];
  const ax = socket ? socket[3] : T.qx[p],
    ay = socket ? socket[4] : T.qy[p],
    az = socket ? socket[5] : T.qz[p],
    aw = socket ? socket[6] : T.qw[p];
  const x = link.position[0] * T.sx[p],
    y = link.position[1] * T.sy[p],
    z = link.position[2] * T.sz[p];
  const tx = 2 * (ay * z - az * y),
    ty = 2 * (az * x - ax * z),
    tz = 2 * (ax * y - ay * x);
  T.x[e] = px + x + aw * tx + ay * tz - az * ty;
  T.y[e] = py + y + aw * ty + az * tx - ax * tz;
  T.z[e] = pz + z + aw * tz + ax * ty - ay * tx;
  const bx = link.rotation[0],
    by = link.rotation[1],
    bz = link.rotation[2],
    bw = link.rotation[3];
  T.qx[e] = aw * bx + ax * bw + ay * bz - az * by;
  T.qy[e] = aw * by - ax * bz + ay * bw + az * bx;
  T.qz[e] = aw * bz + ax * by - ay * bx + az * bw;
  T.qw[e] = aw * bw - ax * bx - ay * by - az * bz;
  T.sx[e] = T.sx[p] * link.scale[0];
  T.sy[e] = T.sy[p] * link.scale[1];
  T.sz[e] = T.sz[p] * link.scale[2];
  link.stamp = state.attachStamp;
  syncActorTransform(e);
}
/**
 * Update attachments after systems and before packing. No host parenting is used.
 *
 * @example stepActorAttachments();
 */
export function stepActorAttachments(): void {
  const state = actorState(false);
  if (!state) return;
  state.attachStamp++;
  // Map.forEach avoids allocating a Map iterator in a fixed step.
  state.links.forEach(state.updateLink);
}
/**
 * Attach a child actor to a parent's root using local TRS; cycles throw.
 *
 * @param ctx Current game context.
 * @param child Child actor to move.
 * @param parent Parent actor or component entity.
 * @param opts Local transform or spawn options.
 * @example attach(ctx, child, parent, { offset: [0, 2, 0] });
 */
export function attach(
  ctx: GameContext,
  child: ActorHandle,
  parent: ActorHandle,
  opts: AttachmentOptions = {},
): void {
  if (
    !(child instanceof LiveActor) ||
    !child.usable('attach') ||
    !(parent instanceof LiveActor) ||
    !parent.usable('attach')
  )
    return;
  if (ctx.world !== requireRuntime().world)
    throw new Error('Actor context belongs to another guest');
  if (RigidBody.handle[child.entity] && RigidBody.kind[child.entity] === 2)
    throw new Error('Cannot attach a dynamic body');
  const state = actorState();
  addAttachment(state, child.entity, parent.entity, opts);
  stepActorAttachments();
}
/**
 * Detach while retaining the child's current world transform.
 *
 * @param ctx Current game context.
 * @param child Child actor to move.
 * @example detach(ctx, child);
 */
export function detach(ctx: GameContext, child: ActorHandle): void {
  if (!(child instanceof LiveActor) || !child.usable('detach')) return;
  if (ctx.world !== requireRuntime().world)
    throw new Error('Actor context belongs to another guest');
  stepActorAttachments();
  actorState().links.delete(child.entity);
}
