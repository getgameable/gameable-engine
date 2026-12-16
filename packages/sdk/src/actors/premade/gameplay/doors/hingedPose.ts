import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import type { ActorHandle } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import type { HingedDoorProps } from './HingedDoor';
import { kitState } from './doorState';

/**
 * Pose a hinged leaf and its collision body around the closed local edge.
 *
 * @example poseHingedDoor(self, ctx, 0.5);
 */
export function poseHingedDoor(
  self: ActorHandle<HingedDoorProps>,
  _ctx: GameContext,
  fraction: number,
): void {
  const s = kitState(self),
    link = actorState().links.get(self.component('leaf'));
  if (!link) throw new Error('HingedDoor leaf attachment is missing');
  const h = (self.props.width / 2) * (self.props.hinge === 'left' ? -1 : 1);
  const angle = ((self.props.swingDegrees * Math.PI) / 180) * s.direction * fraction;
  link.position[0] = h * (1 - Math.cos(angle));
  link.position[2] = h * Math.sin(angle);
  link.rotation[1] = Math.sin(angle / 2);
  link.rotation[3] = Math.cos(angle / 2);
  stepActorAttachments();
}
