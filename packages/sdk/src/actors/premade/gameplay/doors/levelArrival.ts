import type { GameContext } from '../../../../defineGame';
import { Transform as T, Velocity, hasComponent } from '../../../../ecs';
import { setYaw } from '../../../../facing';
import { markMoved, TRANSFORM_FLAGS } from '../../../../packing';
import type { ActorHandle } from '../../../types';

const facing = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Teleport to an arrival marker, clear motion and reset the player's view.
 * Uses the same transform, physics and camera operations as respawnPlayer.
 *
 * @param ctx Current context.
 * @param entity Player entity.
 * @param start Loaded PlayerStart or TargetPoint.
 * @param index Party arrival index; offsets 0, +1, -1, +2 metres along local X.
 * @example arriveAtLevelStart(ctx, ctx.player, start);
 */
export function arriveAtLevelStart(
  ctx: GameContext,
  entity: number,
  start: ActorHandle,
  index = 0,
): void {
  if (!hasComponent(ctx.world, entity, T)) return;
  const p = start.position;
  const yaw = 2 * Math.atan2(start.rotation.y, start.rotation.w);
  const q = start.rotation;
  const offset = Math.ceil(index / 2) * (index % 2 === 0 ? -1 : 1);
  const x = p.x + offset * (1 - 2 * (q.y * q.y + q.z * q.z));
  const y = p.y + offset * 2 * (q.x * q.y + q.w * q.z);
  const z = p.z + offset * 2 * (q.x * q.z - q.w * q.y);
  T.x[entity] = x;
  T.y[entity] = y;
  T.z[entity] = z;
  Velocity.x[entity] = 0;
  Velocity.y[entity] = 0;
  Velocity.z[entity] = 0;
  setYaw(entity, yaw);
  markMoved(entity, TRANSFORM_FLAGS.POSITION);
  facing.x = T.qx[entity];
  facing.y = T.qy[entity];
  facing.z = T.qz[entity];
  facing.w = T.qw[entity];
  ctx.physics.teleport(entity, x, y, z, facing);
  if (ctx.net.role === 'solo') {
    ctx.camera.look.yaw = yaw;
    ctx.camera.look.pitch = 0;
  }
  const players = ctx.players.list;
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    if (player.entity !== entity) continue;
    player.resetView();
    player.camera.look.yaw = yaw;
    player.camera.look.pitch = 0;
    break;
  }
}
