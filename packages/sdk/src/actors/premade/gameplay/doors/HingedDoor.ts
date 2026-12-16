import { box, scene } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { stepActorAttachments } from '../../../attachment';
import { interactable } from '../interactable';
import { doorCore } from './doorCore';
import { doorDefaults, doorPropsMeta, doorEvents } from './doorProps';
import { doorLook, configureDoorLook, paintDoor } from './doorLook';
import type { DoorCoreProps } from './doorState';
import { poseHingedDoor } from './hingedPose';

/**
 * Hinged leaf tuning, measured in its closed local frame.
 *
 * @example const props: Partial<HingedDoorProps> = { hinge: 'right' };
 */
export interface HingedDoorProps extends DoorCoreProps {
  hinge: 'left' | 'right';
  swingDegrees: number;
  swingAway: boolean;
}
const hooks = doorCore<HingedDoorProps>(poseHingedDoor);
/**
 * A painted kinematic leaf swinging around its edge.
 *
 * @example spawnActor(ctx, HingedDoor, { position: { x: 0, y: 1.05, z: 0 } });
 */
export const HingedDoor = defineActor<HingedDoorProps>('HingedDoor', {
  description: 'A painted single leaf door with a fixed edge hinge.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  events: doorEvents,
  props: { ...doorDefaults, hinge: 'left', swingDegrees: 95, swingAway: true },
  propsMeta: {
    ...doorPropsMeta,
    hinge: {
      description: 'Hinge edge viewed from local +Z.',
      type: 'enum',
      values: ['left', 'right'],
    },
    swingDegrees: { description: 'Full opening angle.', unit: 'degrees' },
    swingAway: { description: 'Choose a swing away from the interacting player.' },
  },
  components: {
    root: scene(),
    leaf: box([doorDefaults.width / 2, doorDefaults.height / 2, doorDefaults.thickness / 2], {
      body: 'kinematic',
    }),
    ...doorLook('leaf', doorDefaults.width, doorDefaults.height, doorDefaults.thickness),
    interaction: interactable(),
  },
  configureComponents(p) {
    return {
      leaf: {
        asset: p.asset || undefined,
        body: {
          shape: 'box',
          kind: 'kinematic',
          dims: [p.width / 2, p.height / 2, p.thickness / 2],
        },
      },
      ...configureDoorLook(p, 'leaf', p.width),
    };
  },
  ...hooks,
  construct(self, ctx) {
    hooks.construct(self, ctx);
    paintDoor(self, 'leaf');
    stepActorAttachments();
  },
});
markPremadeActor(HingedDoor);
