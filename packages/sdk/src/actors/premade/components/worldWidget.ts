import type { UiNode } from '../../../ui/model';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { ActorHandle } from '../../types';
import { actorWidgetState, registerActorWidget, type ActorWidgetState } from './actorWidgets';

/**
 * Draw a UI node anchored to this component's entity without owning the UI model.
 * Offset is the world anchor offset in metres, applied once; attachment rotation/scale remain local.
 *
 * @param node Widget contents, copied separately for each actor.
 * @param opts Attachment and visibility options.
 * @example const label = worldWidget({ type: 'bar', value: 10, max: 10 }, { offset: [0, 2, 0] });
 */
export function worldWidget(
  node: UiNode,
  opts: ComponentOptions & { offset?: readonly [number, number, number]; visible?: boolean } = {},
): ActorComponent {
  const { offset = [0, 0, 0], visible = true, ...attachment } = opts;
  const initialize = (self: ActorHandle, name: string): void => {
    const copy = JSON.parse(JSON.stringify(node)) as UiNode;
    copy.id ??= `actor-${String(self.entity)}-${name}`;
    copy.anchor = { entity: self.component(name), offset: [...offset] };
    self.state[name] = { actorWidget: true, node: copy, visible } satisfies ActorWidgetState;
  };
  const component: ActorComponent = {
    ...attachment,
    kind: 'scene',
    create(self, _ctx, name) {
      initialize(self, name);
    },
  };
  registerActorWidget(component, initialize);
  return component;
}

/**
 * Replace a widget's contents, retaining its component anchor and default identity.
 *
 * @param actor Owning actor.
 * @param node New contents.
 * @param component Component name; defaults to the first widget.
 * @example setWidget(actor, { type: 'text', text: 'Ready' }, 'label');
 */
export function setWidget(actor: ActorHandle, node: UiNode, component?: string): void {
  const state = actorWidgetState(actor, component);
  const copy = JSON.parse(JSON.stringify(node)) as UiNode;
  copy.id ??= state.node.id;
  copy.anchor = state.node.anchor;
  state.node = copy;
}

/**
 * Include or omit a widget when the game next composes its UI model.
 *
 * @param actor Owning actor.
 * @param visible Whether to include the node.
 * @param component Component name; defaults to the first widget.
 * @example setWidgetVisible(actor, false, 'label');
 */
export function setWidgetVisible(actor: ActorHandle, visible: boolean, component?: string): void {
  actorWidgetState(actor, component).visible = visible;
}

describeComponent({
  name: 'worldWidget',
  description: 'Game-composed UI node anchored to a component entity.',

  options: {
    node: { description: 'JSON-safe UI node contents.', type: 'object' },
    attach: { description: 'Parent component name; defaults to root.', type: 'string' },
    offset: { description: 'World anchor displacement.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local component quaternion.', type: 'object' },
    scale: { description: 'Local component scale.', type: 'vec3' },
    visible: {
      description: 'Include the widget in actorWidgets; defaults to true.',
      type: 'boolean',
    },
  },
});
