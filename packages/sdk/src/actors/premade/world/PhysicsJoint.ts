import { scene, type ActorComponent } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import type { MotorMode } from '../../../types';
import { physicsJoint, type ConstraintKind } from '../components/physicsJoint';

/**
 * Level-friendly joint settings; null limits leave the joint free.
 *
 * @example const props: Partial<PhysicsJointProps> = { actorA: 'door' };
 */
export interface PhysicsJointProps {
  kind: ConstraintKind;
  actorA: string;
  actorB: string;
  axis: readonly [number, number, number];
  min: number | null;
  max: number | null;
  motorMode: MotorMode;
  motorTarget: number;
  motorMaxForce: number;
}
const base = physicsJoint({ kind: 'hinge' });
const constraint: ActorComponent = {
  ...base,
  create(self, ctx, name) {
    base.create?.(self, ctx, name);
    const props = self.props as PhysicsJointProps;
    Object.assign(self.state[name] as object, {
      kind: props.kind,
      actorA: props.actorA,
      actorB: props.actorB,
      axis: props.axis,
      min: props.min ?? undefined,
      max: props.max ?? undefined,
      motor: { mode: props.motorMode, target: props.motorTarget, maxForce: props.motorMaxForce },
    });
  },
};

/**
 * Level-placed joint joining named actor roots; empty B anchors to the world.
 *
 * @example spawnActor(ctx, PhysicsJoint, { position: { x: 1, y: 2, z: 0 }, props: { actorA: 'door' } });
 */
export const PhysicsJoint = defineActor<PhysicsJointProps>('PhysicsJoint', {
  description: 'Physics joint between named actor roots or an actor and the world.',
  category: 'World',

  props: {
    kind: 'hinge',
    actorA: '',
    actorB: '',
    axis: [0, 1, 0],
    min: null,
    max: null,
    motorMode: 'off',
    motorTarget: 0,
    motorMaxForce: 0,
  },
  propsMeta: {
    kind: {
      description: 'Joint family.',
      type: 'enum',
      values: ['hinge', 'slider', 'point', 'fixed', 'distance'],
    },
    actorA: { description: 'First body actor name; empty uses own root.', type: 'string' },
    actorB: { description: 'Second body actor name; empty anchors to world.', type: 'string' },
    axis: { description: 'Constraint-local axis.', type: 'vec3' },
    min: {
      description: 'Lower limit; null with null max means free.',
      type: 'number',
      nullable: true,
      unit: 'degrees (hinge), metres (slider/distance)',
    },
    max: {
      description: 'Upper limit; null with null min means free.',
      type: 'number',
      nullable: true,
      unit: 'degrees (hinge), metres (slider/distance)',
    },
    motorMode: {
      description: 'Initial motor control mode.',
      type: 'enum',
      values: ['off', 'velocity', 'position'],
    },
    motorTarget: {
      description: 'Initial motor coordinate or velocity target.',
      type: 'number',
      unit: 'degrees or metres; per second for velocity',
    },
    motorMaxForce: {
      description: 'Motor force or torque cap; zero uses host default.',
      type: 'number',
      min: 0,
      unit: 'newtons or newton-metres',
    },
  },
  components: { root: scene(), constraint },
});
markPremadeActor(PhysicsJoint);
