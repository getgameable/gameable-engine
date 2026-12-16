import { box, scene } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import { interactable } from '../interactable';
import { doorCore } from './doorCore';
import { doorDefaults, doorPropsMeta, doorEvents } from './doorProps';
import { doorLook, configureDoorLook, paintDoor } from './doorLook';
import type { DoorCoreProps } from './doorState';

/**
 * Floor hatch dimensions: height is depth along local Z, thickness along local Y.
 *
 * @example const props: Partial<TrapDoorProps> = { swingDegrees: 90 };
 */
export interface TrapDoorProps extends DoorCoreProps {
  swingDegrees: number;
}
const hooks = doorCore<TrapDoorProps>(
  (self, _ctx, fraction) => {
    const link = actorState().links.get(self.component('leaf'));
    if (!link) throw new Error('TrapDoor leaf attachment is missing');
    const angle = ((self.props.swingDegrees * Math.PI) / 180) * fraction;
    const half = self.props.height / 2;
    link.position[1] = -half * Math.sin(angle);
    link.position[2] = -half * (1 - Math.cos(angle));
    link.rotation[0] = Math.sin(angle / 2);
    link.rotation[3] = Math.cos(angle / 2);
    stepActorAttachments();
  },
  { floorHatch: true },
);
/**
 * A flat wood hatch hinged at local -Z that swings down about local X.
 * onPassed is never fired: doorway plane crossings are not meaningful for a hatch.
 *
 * @example spawnActor(ctx, TrapDoor, { position: { x: 0, y: 0, z: 0 }, props: { opensWhen: ['switch'] } });
 */
export const TrapDoor = defineActor<TrapDoorProps>('TrapDoor', {
  description: 'A floor hatch swinging down so its supporting surface clears the opening.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  events: doorEvents.filter((event) => event.name !== 'onPassed'),
  props: {
    ...doorDefaults,
    width: 1.5,
    height: 1.5,
    thickness: 0.1,
    toggledBy: 'signal',
    swingDegrees: 90,
  },
  propsMeta: {
    ...doorPropsMeta,
    height: { description: 'Hatch depth along local Z.', unit: 'metres', min: 0 },
    swingDegrees: { description: 'Downward opening angle about local X.', unit: 'degrees', min: 0 },
  },
  components: {
    root: scene(),
    leaf: box([0.75, 0.05, 0.75], { body: 'kinematic' }),
    surface: scene({ attach: 'leaf', rotation: { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } }),
    ...doorLook('surface', 1.5, 1.5, 0.1),
    interaction: interactable(),
  },
  configureComponents(p) {
    return {
      leaf: {
        asset: p.asset || undefined,
        body: {
          shape: 'box' as const,
          kind: 'kinematic' as const,
          dims: [p.width / 2, p.thickness / 2, p.height / 2],
        },
      },
      ...configureDoorLook(p, 'surface', p.width),
    };
  },
  ...hooks,
  construct(self, ctx) {
    hooks.construct(self, ctx);
    paintDoor(self, 'surface');
    stepActorAttachments();
  },
});
markPremadeActor(TrapDoor);
