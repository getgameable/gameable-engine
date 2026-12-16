import { box, scene } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { stepActorAttachments } from '../../../attachment';
import { interactable } from '../interactable';
import { doorCore } from './doorCore';
import { poseSlidingDoor } from './slidingPose';
import { doorDefaults, doorPropsMeta, doorEvents } from './doorProps';
import { doorLook, configureDoorLook, paintDoor } from './doorLook';
import type { DoorCoreProps } from './doorState';
import type { PrefabSpec, PlaceholderSpec } from '../../../../prefab';

/**
 * Local panel slide tuning. Zero travel selects panel width.
 *
 * @example const props: Partial<SlidingDoorProps> = { panels: 2 };
 */
export interface SlidingDoorProps extends DoorCoreProps {
  panels: 1 | 2;
  slide: 'left' | 'right' | 'up';
  travel: number;
}
const hooks = doorCore<SlidingDoorProps>(poseSlidingDoor);
/**
 * One or two painted panels sliding in the closed door's local frame.
 *
 * @example spawnActor(ctx, SlidingDoor, { position: { x: 0, y: 1.05, z: 0 }, props: { panels: 2 } });
 */
export const SlidingDoor = defineActor<SlidingDoorProps>('SlidingDoor', {
  description: 'One or two kinematic panels sliding along the door face.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  events: doorEvents,
  props: {
    ...doorDefaults,
    look: 'metal',
    colour: [0.35, 0.4, 0.45],
    panels: 1,
    slide: 'right',
    travel: 0,
  },
  propsMeta: {
    ...doorPropsMeta,
    panels: { description: 'One full-width panel or two opposing half panels.', min: 1, max: 2 },
    slide: {
      description: 'Single panel travel direction in local space.',
      type: 'enum',
      values: ['left', 'right', 'up'],
    },
    travel: { description: 'Distance per panel; zero uses panel width.', unit: 'metres', min: 0 },
  },
  components: {
    root: scene(),
    leaf: box([doorDefaults.width / 2, doorDefaults.height / 2, doorDefaults.thickness / 2], {
      body: 'kinematic',
    }),
    second: box([doorDefaults.width / 4, doorDefaults.height / 2, doorDefaults.thickness / 2], {
      body: 'kinematic',
    }),
    ...doorLook('leaf', doorDefaults.width, doorDefaults.height, doorDefaults.thickness),
    ...doorLook('second', doorDefaults.width / 2, doorDefaults.height, doorDefaults.thickness),
    interaction: interactable(),
  },
  configureComponents(p) {
    if (![1, 2].includes(p.panels)) throw new Error('SlidingDoor panels must be 1 or 2');
    const split = p.panels === 2,
      half = p.width / (split ? 4 : 2);
    const out: Record<string, Pick<PrefabSpec, 'asset' | 'body' | 'scale'> & PlaceholderSpec> = {};
    for (const leaf of ['leaf', 'second']) {
      const active = leaf === 'leaf' || split,
        width = leaf === 'leaf' ? half : p.width / 4;
      out[leaf] = {
        asset: active ? p.asset || undefined : undefined,
        body: active
          ? { shape: 'box', kind: 'kinematic', dims: [width, p.height / 2, p.thickness / 2] }
          : undefined,
      };
      Object.assign(out, configureDoorLook(p, leaf, width * 2, active));
    }
    return out;
  },
  ...hooks,
  construct(self, ctx) {
    hooks.construct(self, ctx);
    paintDoor(self, 'leaf');
    if (self.props.panels === 2) paintDoor(self, 'second');
    stepActorAttachments();
  },
});
markPremadeActor(SlidingDoor);
