import { defineActor, markPremadeActor } from '../../../registry';
import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import { SlidingDoor } from './SlidingDoor';
import { doorCore } from './doorCore';
import { doorDefaults, doorPropsMeta, doorEvents } from './doorProps';
import { paintDoor } from './doorLook';
import { kitState, type DoorCoreProps } from './doorState';

/**
 * Double leaf tuning; width measures the entire doorway.
 *
 * @example const props: Partial<DoubleDoorProps> = { swingDegrees: 90 };
 */
export interface DoubleDoorProps extends DoorCoreProps {
  swingDegrees: number;
  swingAway: boolean;
}
const hooks = doorCore<DoubleDoorProps>((self, _ctx, fraction) => {
  const angle = ((self.props.swingDegrees * Math.PI) / 180) * kitState(self).direction * fraction;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const link = actorState().links.get(self.component(i === 0 ? 'leaf' : 'second'));
    if (!link) throw new Error('DoubleDoor leaf attachment is missing');
    const a = -side * angle;
    link.position[0] =
      (side * self.props.width) / 2 - ((side * self.props.width) / 4) * Math.cos(a);
    link.position[2] = ((side * self.props.width) / 4) * Math.sin(a);
    link.rotation[1] = Math.sin(a / 2);
    link.rotation[3] = Math.cos(a / 2);
  }
  stepActorAttachments();
});
/**
 * Two half-width wood leaves hinged on their outer edges, swinging away together.
 *
 * @example spawnActor(ctx, DoubleDoor, { position: { x: 0, y: 1.05, z: 0 } });
 */
export const DoubleDoor = defineActor<DoubleDoorProps>('DoubleDoor', {
  description: 'Two opposing hinged leaves meeting in the centre of a doorway.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  events: doorEvents,
  props: { ...doorDefaults, width: 2, swingDegrees: 90, swingAway: true },
  propsMeta: {
    ...doorPropsMeta,
    swingDegrees: { description: 'Full opening angle of each leaf.', unit: 'degrees', min: 0 },
    swingAway: { description: 'Swing both leaves away from the interacting player.' },
  },
  components: SlidingDoor.spec.components,
  configureComponents(p) {
    return (
      SlidingDoor.spec.configureComponents?.({ ...p, panels: 2, slide: 'right', travel: 0 }) ?? {}
    );
  },
  ...hooks,
  construct(self, ctx) {
    hooks.construct(self, ctx);
    paintDoor(self, 'leaf');
    paintDoor(self, 'second');
    stepActorAttachments();
  },
});
markPremadeActor(DoubleDoor);
