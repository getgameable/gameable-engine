import { Transform as T } from '../../../../ecs';
import type { GameContext } from '../../../../defineGame';
import type { ActorHandle } from '../../../types';
import { actors } from '../../../query';
import { seatOf } from '../services';
import type { PressurePlateProps } from './PressurePlate';

function onTop(self: ActorHandle<PressurePlateProps>, entity: number): boolean {
  const e = self.entity;
  if (!T.sx[e] || !T.sy[e] || !T.sz[e]) return false;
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
  const x = (dx + qw * tx + qy * tz - qz * ty) / T.sx[e],
    y = (dy + qw * ty + qz * tx - qx * tz) / T.sy[e],
    z = (dz + qw * tz + qx * ty - qy * tx) / T.sz[e];
  // Match the kit's point-based overlap convention. The actor origin is floor level;
  // the rest top is 8 cm high, with tolerance for flush floor placement.
  return (
    Math.abs(x) <= self.props.width / 2 &&
    Math.abs(z) <= self.props.depth / 2 &&
    y >= -0.02 &&
    y <= 0.25
  );
}

/**
 * Count distinct players and matching actor origins in the top footprint.
 *
 * @param self Plate, positioned at floor level.
 * @param ctx Current guest context.
 * @returns One unit per player or matching living actor.
 * @example const pressed = plateOccupants(self, ctx) >= self.props.weight;
 */
export function plateOccupants(self: ActorHandle<PressurePlateProps>, ctx: GameContext): number {
  let count = ctx.player && onTop(self, ctx.player) ? 1 : 0;
  const players = ctx.players.list;
  for (let i = 0; i < players.length; i++) {
    const e = players[i].entity;
    if (e && e !== ctx.player && onTop(self, e)) count++;
  }
  if (self.props.pressedBy.length === 0) return count;
  const all = actors.all();
  for (let i = 0; i < all.length; i++) {
    const other = all[i];
    if (other === self || seatOf(ctx, other.entity) >= 0) continue;
    for (let j = 0; j < self.props.pressedBy.length; j++) {
      const name = self.props.pressedBy[j];
      if (other.name !== name && other.class.name !== name) continue;
      if (onTop(self, other.entity)) count++;
      break;
    }
  }
  return count;
}
