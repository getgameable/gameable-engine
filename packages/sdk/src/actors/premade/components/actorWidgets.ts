import type { UiNode } from '../../../ui/model';
import type { ActorComponent } from '../../components';
import { actorState, type ActorState } from '../../state';
import type { ActorHandle } from '../../types';

/**
 * JSON-safe widget data owned by an actor component.
 *
 * @example const state: ActorWidgetState = { actorWidget: true, node: { type: 'text', text: 'Hi' }, visible: true };
 */
export interface ActorWidgetState {
  actorWidget: true;
  node: UiNode;
  visible: boolean;
}
const initializers = new WeakMap<ActorComponent, (actor: ActorHandle, name: string) => void>();
const views = new WeakMap<ActorState, UiNode[]>();

/**
 * Register data initialization for authority creation and lazy client display.
 *
 * @param component Widget declaration.
 * @param initialize Writes JSON-safe widget state; never emits UI commands.
 * @example registerActorWidget(component, (actor, name) => { actor.state[name] = defaults; });
 */
export function registerActorWidget(
  component: ActorComponent,
  initialize: (actor: ActorHandle, name: string) => void,
): void {
  initializers.set(component, initialize);
}

/**
 * Resolve the first widget, or a named widget, initializing client data when necessary.
 *
 * @param actor Owning actor.
 * @param component Optional component name.
 * @param textOnly Select only text nodes.
 * @returns Serialized component widget state.
 * @example const state = actorWidgetState(actor, 'label');
 */
export function actorWidgetState(
  actor: ActorHandle,
  component?: string,
  textOnly = false,
): ActorWidgetState {
  if (!actor.alive) throw new Error('Widget actor is destroyed');
  for (let i = 0; i < actor.class.order.length; i++) {
    const name = actor.class.order[i];
    if (component !== undefined && component !== name) continue;
    const initialize = initializers.get(actor.class.spec.components[name]);
    if (!initialize) continue;
    let state = actor.state[name] as ActorWidgetState | undefined;
    if (!state?.actorWidget) {
      initialize(actor, name);
      state = actor.state[name] as ActorWidgetState;
    }
    if (textOnly && state.node.type !== 'text') {
      if (component !== undefined) throw new Error(`Not a text component: ${name}`);
      continue;
    }
    return state;
  }
  throw new Error(`Actor has no widget component: ${component ?? '(first)'}`);
}

/**
 * Borrow actor widgets in spawn/component order, with one reused array per guest.
 * Unchanged reads allocate nothing; additions, edits and removals reconcile on the next read.
 * The game owns ui.set; in rooms its UI system decides which side displays these guest data.
 *
 * @returns Borrowed visible nodes; do not mutate the array or nodes.
 * @example ctx.ui.set([...myScreens, ...actorWidgets()]);
 */
export function actorWidgets(): readonly UiNode[] {
  const state = actorState();
  let out = views.get(state);
  if (!out) {
    out = [];
    views.set(state, out);
  }
  let count = 0;
  for (let i = 0; i < state.list.length; i++) {
    const actor = state.list[i];
    if (!actor.alive) continue;
    for (let k = 0; k < actor.class.order.length; k++) {
      const name = actor.class.order[k];
      if (!initializers.has(actor.class.spec.components[name])) continue;
      const widget = actorWidgetState(actor, name);
      if (!widget.visible || widget.node.hidden) continue;
      if (out[count] !== widget.node) out[count] = widget.node;
      count++;
    }
  }
  if (out.length !== count) out.length = count;
  return out;
}
