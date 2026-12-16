import type { GameContext } from '../../../defineGame';
import { RigidBody, Transform as T, Velocity, entityExists, hasComponent } from '../../../ecs';
import { requireRuntime } from '../../../state';
import type { ActorComponent } from '../../components';
import type { ActorHandle } from '../../types';
import { actors } from '../../query';
import { describeComponent } from '../../componentCatalog';

/**
 * Radial impulses and continuous force, in metres and SI physics units.
 *
 * @example const options: RadialForceOptions = { radius: 8, falloff: 'linear' };
 */
export interface RadialForceOptions {
  radius?: number;
  impulseStrength?: number;
  forceStrength?: number;
  falloff?: 'constant' | 'linear';
  velocityChange?: boolean;
  active?: boolean;
}
interface ForceState extends Required<RadialForceOptions> {
  radialForce: true;
}

/**
 * Add outward impulses and optional continuous force to an actor.
 *
 * @param opts
 * @example const force = radialForce({ radius: 5, forceStrength: 10 });
 */
export function radialForce(opts: RadialForceOptions = {}): ActorComponent {
  const defaults: ForceState = {
    radialForce: true,
    radius: 5,
    impulseStrength: 10,
    forceStrength: 0,
    falloff: 'constant',
    velocityChange: false,
    active: true,
    ...opts,
  };
  if (
    !Number.isFinite(defaults.radius) ||
    defaults.radius < 0 ||
    !Number.isFinite(defaults.impulseStrength) ||
    !Number.isFinite(defaults.forceStrength)
  )
    throw new Error('Invalid radial force options');
  return {
    kind: 'scene',
    create(self, _ctx, name) {
      self.state[name] = { ...defaults };
    },
    step(self, ctx, name) {
      const state = forceState(self, name);
      if (state.active && state.forceStrength !== 0)
        apply(ctx, self, name, state, state.forceStrength * ctx.dt);
    },
  };
}

/**
 * Fire a radial component once; omitting the name selects the first radial component.
 *
 * @param ctx
 * @param actor
 * @param component
 * @example fireImpulse(ctx, explosion, 'force');
 */
export function fireImpulse(ctx: GameContext, actor: ActorHandle, component?: string): void {
  if (ctx.net.role === 'client' || !actor.alive) return;
  if (component !== undefined) {
    const state = forceState(actor, component);
    apply(ctx, actor, component, state, state.impulseStrength);
    return;
  }
  for (let i = 0; i < actor.class.order.length; i++) {
    const name = actor.class.order[i];
    if ((actor.state[name] as Partial<ForceState> | undefined)?.radialForce) {
      fireImpulse(ctx, actor, name);
      return;
    }
  }
  throw new Error('Actor has no radial force component');
}

/**
 * Read the serialized force settings.
 *
 * @param actor Owning actor.
 * @param name Component name.
 * @returns Component state.
 */
function forceState(actor: ActorHandle, name: string): ForceState {
  actor.component(name);
  const state = actor.state[name] as ForceState | undefined;
  if (!state?.radialForce) throw new Error(`Not a radial force component: ${name}`);
  return state;
}

/**
 * Emit pooled physics commands without allocating temporary vectors.
 *
 * @param ctx Fixed-step context.
 * @param actor Source actor.
 * @param name Source component.
 * @param state Force settings.
 * @param strength Impulse magnitude for this step.
 */
function apply(
  ctx: GameContext,
  actor: ActorHandle,
  name: string,
  state: ForceState,
  strength: number,
): void {
  if (ctx.net.role === 'client' || state.radius <= 0 || strength === 0) return;
  const origin = actor.component(name);
  const commands = requireRuntime().commands;
  for (let e = 1; e < RigidBody.handle.length; e++) {
    if (!RigidBody.handle[e] || RigidBody.kind[e] !== 2) continue;
    if (
      !entityExists(ctx.world, e) ||
      !hasComponent(ctx.world, e, RigidBody) ||
      actors.of(e) === actor
    )
      continue;
    const root = actors.of(e)?.entity ?? e;
    const x = T.x[root] - T.x[origin],
      y = T.y[root] - T.y[origin],
      z = T.z[root] - T.z[origin];
    const distance = Math.hypot(x, y, z);
    if (distance > state.radius) continue;
    const scale =
      (strength * (state.falloff === 'linear' ? 1 - distance / state.radius : 1)) / (distance || 1);
    if (state.velocityChange) {
      Velocity.x[e] += x * scale;
      Velocity.y[e] += y * scale;
      Velocity.z[e] += z * scale;
      commands.setBodyVelocity(RigidBody.handle[e], Velocity.x[e], Velocity.y[e], Velocity.z[e]);
    } else commands.applyImpulse(RigidBody.handle[e], x * scale, y * scale, z * scale);
  }
}

describeComponent({
  name: 'radialForce',
  description: 'Outward impulses and continuous force within a radius.',

  options: {
    radius: { description: 'Effect radius.', type: 'number', min: 0, unit: 'metres' },
    impulseStrength: {
      description: 'One-shot impulse magnitude.',
      type: 'number',
      unit: 'newton-seconds',
    },
    forceStrength: { description: 'Continuous force magnitude.', type: 'number', unit: 'newtons' },
    falloff: { description: 'Distance attenuation.', type: 'enum', values: ['constant', 'linear'] },
    velocityChange: { description: 'Apply velocity changes independent of mass.', type: 'boolean' },
    active: { description: 'Enable continuous force.', type: 'boolean' },
  },
});
