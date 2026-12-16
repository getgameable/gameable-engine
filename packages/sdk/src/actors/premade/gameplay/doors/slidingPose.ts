import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import type { ActorHandle } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import type { SlidingDoorProps } from './SlidingDoor';
import type { DoorCoreProps } from './doorState';

/**
 * Pose sliding panels and their collision bodies in the closed local frame.
 *
 * @example poseSlidingDoor(self, ctx, 0.5);
 */
export function poseSlidingDoor(
  self: ActorHandle<DoorCoreProps>,
  _ctx: GameContext,
  fraction: number,
  panels = (self.props as SlidingDoorProps).panels,
  slide = (self.props as SlidingDoorProps).slide,
  distance = (self.props as SlidingDoorProps).travel,
): void {
  const p = self.props,
    split = panels === 2,
    travel = distance || p.width / (split ? 2 : 1);
  const left = actorState().links.get(self.component('leaf'));
  const right = actorState().links.get(self.component('second'));
  if (!left || !right) throw new Error('SlidingDoor panel attachment is missing');
  left.position[0] = split
    ? -p.width / 4 - travel * fraction
    : slide === 'up'
      ? 0
      : travel * fraction * (slide === 'left' ? -1 : 1);
  left.position[1] = !split && slide === 'up' ? travel * fraction : 0;
  right.position[0] = p.width / 4 + travel * fraction;
  stepActorAttachments();
}
