import type { GameContext } from '../../../defineGame';
import { Transform as T } from '../../../ecs';
import { physics } from '../../../physics';
import { requireRuntime } from '../../../state';
import type { JointSpring, MotorMode } from '../../../types';
import { stepActorAttachments } from '../../attachment';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';

/**
 * Supported joint families.
 *
 * @example const kind: ConstraintKind = 'hinge';
 */
export type ConstraintKind = 'hinge' | 'slider' | 'point' | 'fixed' | 'distance';

/**
 * Joint settings in degrees and metres.
 *
 * @example const opts: PhysicsJointOptions = { kind: 'hinge' };
 */
export interface PhysicsJointOptions extends ComponentOptions {
  kind: ConstraintKind;
  actorA?: string;
  actorB?: string;
  axis?: readonly [number, number, number];
  min?: number;
  max?: number;
  spring?: JointSpring;
  motor?: { mode: MotorMode; target: number; maxForce: number };
}
interface ConstraintState extends PhysicsJointOptions {
  physicsJoint: true;
  joint: number;
  attempted: boolean;
}
const anchor = { x: 0, y: 0, z: 0 };
const axis = { x: 0, y: 1, z: 0 };
const anchorOptions = { anchor };
const distanceOptions = {
  anchor,
  min: undefined as number | undefined,
  max: undefined as number | undefined,
  spring: undefined as JointSpring | undefined,
};
const options = {
  anchor,
  axis,
  min: undefined as number | undefined,
  max: undefined as number | undefined,
  minDeg: undefined as number | undefined,
  maxDeg: undefined as number | undefined,
  spring: undefined as JointSpring | undefined,
};

/**
 * Join named actor roots, or this actor's root to the world when names are empty.
 * Creation is attempted once on the first authority step. Snapshots retain the joint ID
 * and attempted flag, just as ECS retains body IDs: guest restore rebinds body handles
 * and restores joint-kind bookkeeping, without emitting body/joint creation commands.
 * Restore the matching host physics world separately; this component never duplicates it.
 *
 * @param opts Joint and local transform settings.
 * @example const hinge = physicsJoint({ kind: 'hinge', actorA: 'door', min: -90, max: 90 });
 */
export function physicsJoint(opts: PhysicsJointOptions): ActorComponent {
  return {
    ...opts,
    kind: 'scene',
    create(self, _ctx, name) {
      self.state[name] = {
        ...opts,
        physicsJoint: true,
        joint: 0,
        attempted: false,
      } satisfies ConstraintState;
    },
    step(self, ctx, name) {
      const state = constraintState(self, name);
      if (state.attempted) return;
      state.attempted = true;
      const a = state.actorA ? actors.named(state.actorA)?.entity : self.entity;
      const b = state.actorB ? actors.named(state.actorB)?.entity : 0;
      if (a === undefined || b === undefined) {
        requireRuntime().host.log(
          'error',
          `Physics constraint ${name}: missing actor name "${String(a === undefined ? state.actorA : state.actorB)}"`,
        );
        return;
      }
      stepActorAttachments();
      const e = self.component(name);
      anchor.x = T.x[e];
      anchor.y = T.y[e];
      anchor.z = T.z[e];
      const x = state.axis?.[0] ?? 0,
        y = state.axis?.[1] ?? 1,
        z = state.axis?.[2] ?? 0;
      const qx = T.qx[e],
        qy = T.qy[e],
        qz = T.qz[e],
        qw = T.qw[e];
      const tx = 2 * (qy * z - qz * y),
        ty = 2 * (qz * x - qx * z),
        tz = 2 * (qx * y - qy * x);
      axis.x = x + qw * tx + qy * tz - qz * ty;
      axis.y = y + qw * ty + qz * tx - qx * tz;
      axis.z = z + qw * tz + qx * ty - qy * tx;
      options.min = options.minDeg = state.min;
      options.max = options.maxDeg = state.max;
      options.spring = state.spring;
      distanceOptions.min = state.min;
      distanceOptions.max = state.max;
      distanceOptions.spring = state.spring;
      state.joint =
        state.kind === 'hinge'
          ? ctx.physics.hinge(a, b, options)
          : state.kind === 'slider'
            ? ctx.physics.slider(a, b, options)
            : state.kind === 'point'
              ? ctx.physics.point(a, b, anchorOptions)
              : state.kind === 'fixed'
                ? ctx.physics.fixed(a, b, anchorOptions)
                : ctx.physics.distance(a, b, distanceOptions);
      if (state.motor && state.joint) ctx.physics.setMotor(state.joint, state.motor);
    },
    destroy(self, ctx, name) {
      breakConstraint(ctx, self, name);
    },
  };
}

/**
 * Read a constraint coordinate in degrees (hinge) or metres; null when unavailable.
 *
 * @param actor Owning actor.
 * @param component Component name; defaults to the first constraint.
 * @example const angle = constraintValue(door);
 */
export function constraintValue(actor: ActorHandle, component?: string): number | null {
  return physics.jointValue(constraintState(actor, component).joint);
}

/**
 * Set a live joint's motor using facade units (degrees or metres).
 *
 * @param ctx Game context.
 * @param actor Owning actor.
 * @param motor Motor mode, target and optional force cap.
 * @param motor.mode
 * @param motor.target
 * @param motor.maxForce
 * @param component Component name; defaults to the first constraint.
 * @example setConstraintMotor(ctx, door, { mode: 'position', target: 90 });
 */
export function setConstraintMotor(
  ctx: GameContext,
  actor: ActorHandle,
  motor: { mode: MotorMode; target: number; maxForce?: number },
  component?: string,
): void {
  if (ctx.net.role === 'client' || !actor.alive) return;
  ctx.physics.setMotor(constraintState(actor, component).joint, motor);
}

/**
 * Remove a joint immediately and prevent recreation, including before its first step.
 *
 * @param ctx Game context.
 * @param actor Owning actor.
 * @param component Component name; defaults to the first constraint.
 * @example breakConstraint(ctx, door);
 */
export function breakConstraint(ctx: GameContext, actor: ActorHandle, component?: string): void {
  if (ctx.net.role === 'client') return;
  const state = constraintState(actor, component);
  state.attempted = true;
  if (!state.joint) return;
  const joint = state.joint;
  state.joint = 0;
  ctx.physics.removeJoint(joint);
}

/**
 * Resolve serialized component state without allocating query arrays.
 *
 * @param actor Owning actor.
 * @param component Named component, or the first constraint.
 * @returns The JSON-safe constraint state.
 */
function constraintState(actor: ActorHandle, component?: string): ConstraintState {
  if (component !== undefined) {
    actor.component(component);
    const state = actor.state[component] as ConstraintState | undefined;
    if (!state?.physicsJoint) throw new Error(`Not a physics constraint: ${component}`);
    return state;
  }
  for (let i = 0; i < actor.class.order.length; i++) {
    const state = actor.state[actor.class.order[i]] as ConstraintState | undefined;
    if (state?.physicsJoint) return state;
  }
  throw new Error('Actor has no physics constraint component');
}

describeComponent({
  name: 'physicsJoint',
  description: 'Joins two actor roots, or an actor root to the world.',

  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local anchor offset.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local component scale.', type: 'vec3' },
    kind: {
      description: 'Joint family.',
      type: 'enum',
      values: ['hinge', 'slider', 'point', 'fixed', 'distance'],
    },
    actorA: { description: 'Actor name; empty uses own root.', type: 'string' },
    actorB: { description: 'Actor name; empty uses world.', type: 'string' },
    axis: { description: 'Local axis; defaults to up.', type: 'vec3' },
    min: {
      description: 'Lower limit; omitted with max means free.',
      type: 'number',
      unit: 'degrees (hinge), metres (slider/distance)',
    },
    max: {
      description: 'Upper limit; omitted with min means free.',
      type: 'number',
      unit: 'degrees (hinge), metres (slider/distance)',
    },
    spring: {
      description: 'Limit spring.',
      type: 'object',
      fields: {
        frequency: { description: 'Spring frequency.', type: 'number', min: 0, unit: 'hertz' },
        damping: { description: 'Damping ratio.', type: 'number', min: 0 },
      },
    },
    motor: {
      description: 'Initial motor settings.',
      type: 'object',
      fields: {
        mode: {
          description: 'Motor control mode.',
          type: 'enum',
          values: ['off', 'velocity', 'position'],
        },
        target: {
          description: 'Target coordinate or velocity.',
          type: 'number',
          unit: 'degrees or metres; per second for velocity',
        },
        maxForce: {
          description: 'Motor force or torque cap; zero uses host default.',
          type: 'number',
          min: 0,
          unit: 'newtons or newton-metres',
        },
      },
    },
  },
});
