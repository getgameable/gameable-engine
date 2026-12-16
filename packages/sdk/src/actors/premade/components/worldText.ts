import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { ActorHandle } from '../../types';
import { actorWidgetState } from './actorWidgets';
import { worldWidget } from './worldWidget';

/**
 * World text composed into the game's UI via actorWidgets().
 *
 * @param text Initial text.
 * @param opts Text style and component attachment options.
 * @example const label = worldText('Shop', { size: 'lg', offset: [0, 2, 0] });
 */
export function worldText(
  text: string,
  opts: ComponentOptions & {
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'display';
    tone?: 'default' | 'muted' | 'accent' | 'danger';
    offset?: readonly [number, number, number];
  } = {},
): ActorComponent {
  const { size = 'lg', tone = 'default', ...attachment } = opts;
  return worldWidget({ type: 'text', text, size, tone }, attachment);
}

/**
 * Change a text widget, preserving its style, stable id and world anchor.
 *
 * @param actor Owning actor.
 * @param text New text or number.
 * @param component Component name; defaults to the first text widget.
 * @example setText(actor, 100, 'label');
 */
export function setText(actor: ActorHandle, text: string | number, component?: string): void {
  const state = actorWidgetState(actor, component, true);
  if (state.node.type === 'text' && state.node.text !== text) state.node.text = text;
}

describeComponent({
  name: 'worldText',
  description: 'World text included in the game-owned UI model.',

  options: {
    text: { description: 'Initial world text.', type: 'string' },
    size: {
      description: 'Text size; defaults to lg.',
      type: 'enum',
      values: ['sm', 'md', 'lg', 'xl', 'display'],
    },
    tone: {
      description: 'Semantic text tone.',
      type: 'enum',
      values: ['default', 'muted', 'accent', 'danger'],
    },
    attach: { description: 'Parent component name; defaults to root.', type: 'string' },
    offset: { description: 'World anchor displacement.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local component quaternion.', type: 'object' },
    scale: { description: 'Local component scale.', type: 'vec3' },
  },
});
