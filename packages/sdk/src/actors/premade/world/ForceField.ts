import { defineActor, markPremadeActor } from '../../registry';
import { scene, type ActorComponent } from '../../components';
import type { ActorClass } from '../../types';
import { radialForce, fireImpulse } from '../components/radialForce';

/**
 * Properties for a radial force source.
 *
 * @example const props: Partial<ForceFieldProps> = { fireOnBeginPlay: true, radius: 8 };
 */
export interface ForceFieldProps {
  radius: number;
  impulseStrength: number;
  forceStrength: number;
  falloff: 'constant' | 'linear';
  fireOnBeginPlay: boolean;
  active: boolean;
}
const base = radialForce();
const force: ActorComponent = {
  ...base,
  create(self, ctx, name) {
    base.create?.(self, ctx, name);
    Object.assign(self.state[name] as object, self.props);
    self.state.radialForceBegun = false;
  },
  step(self, ctx, name) {
    Object.assign(self.state[name] as object, self.props);
    if (!self.state.radialForceBegun) {
      self.state.radialForceBegun = true;
      if ((self.props as ForceFieldProps).fireOnBeginPlay) fireImpulse(ctx, self, name);
    }
    base.step?.(self, ctx, name);
  },
};

/**
 * World actor applying radial force, with an optional first-step impulse.
 *
 * @example spawnActor(ctx, ForceField, { position: { x: 0, y: 0, z: 0 }, props: { fireOnBeginPlay: true } });
 */
export const ForceField: ActorClass<ForceFieldProps> = defineActor<ForceFieldProps>('ForceField', {
  description: 'Radial physics force source with an optional initial impulse.',
  category: 'World',

  props: {
    radius: 5,
    impulseStrength: 10,
    forceStrength: 0,
    falloff: 'constant',
    fireOnBeginPlay: false,
    active: true,
  },
  propsMeta: {
    radius: { description: 'Effect radius.', type: 'number', min: 0, unit: 'metres' },
    impulseStrength: {
      description: 'One-shot impulse magnitude.',
      type: 'number',
      unit: 'newton-seconds',
    },
    forceStrength: {
      description: 'Continuous force magnitude.',
      type: 'number',
      unit: 'newtons',
    },
    falloff: {
      description: 'Distance attenuation.',
      type: 'enum',
      values: ['constant', 'linear'],
    },
    fireOnBeginPlay: { description: 'Fire once on the first authority step.', type: 'boolean' },
    active: { description: 'Enable continuous force.', type: 'boolean' },
  },
  components: { root: scene(), force },
});
markPremadeActor(ForceField);
