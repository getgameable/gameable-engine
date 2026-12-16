import { box, scene, type ActorComponent } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import { activeRuntime } from '../../../../runtime';
import type { PrefabSpec, PlaceholderSpec } from '../../../../prefab';
import { interactable } from '../interactable';
import { doorCore } from './doorCore';
import { doorDefaults, doorPropsMeta, doorEvents } from './doorProps';
import type { DoorCoreProps } from './doorState';

/**
 * Rising gate tuning.
 *
 * @example const props: Partial<GateProps> = { lip: 0.2 };
 */
export interface GateProps extends DoorCoreProps {
  lip: number;
}
const bars: Record<string, ActorComponent> = {};
for (let i = 0; i < 9; i++)
  bars['bar' + String(i)] = box([0.04, 1.5, 0.05], { attach: 'leaf', collision: 'none' });
const hooks = doorCore<GateProps>((self, _ctx, fraction) => {
  const link = actorState().links.get(self.component('leaf'));
  if (!link) throw new Error('Gate leaf attachment is missing');
  link.position[1] = Math.max(0, self.props.height - self.props.lip) * fraction;
  stepActorAttachments();
});
/**
 * A barred portcullis on one kinematic body, rising into the ceiling on signals.
 *
 * @example spawnActor(ctx, Gate, { position: { x: 0, y: 1.5, z: 0 }, props: { opensWhen: ['switch'] } });
 */
export const Gate = defineActor<GateProps>('Gate', {
  description: 'A metal barred gate rising by its height minus the remaining lip.',
  category: 'Gameplay',
  tags: ['gameable:door'],
  events: doorEvents,
  props: {
    ...doorDefaults,
    width: 3,
    height: 3,
    look: 'metal',
    colour: [0.35, 0.4, 0.45],
    toggledBy: 'signal',
    seconds: 2,
    lip: 0.1,
  },
  propsMeta: {
    ...doorPropsMeta,
    lip: { description: 'Amount remaining below the ceiling when open.', unit: 'metres', min: 0 },
  },
  components: {
    root: scene(),
    leaf: box([1.5, 1.5, 0.05], { body: 'kinematic' }),
    ...bars,
    interaction: interactable(),
  },
  configureComponents(p) {
    const out: Record<string, Pick<PrefabSpec, 'asset' | 'body' | 'scale'> & PlaceholderSpec> = {
      leaf: {
        asset: p.asset || undefined,
        body: {
          shape: 'box',
          kind: 'kinematic',
          dims: [p.width / 2, p.height / 2, p.thickness / 2],
        },
      },
    };
    for (let i = 0; i < 9; i++)
      out['bar' + String(i)] = {
        placeholder:
          !p.asset && p.look !== 'none'
            ? { shape: 'box', dims: [p.width / 75, p.height / 2, p.thickness / 2] }
            : undefined,
      };
    return out;
  },
  ...hooks,
  construct(self, ctx) {
    hooks.construct(self, ctx);
    const p = self.props;
    for (let i = 0; i < 9; i++) {
      const e = self.component('bar' + String(i)),
        link = actorState().links.get(e);
      if (!link) throw new Error('Gate bar attachment is missing');
      link.position[0] = ((i - 4) * (p.width - p.width / 37.5)) / 8;
      if (!p.asset && p.look !== 'none')
        activeRuntime().commands.setMaterialParam(e, 'color', {
          tag: 'color',
          val: { r: p.colour[0], g: p.colour[1], b: p.colour[2], a: 1 },
        });
    }
    stepActorAttachments();
  },
});
markPremadeActor(Gate);
