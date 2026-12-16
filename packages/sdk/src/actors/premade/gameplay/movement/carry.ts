import { describeComponent } from '../../../componentCatalog';
import { moverCarry } from '../../../../gameplay/moverModel';
import type { MoverModuleOptions } from '../../../../gameplay/movers';
import { movementOf } from '../../components/characterMovementInput';
import { Transform, RigidBody } from '../../../../ecs';
import { activeRuntime } from '../../../../runtime';
import { markMoved } from '../../../../packing';
import type { GameContext } from '../../../../defineGame';
import type { ActorHandle } from '../../../types';

// moverCarry only reads bounds and position; keep its complete descriptor and scratch arrays at
// module scope so the same race-template support policy can serve arbitrary box actors.
const support: MoverModuleOptions['movers'][number] = {
  id: 'actor-platform',
  position: [0, 0, 0],
  bounds: [0, 0, 0],
  collider: { shape: 'box', dims: [], rotation: [] },
  motion: { kind: 'sine-x', amplitude: 0, angularRate: 0, phase: 0 },
  carry: true,
  knock: 'none',
};
const contact = { foot: 1, carryTolerance: 0.35 };
const position = support.position as number[],
  bounds = support.bounds as number[];
/**
 * Carry supported player feet with a translating kinematic root, using the race mover policy.
 *
 * @param self Moving actor.
 * @param ctx Current guest context.
 * @param oldX Previous root x.
 * @param oldY Previous root y.
 * @param oldZ Previous root z.
 * @example carryRiders(platform, ctx, 0, 0, 0);
 */
export function carryRiders(
  self: ActorHandle,
  ctx: GameContext,
  oldX: number,
  oldY: number,
  oldZ: number,
): void {
  const root = self.class.spec.components.root;
  if (root.kind !== 'box' || root.body !== 'kinematic' || !root.dims) return;
  position[0] = oldX;
  position[1] = oldY;
  position[2] = oldZ;
  bounds[0] = root.dims[0] * Math.abs(Transform.sx[self.entity]);
  bounds[1] = root.dims[1] * Math.abs(Transform.sy[self.entity]);
  bounds[2] = root.dims[2] * Math.abs(Transform.sz[self.entity]);
  const next = self.position;
  if (ctx.player) carry(ctx, ctx.player, oldX, next.x, next.y - oldY, next.z - oldZ);
  for (let i = 0; i < ctx.players.list.length; i++)
    carry(ctx, ctx.players.list[i].entity, oldX, next.x, next.y - oldY, next.z - oldZ);
}
/**
 * Apply the race supported-foot test, preserving rider orientation and host velocity.
 *
 * @param ctx Current guest context.
 * @param e Rider entity.
 * @param oldX Previous root x.
 * @param nextX Current root x.
 * @param dy Root y displacement.
 * @param dz Root z displacement.
 */
function carry(
  ctx: GameContext,
  e: number,
  oldX: number,
  nextX: number,
  dy: number,
  dz: number,
): void {
  if (!e) return;
  const shift = moverCarry(
    support,
    contact,
    oldX,
    nextX,
    Transform.x[e],
    Transform.y[e],
    Transform.z[e],
    movementOf(e)?.isMovingOnGround ?? ctx.physics.isGrounded(e),
  );
  if (shift === undefined) return;
  Transform.x[e] += shift;
  Transform.y[e] += dy;
  Transform.z[e] += dz;
  markMoved(e);
  activeRuntime().commands.setBodyTransform(
    RigidBody.handle[e],
    Transform.x[e],
    Transform.y[e],
    Transform.z[e],
    Transform.qx[e],
    Transform.qy[e],
    Transform.qz[e],
    Transform.qw[e],
    false,
  );
}

describeComponent({
  name: 'carryRiders',
  description: 'Carry supported player feet with a translating kinematic box root.',
  options: {
    oldX: {
      description: 'Previous root x.',
      type: 'number',
      unit: 'metres',
    },
    oldY: {
      description: 'Previous root y.',
      type: 'number',
      unit: 'metres',
    },
    oldZ: {
      description: 'Previous root z.',
      type: 'number',
      unit: 'metres',
    },
  },
});
