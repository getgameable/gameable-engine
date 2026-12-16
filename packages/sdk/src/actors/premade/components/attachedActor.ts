import { Transform as T } from '../../../ecs';
import type { ActorComponent, ComponentOptions } from '../../components';
import { addAttachment, stepActorAttachments } from '../../attachment';
import { actorState } from '../../state';
import { actorClass } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';
import { describeComponent } from '../../componentCatalog';

const children = new WeakSet<ActorComponent>();

/**
 * Spawn an owned actor attached to this component, with JSON-safe instance props.
 *
 * @param className
 * @param opts
 * @example const passenger = attachedActor('Passenger', { offset: [0, 1, 0] });
 */
export function attachedActor(
  className: string,
  opts: ComponentOptions & { props?: Record<string, unknown> } = {},
): ActorComponent {
  if (!className) throw new Error('Child actor class name is empty');
  const defined = actorClass(className);
  const props = JSON.parse(JSON.stringify(opts.props ?? {})) as Record<string, unknown>;
  const component: ActorComponent = {
    ...opts,
    kind: 'scene',
    create(self, ctx, name) {
      const cls = defined ?? actorClass(className);
      if (!cls) throw new Error(`Unknown child actor class: ${className}`);
      const e = self.component(name);
      const child = spawnActor(ctx, cls, {
        position: { x: T.x[e], y: T.y[e], z: T.z[e] },
        rotation: { x: T.qx[e], y: T.qy[e], z: T.qz[e], w: T.qw[e] },
        props,
        owner: self,
      });
      addAttachment(actorState(), child.entity, e);
      stepActorAttachments();
      self.state[name] = { attachedActor: child.entity };
    },
    destroy(self, ctx, name) {
      const child = attachedActorOf(self, name);
      if (child) destroyActor(ctx, child);
    },
  };
  children.add(component);
  return component;
}

/**
 * Find a living child, including after snapshot restoration.
 *
 * @param actor
 * @param component
 * @example const passenger = attachedActorOf(vehicle, 'passenger');
 */
export function attachedActorOf(actor: ActorHandle, component: string): ActorHandle | null {
  if (!children.has(actor.class.spec.components[component]))
    throw new Error(`Not a child actor component: ${component}`);
  const state = actor.state[component] as { attachedActor?: number } | undefined;
  return state?.attachedActor ? actors.of(state.attachedActor) : null;
}

describeComponent({
  name: 'attachedActor',
  description: 'Spawn an owned actor attached to a component.',

  options: {
    className: {
      description: 'Registered child actor class name; forward references resolve at spawn.',
      type: 'string',
    },
    props: { description: 'JSON-safe child instance properties.', type: 'object' },
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local translation.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local per-axis scale.', type: 'vec3' },
  },
});
